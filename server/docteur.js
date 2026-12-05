// The Docteur on the Node server: the game's voice through Pollen's conversation app running on the
// robot. What he is told, the JSON-RPC client and how the game waits for the end of his speech live
// in web/docteur-core.js, shared with the page when it runs inside the Reachy Mini app. Here: making
// sure the app runs on the robot, and saving and applying the persona (personalities.save/apply).

import { createDocteurVoice } from "../web/docteur-core.js";

export {
  EXTRA_SITUATIONS, composeEvent, composeGesture, composeLook, createRpc, fillText, isSilent,
} from "../web/docteur-core.js";

/**
 * Same interface as the TTS bridge (bridge.js), plus `mic` and `setPersona`.
 * `persona`: { name, instructions, tools, voice, greeting, language, texts }: `language` is the
 * two-letter code of the language pack, `texts` its docteur.json (what the game tells him).
 */
export function createDocteurBridge({
  rpc,
  robot,
  persona,
  appName = "reachy_mini_conversation_app",
  screenSide = "left",
  log = console,
  now,
  timings = {},
}) {
  const t = { retryStartMs: 5000, ...timings };
  const voice = createDocteurVoice({ rpc, texts: () => persona.texts, motion: "messages", screenSide, log, now, timings });
  let closed = false;
  let personaVersion = 0; // bumped by setPersona, so an apply in progress applies the newer one

  // Best effort: the app speaks and transcribes in its own language setting (`language.get` and
  // `language.set`, seen in the conversation app 1.3.0, not tried on the robot). An app without
  // them, or any failure, leaves its language as it is: the persona still says which one to speak.
  async function setAppLanguage(language) {
    if (!language) return;
    try {
      const current = await rpc.call("language.get", {}, 4000);
      if (current?.language === language) return;
      await rpc.call("language.set", { language, scope: "profile" }, 20000);
      await voice.waitForApp(30000);
      log.info?.(`[docteur] conversation app language: ${language}`);
    } catch (err) {
      log.warn?.(`[docteur] could not set the conversation app language to ${language}: ${err.message}`);
    }
  }

  // Saves and applies the persona and its language, then mutes the microphone. A persona changed
  // meanwhile (setPersona) is applied again before going on.
  async function applyPersona() {
    for (;;) {
      const version = personaVersion;
      await rpc.call("personalities.save", {
        name: persona.name,
        instructions: persona.instructions,
        tools_text: persona.tools,
        voice: persona.voice,
        greeting: persona.greeting,
      });
      await rpc.call("personalities.apply", { name: `user_personalities/${persona.name}`, persist: false }, 20000);
      await voice.waitForApp(30000);
      await setAppLanguage(persona.language);
      if (version === personaVersion) break;
    }
    await rpc.call("conversation.mic", { muted: true });
  }

  const bridge = {
    voice: "docteur",
    get robotState() {
      return voice.robotState;
    },

    // Makes sure the conversation app runs on the robot with the game persona, mic muted. Never throws.
    async start() {
      try {
        const app = await robot.currentApp();
        const running = app?.info?.name === appName && app?.state === "running";
        if (!running) {
          if (app?.info?.name && app.info.name !== appName) {
            log.warn?.(`[docteur] replacing the app running on the robot: ${app.info.name}`);
          }
          await robot.startApp(appName);
          log.info?.("[docteur] starting the conversation app on the robot...");
        }
        await voice.waitForApp(90000);
        await applyPersona();
        voice.ready = true;
        log.info?.(`[docteur] ready: persona ${persona.name}, microphone muted`);
      } catch (err) {
        voice.ready = false;
        if (closed) return;
        // A slow or rebooting robot must not leave the whole session silent: try again.
        log.warn?.(`[docteur] not available yet, the game is silent meanwhile, retrying: ${err.message}`);
        setTimeout(() => bridge.start(), t.retryStartMs).unref?.();
      }
    },

    // Another language: its persona is applied now, or by the start in progress. Never throws.
    async setPersona(next) {
      persona = next;
      personaVersion++;
      if (!voice.ready) return { ok: true };
      voice.ready = false; // silent while the app switches
      try {
        await applyPersona();
        voice.ready = true;
        return { ok: true };
      } catch (err) {
        log.warn?.(`[docteur] new persona not applied yet, retrying: ${err.message}`);
        bridge.start();
        return { ok: false };
      }
    },

    // Leaves the app running, with its microphone back on.
    async shutdown() {
      closed = true;
      try {
        if (rpc.connected) await rpc.call("conversation.mic", { muted: false }, 3000);
      } catch {
        /* nothing more to do */
      }
      rpc.close();
    },

    say: (text, meta) => voice.say(text, meta),
    listen: (options) => voice.listen(options),
    look: (where, side) => voice.look(where, side),
    // The side of the robot the screen is on (SCREEN_SIDE), told to the page (GET /api/config).
    screenSide,
    emote: (move) => voice.emote(move),
    stop: () => voice.stop(),
    prewarm: () => voice.prewarm(),
    mic: (on) => voice.mic(on),
  };
  return bridge;
}
