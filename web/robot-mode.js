// Which robot client the page uses, decided once at page start:
//  - served by the Node server (npm start, http://localhost:4321): /api/config answers, and the
//    page keeps web/robot-client.js, exactly as before;
//  - served by the Reachy Mini app (http://reachy-mini.local:7860/): there is no /api, but /rpc on
//    the same origin answers game.config with app "potion_lab": web/robot-rpc.js.
// Asking /api/config first keeps the Node mode as fast as before and opens no WebSocket there.
// Once /rpc has opened, the app is there: the page keeps asking game.config until it answers
// (the robot starting, the app restarting after an update), and never falls back to no robot.

import * as api from './robot-client.js';
import { createRpc } from './docteur-core.js';
import { createRobotRpc, chooseScreenSide } from './robot-rpc.js';
import { BASE } from './base.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const within = (promise, ms) =>
  Promise.race([promise, new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), ms))]);
const quiet = { info() {}, warn() {} };

async function nodeServerAnswers(fetchImpl, timeoutMs) {
  try {
    const res = await within(fetchImpl('/api/config', { cache: 'no-store' }), timeoutMs);
    if (!res.ok) return false;
    const config = await res.json();
    return Boolean(config && typeof config === 'object' && config.robot);
  } catch {
    return false;
  }
}

// The language packs of the page: content/langs.json (checked by scripts/check-content.mjs), the
// ones the app also speaks.
async function packLanguages(fetchImpl, spoken) {
  let langs = ['fr'];
  try {
    const res = await fetchImpl(`${BASE}content/langs.json`, { cache: 'no-store' });
    const list = res.ok ? await res.json() : null;
    if (Array.isArray(list) && list.length) langs = list.filter((lang) => typeof lang === 'string');
  } catch {
    // French only.
  }
  const both = Array.isArray(spoken) ? langs.filter((lang) => spoken.includes(lang)) : langs;
  return both.length ? both : langs;
}

/** Resolves with the robot client of this page: web/robot-client.js, or a web/robot-rpc.js client. */
export async function chooseRobot({
  fetchImpl = (...args) => globalThis.fetch(...args),
  WebSocketImpl = globalThis.WebSocket,
  location = globalThis.location,
  storage = globalThis.localStorage,
  timeoutMs = 2000,
  tries = 3,
  log = console,
  timings = {},
} = {}) {
  if (await nodeServerAnswers(fetchImpl, timeoutMs)) return api;
  if (!WebSocketImpl || !location?.host) return api;
  const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
  const rpc = createRpc({ url: `${scheme}://${location.host}/rpc`, WebSocketImpl, log: quiet });
  let reached = false; // /rpc opened at least once: the app's server is there
  const stopListening = rpc.on('rpc.open', () => { reached = true; });
  for (let i = 0; ; i++) {
    try {
      const app = await within(rpc.call('game.config', {}, timeoutMs), timeoutMs);
      if (app?.app !== 'potion_lab') break; // another app: nothing to drive
      stopListening();
      const langs = await packLanguages(fetchImpl, app.languages);
      const screenSide = chooseScreenSide(location.search, storage);
      return createRobotRpc({ rpc, app, langs, screenSide, fetchImpl, log, timings });
    } catch {
      if (!reached && i >= tries - 1) break;
      if (reached && i === tries - 1) log.info?.('[robot] the app is not ready yet: waiting for it');
      await sleep(1000);
    }
  }
  stopListening();
  rpc.close();
  return api;
}
