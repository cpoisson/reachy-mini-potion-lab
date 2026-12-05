// The robot, when the page runs inside the Reachy Mini app (http://reachy-mini.local:7860/): no Node
// server, the page talks to the app itself over its JSON-RPC WebSocket (/rpc, same origin). Same
// functions as web/robot-client.js, plus `start` (persona, language, muted microphone) and
// `onStatus` (the robot indicator). The voice itself is web/docteur-core.js, as on the server.
// Voice play (docs/specs/contract.md, « Jeu à la voix »): `start` turns the app's game tools on or
// off (`game.voice`), and `onAction` hands their `game.action` notifications to the page.
// web/robot-mode.js picks this module or robot-client.js.

import { createDocteurVoice } from './docteur-core.js';
import { personaInstructions, playerNames, withVoicePlay } from './persona.js';
import { VOICE_MIC_OPEN_SECONDS } from './voice-play.js';
import { BASE } from './base.js';
import { loadSettings, sessionSettings } from './settings.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * The side of the robot the screen is on, from the robot's point of view: `?screen=left|right` in
 * the address for this session, else the one of the settings screen (web/settings.js); `left` by default.
 */
export function chooseScreenSide(search = '', storage = globalThis.localStorage) {
  const { settings } = loadSettings(storage);
  return sessionSettings(settings, search).screen ?? 'left';
}

/**
 * `rpc`: an open web/docteur-core.js createRpc on the app's /rpc. `app`: what `game.config` answered.
 * `langs`: the language packs the page has (content/langs.json).
 */
