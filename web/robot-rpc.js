// The robot, when the page runs inside the Reachy Mini app (http://reachy-mini.local:7860/): no Node
// server, the page talks to the app itself over its JSON-RPC WebSocket (/rpc, same origin). Same
// functions as web/robot-client.js, plus `start` (persona, language, muted microphone) and
// `onStatus` (the robot indicator). The voice itself is web/docteur-core.js, as on the server.
// web/robot-mode.js picks this module or robot-client.js.

import { createDocteurVoice } from './docteur-core.js';
import { personaInstructions, playerNames } from './persona.js';
import { BASE } from './base.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const SCREEN_KEY = 'savant-fou:screen';

/**
 * The side of the robot the screen is on, from the robot's point of view: `?screen=left|right` in
 * the address, then remembered in this browser; `left` by default.
 */
export function chooseScreenSide(search = '', storage = globalThis.localStorage) {
  const asked = new URLSearchParams(search).get('screen');
  try {
    if (asked === 'left' || asked === 'right') storage?.setItem(SCREEN_KEY, asked);
    const remembered = storage?.getItem(SCREEN_KEY);
    if (remembered === 'left' || remembered === 'right') return remembered;
  } catch {
    // Private browsing: only the address counts.
  }
  return asked === 'right' ? 'right' : 'left';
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
  let wanted = null; // what start() was last asked: { lang, players, texts }
  let version = 0; // bumped by start(), so an older one gives up
  const waits = new Set(); // lines waited for without him (not ready yet); stop() ends them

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

  // The persona for this language and these players, the language, then the microphone off. The
  // fork reconnects once, at language.set, with the new instructions.
  async function applyOnce({ lang, players, texts: docteur }) {
    const [instructions, greeting] = await Promise.all([readText(lang, 'instructions.txt'), readText(lang, 'greeting.txt')]);
    await voice.waitForApp(t.appWithinMs);
    await rpc.call('game.persona', {
      instructions: personaInstructions({ instructions, texts: docteur }, playerNames(players)),
      greeting: greeting.trim(),
      restart: false,
    }, 10000);
    await rpc.call('language.set', { language: lang, scope: 'profile' }, 20000);
    await sleep(t.restartGraceMs); // the reconnection starts: do not take the old session for the new one
    await voice.waitForApp(t.appWithinMs);
    await rpc.call('conversation.mic', { muted: true }, 3000);
  }

  // The connection came back after the app restarted (its persona is back to the profile): apply
  // ours again. The first opening is not a return.
  let opened = rpc.connected;
  rpc.on('rpc.open', () => {
    const back = opened;
    opened = true;
    if (!back || !wanted) return;
    rpc.call('game.config', {}, 3000)
      .then((config) => config?.persona !== 'custom' && robot.start(wanted))
      .catch(() => {});
  });

  const robot = {
    async getConfig() {
      const lang = langs.includes(app.language) ? app.language : langs.includes('fr') ? 'fr' : langs[0];
      return { robot: voice.robotState, voice: 'docteur', lang, langs };
    },

    // The language is applied with the persona (start), at every page load.
    async setLang(lang) {
      return { lang };
    },

    /**
     * Applies the persona of `lang` (content/<lang>/instructions.txt, greeting.txt, and the names of
     * `players` with the rule of `texts`, its docteur.json), the app's language, and mutes the
     * microphone. The app may still be starting: it waits for it, and tries again until it is done
     * or start is called again. Never throws.
     */
    async start({ lang, players = [], texts: docteur = {} }) {
      const mine = ++version;
      wanted = { lang, players, texts: docteur };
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

    async look(where) {
      return voice.look(where);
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

    // The page is going away (pagehide): the microphone is muted if the app is still connected.
    // Not waited for; the app's own time limit closes it otherwise.
    muteOnLeave() {
      if (!rpc.connected) return false;
      rpc.call('conversation.mic', { muted: true }, 3000).catch(() => {});
      return true;
    },

    async prewarm() {
      return voice.prewarm();
    },
  };
  return robot;
}