export function createRobotRpc({
  rpc,
  app = {},
  langs = ['fr'],
  screenSide = 'left',
  fetchImpl = (...args) => globalThis.fetch(...args),
  log = console,
  now,
  timings = {},
}) {
  const t = { retryMs: 3000, appWithinMs: 30000, restartGraceMs: 1500, ...timings };
  let texts = {};
  const voice = createDocteurVoice({ rpc, texts: () => texts, motion: 'game', screenSide, log, now, timings });
  const statusListeners = new Set();
  let wanted = null; // what start() was last asked: { lang, players, texts, solo, voicePlay }
  let version = 0; // bumped by start(), so an older one gives up
  const waits = new Set(); // lines waited for without him (not ready yet); stop() ends them
  // The app offers voice play (0.3.0 and later: game.config answers `voice`).
  const canPlayByVoice = Boolean(app.voice && typeof app.voice === 'object');
  let voiceOn = false; // this page turned voice play on: it, and only it, answers game.action
  let onAction = null;

  const setReady = (on) => {
    if (voice.ready === on) return;
    voice.ready = on;
    for (const cb of statusListeners) cb(voice.robotState);
  };

  async function readText(lang, name) {
    const res = await fetchImpl(`${BASE}content/${lang}/${name}`, { cache: 'no-store' });
    if (!res.ok) throw new Error(`content/${lang}/${name}: HTTP ${res.status}`);
    return res.text();
  }

  // game.voice: the two game tools (game_choose, game_pour) and the longer microphone limit, or neither.
  const voiceParams = (on) => (on ? { enabled: true, max_open_seconds: VOICE_MIC_OPEN_SECONDS } : { enabled: false });

  // The persona for this language and these players (with the voice-play paragraph in voice play),
  // the game tools on or off, the language, then the microphone off. The fork reconnects once, at
  // language.set, with the new instructions and tools.
  async function applyOnce({ lang, players, texts: docteur, solo = false, voicePlay }) {
    const [instructions, greeting] = await Promise.all([readText(lang, 'instructions.txt'), readText(lang, 'greeting.txt')]);
    await voice.waitForApp(t.appWithinMs);
    const persona = personaInstructions({ instructions, texts: docteur }, playerNames(players), { solo });
    await rpc.call('game.persona', {
      instructions: voicePlay ? withVoicePlay(persona, docteur) : persona,
      greeting: greeting.trim(),
      restart: false,
    }, 10000);
    if (canPlayByVoice) {
      await rpc.call('game.voice', voiceParams(voicePlay), 10000);
      voiceOn = voicePlay;
    }
    await rpc.call('language.set', { language: lang, scope: 'profile' }, 20000);
    await sleep(t.restartGraceMs); // the reconnection starts: do not take the old session for the new one
    await voice.waitForApp(t.appWithinMs);
    await rpc.call('conversation.mic', { muted: true }, 3000);
  }

  // The connection came back after the app restarted (its persona is back to the profile, voice
  // play off): apply ours again. Voice play alone lost is turned on again without reconnecting. The
  // first opening is not a return.
  let opened = rpc.connected;
  rpc.on('rpc.open', () => {
    const back = opened;
    opened = true;
    if (!back || !wanted) return;
    rpc.call('game.config', {}, 3000)
      .then((config) => {
        if (config?.persona !== 'custom') return robot.start(wanted);
        if (canPlayByVoice && wanted.voicePlay && config?.voice?.enabled !== true) {
          return rpc.call('game.voice', voiceParams(true), 10000).then(() => {
            voiceOn = true;
          });
        }
        return null;
      })
      .catch(() => {});
  });

  // A game tool was called: the page's verdict goes back at once (the app waits 1.5 s at most).
  // Only the page that turned voice play on answers, and only while it waits for a child: `onAction`
  // returns null otherwise, and the page stays silent, so that an idle page (the desktop app's panel,
  // a forgotten tab) never answers before the one being played.
  rpc.on('game.action', (action) => {
    if (!voiceOn || !onAction || typeof action?.id !== 'string') return;
    let verdict;
    try {
      verdict = onAction(action);
    } catch (err) {
      log.warn?.(`[voice] game.action failed: ${err.message}`);
      verdict = 'error';
    }
    if (verdict == null) return;
    const ok = verdict === 'ok';
    const reason = typeof verdict === 'string' && /^[a-z][a-z0-9_]{0,31}$/.test(verdict) ? verdict : 'unknown';
    rpc.call('game.action_result', ok ? { id: action.id, ok } : { id: action.id, ok, reason }, 3000)
      .catch((err) => log.warn?.(`[voice] game.action_result failed: ${err.message}`));
  });

  const robot = {
    async getConfig() {
      const lang = langs.includes(app.language) ? app.language : langs.includes('fr') ? 'fr' : langs[0];
      return { robot: voice.robotState, voice: 'docteur', lang, langs, screenSide };
    },

    // The language is applied with the persona (start), at every page load.
    async setLang(lang) {
      return { lang };
    },

    /** The app offers voice play (its game tools); with the Node server there is no such thing. */
    canPlayByVoice,

    /**
     * `cb(action)` for each game.action ({id, type, game?, potion?}) while this page has voice play
     * on; it returns "ok" or a refusal (`not_now`, `already_poured`, `unknown`), synchronously, or
     * null when this page is not waiting for a child: then nothing is answered.
     */
    onAction(cb) {
      onAction = cb;
      return () => {
        if (onAction === cb) onAction = null;
      };
    },

    /**
     * Applies the persona of `lang` (content/<lang>/instructions.txt, greeting.txt, and the names of
     * `players` with the rule of `texts`, its docteur.json), voice play on or off (`voicePlay`: its
     * paragraph in the persona, the game tools), the app's language, and mutes the microphone. The
     * app may still be starting: it waits for it, and tries again until it is done or start is
     * called again. Never throws.
     */
    async start({ lang, players = [], texts: docteur = {}, solo = false, voicePlay = false }) {
      const mine = ++version;
      wanted = { lang, players, texts: docteur, solo, voicePlay: Boolean(voicePlay) && canPlayByVoice };
      voiceOn = false;
      texts = docteur;
      setReady(false);
      for (;;) {
        try {
          await applyOnce(wanted);
          if (mine !== version) return { ok: false };
          setReady(true);
          return { ok: true };
        } catch (err) {
          if (mine !== version) return { ok: false };
          log.warn?.(`[docteur] not ready yet, retrying: ${err.message}`);
          await sleep(t.retryMs);
          if (mine !== version) return { ok: false };
        }
      }
    },

    /** `cb("live" | "mock")` each time the Docteur becomes ready, or stops being so. */
    onStatus(cb) {
      statusListeners.add(cb);
      return () => statusListeners.delete(cb);
    },

    // Resolves at the end of his speech. Before he is ready, after the time the line would take.
    async say(text, meta = {}) {
      for (const done of waits) done();
      const answer = await voice.say(text, meta);
      if (answer.durationMs > 0) {
        await new Promise((resolve) => {
          const done = () => {
            clearTimeout(timer);
            waits.delete(done);
            resolve();
          };
          const timer = setTimeout(done, answer.durationMs);
          waits.add(done);
        });
      }
      return answer;
    },

    async emote(move) {
      return voice.emote(move);
    },

    // `side`: the screen's side for this turn, else the one given at creation.
    async look(where, side) {
      return voice.look(where, side);
    },

    async listen(options = {}) {
      return voice.listen(options);
    },

    async mic(on) {
      return voice.mic(Boolean(on));
    },

    async stop() {
      for (const done of waits) done();
      return voice.stop();
    },

    // The page is going away (pagehide): the microphone is muted if the app is still connected, and
    // voice play turned off if this page turned it on (its tools, its longer microphone limit). Not
    // waited for; the app's own time limit closes the microphone otherwise.
    muteOnLeave() {
      if (!rpc.connected) return false;
      rpc.call('conversation.mic', { muted: true }, 3000).catch(() => {});
      if (voiceOn) {
        voiceOn = false;
        rpc.call('game.voice', voiceParams(false), 3000).catch(() => {});
      }
      return true;
    },

    async prewarm() {
      return voice.prewarm();
    },
  };
  return robot;
}
