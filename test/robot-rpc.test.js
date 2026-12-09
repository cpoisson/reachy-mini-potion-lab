// The page inside the Reachy Mini app: web/robot-rpc.js and web/robot-mode.js against a fake /rpc.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fakeApp } from "./fake-app.js";
import { createRpc } from "../web/docteur-core.js";
import { createRobotRpc, chooseScreenSide } from "../web/robot-rpc.js";
import { chooseRobot } from "../web/robot-mode.js";
import * as apiRobot from "../web/robot-client.js";

const quiet = { info() {}, warn() {} };
const fast = {
  startWithinMs: 150, silenceMs: 40, maxMs: 1000, tickMs: 5, silentLineMs: 5,
  statusEveryMs: 5, restartGraceMs: 5, retryMs: 10, appWithinMs: 200,
};
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const fr = JSON.parse(readFileSync(new URL("../content/fr/docteur.json", import.meta.url), "utf8"));

// The page's files, as the app serves them under /content/.
async function contentFetch(path) {
  if (path === "/api/config") return { ok: false, status: 404, json: async () => ({ detail: "Not Found" }) };
  const file = new URL(`..${path}`, import.meta.url);
  try {
    const body = readFileSync(file, "utf8");
    return { ok: true, status: 200, text: async () => body, json: async () => JSON.parse(body) };
  } catch {
    return { ok: false, status: 404, text: async () => "", json: async () => ({}) };
  }
}

function setup(options = {}) {
  const app = fakeApp(options);
  const rpc = createRpc({ url: "ws://reachy-mini.local:7860/rpc", WebSocketImpl: app.WebSocket, log: quiet, retryMs: 5 });
  const robot = createRobotRpc({
    rpc, app: options.config ?? { app: "potion_lab", language: "fr" }, langs: ["de", "en", "es", "fr", "pt"],
    screenSide: options.screenSide ?? "left", fetchImpl: contentFetch, log: quiet, timings: fast,
  });
  return { app, rpc, robot };
}

async function started(options) {
  const s = setup(options);
  assert.deepEqual(await s.robot.start({ lang: "fr", players: [], texts: fr, voicePlay: Boolean(options?.config?.voice) }), { ok: true });
  s.app.calls.length = 0;
  return s;
}

const without = (methods, ...dropped) => methods.filter((m) => !dropped.includes(m));

test("start: persona without reconnecting, then the language (one reconnection), then the microphone off", async () => {
  const { app, robot } = setup();
  const states = [];
  robot.onStatus((state) => states.push(state));
  assert.equal((await robot.getConfig()).robot, "mock");
  await robot.start({ lang: "fr", players: [], texts: fr });
  assert.deepEqual(without(app.methods(), "conversation.status"), ["game.persona", "language.set", "conversation.mic"]);
  const [, persona] = app.calls.find(([m]) => m === "game.persona");
  assert.equal(persona.restart, false);
  assert.equal(persona.instructions, readFileSync(new URL("../content/fr/instructions.txt", import.meta.url), "utf8"));
  assert.equal(persona.greeting, readFileSync(new URL("../content/fr/greeting.txt", import.meta.url), "utf8").trim());
  assert.deepEqual(app.calls.find(([m]) => m === "language.set")[1], { language: "fr", scope: "profile" });
  assert.deepEqual(app.calls.at(-1), ["conversation.mic", { muted: true }]);
  assert.deepEqual(states, ["live"]);
  assert.deepEqual(await robot.getConfig(), { robot: "live", voice: "docteur", lang: "fr", langs: ["de", "en", "es", "fr", "pt"], screenSide: "left" });
});

test("start: the players' names go into the persona, and only there", async () => {
  const { app, robot } = setup();
  await robot.start({ lang: "fr", players: ["Alpha", "Bravo"], texts: fr });
  const sent = app.calls.filter(([, p]) => JSON.stringify(p ?? {}).includes("Alpha")).map(([m]) => m);
  assert.deepEqual(sent, ["game.persona"]);
  assert.match(app.calls.find(([m]) => m === "game.persona")[1].instructions, /s'appellent : Alpha, Bravo\./);

  const unnamed = setup();
  await unnamed.robot.start({ lang: "fr", players: ["Alpha", ""], texts: fr });
  assert.doesNotMatch(unnamed.app.calls.find(([m]) => m === "game.persona")[1].instructions, /Alpha/);
});

test("start waits for an app still starting, the indicator saying mock meanwhile", async () => {
  let checks = 0;
  const { robot } = setup({ handlers: { "conversation.status": () => ({ backend_connected: ++checks > 4 }) } });
  const states = [];
  robot.onStatus((state) => states.push(state));
  const starting = robot.start({ lang: "fr", players: [], texts: fr });
  await pause(10);
  assert.equal((await robot.getConfig()).robot, "mock");
  await robot.say("Bonjour.", { category: "welcome" }); // not ready: waits a while, says nothing
  await starting;
  assert.ok(checks > 4);
  assert.deepEqual(states, ["live"]);
});

test("the app restarted: once the connection is back, the persona is applied again", async () => {
  const { app } = await started();
  app.sockets[0].close();
  await pause(80);
  assert.equal(app.sockets.length, 2, "reconnected");
  assert.deepEqual(without(app.methods(), "conversation.status"), ["game.config", "game.persona", "language.set", "conversation.mic"]);
});

test("say resolves at the end of his speech", async () => {
  const { app, robot } = await started();
  let done = false;
  const saying = robot.say("Bravo !", { category: "good_pour" }).then(() => (done = true));
  const speak = setInterval(() => app.notify("conversation.level", { role: "assistant", rms: 1 }), 10);
  await pause(120);
  assert.equal(done, false, "still speaking");
  app.notify("conversation.transcript", { role: "assistant", final: true, text: "Pas mal." });
  clearInterval(speak);
  await saying;
  assert.match(app.calls.find(([m]) => m === "conversation.say")[1].text, /^\[LABO\] .*Idée : Bravo !$/);
});

test("a gesture goes through game.emote before the line, never as a message to the model", async () => {
  const { app, robot } = await started();
  setTimeout(() => {
    app.notify("conversation.level", { role: "assistant" });
    app.notify("conversation.transcript", { role: "assistant", final: true, text: "Boum." });
  }, 20);
  await robot.say("Boum.", { category: "forbidden_hit", gesture: "scared1" });
  assert.deepEqual(app.calls.filter(([m]) => m.startsWith("game.") || m === "conversation.say").map(([m, p]) => [m, p.move ?? p.text]), [
    ["game.emote", "scared1"],
    ["conversation.say", "[LABO] " + fr.situations.forbidden_hit + " Idée : Boum."],
  ]);
  // A frequent line has no gesture.
  app.calls.length = 0;
  await robot.say("Oui.", { category: "good_pour", gesture: "yes1" });
  assert.equal(app.methods().includes("game.emote"), false);
});

test("emote and look call the game methods with the right parameters, even while he speaks", async () => {
  const { app, robot } = await started({ screenSide: "right" });
  const saying = robot.say("Hum.", { category: "idle" });
  assert.deepEqual(await robot.emote("thoughtful1"), { ok: true, robot: "live" });
  assert.deepEqual(await robot.look("screen"), { ok: true });
  assert.deepEqual(await robot.look("nowhere"), { ok: false });
  await saying;
  assert.deepEqual(app.calls.find(([m]) => m === "game.emote")[1], { move: "thoughtful1" });
  assert.deepEqual(app.calls.filter(([m]) => m === "game.look").map(([, p]) => p), [{ where: "screen", screen_side: "right" }]);
  assert.equal(app.calls.filter(([m]) => m === "conversation.say").length, 1, "only the line goes to the model");
});

test("listen opens the microphone and closes it when the child has finished", async () => {
  const { app, robot } = await started({});
  const mic = () => app.calls.filter(([m]) => m === "conversation.mic").map(([, p]) => p.muted);
  const listening = robot.listen({ timeoutMs: 300 });
  await pause(30);
  assert.deepEqual(mic(), [false]);
  app.notify("conversation.activity", { reason: "user_speech_started" });
  await pause(20);
  app.notify("conversation.activity", { reason: "user_speech_stopped" });
  await pause(30);
  assert.deepEqual(mic(), [false, true]);
  app.notify("conversation.level", { role: "assistant", rms: 1 });
  app.notify("conversation.transcript", { role: "assistant", final: true, text: "Une chaussette." });
  assert.deepEqual(await listening, { heard: true, robot: "live", voice: "docteur", transcript: "Une chaussette." });
});

test("stop interrupts him, clears the moves, and ends a line being waited for", async () => {
  const { app, robot } = await started();
  const saying = robot.say("Une très longue phrase.", { category: "idle" });
  await pause(20);
  await robot.stop();
  await saying;
  assert.ok(app.methods().includes("conversation.interrupt"));
  assert.ok(app.methods().includes("game.stop"));

  // Not ready yet: the line is only waited for, and stop ends the wait.
  const { robot: early } = setup();
  const t0 = Date.now();
  const waiting = early.say("Une phrase qui prendrait plusieurs secondes à dire.", { category: "idle" });
  await pause(10);
  await early.stop();
  await waiting;
  assert.ok(Date.now() - t0 < 500);
});

test("the screen side comes from ?screen= for this session, then from the settings of this browser", () => {
  const store = new Map();
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  assert.equal(chooseScreenSide("", storage), "left");
  assert.equal(chooseScreenSide("?screen=right", storage), "right");
  assert.equal(chooseScreenSide("", storage), "left", "the address is not remembered");
  store.set("savant-fou:settings", JSON.stringify({ version: 1, screen: "right" }));
  assert.equal(chooseScreenSide("", storage), "right");
  assert.equal(chooseScreenSide("?screen=left", storage), "left");
  assert.equal(chooseScreenSide("?screen=up", storage), "right");
  assert.equal(chooseScreenSide("?screen=right", null), "right");
  // The key of before is moved into the settings.
  store.clear();
  store.set("savant-fou:screen", "right");
  assert.equal(chooseScreenSide("", storage), "right");
  assert.equal(store.has("savant-fou:screen"), false);
});

// ---- which client: web/robot-mode.js ----------------------------------------------------------
const location = { host: "reachy-mini.local:7860", protocol: "http:", search: "" };

test("mode: the Node server answers /api/config, the page keeps /api and opens no WebSocket", async () => {
  const app = fakeApp();
  const fetchImpl = async (path) => ({ ok: path === "/api/config", json: async () => ({ robot: "live", voice: "docteur" }) });
  const robot = await chooseRobot({ fetchImpl, WebSocketImpl: app.WebSocket, location, log: quiet });
  assert.equal(robot, apiRobot);
  assert.equal(app.sockets.length, 0);
});

test("mode: no /api and no /rpc, the page falls back to /api without retrying forever", async () => {
  const app = fakeApp({ reachable: false });
  const robot = await chooseRobot({ fetchImpl: contentFetch, WebSocketImpl: app.WebSocket, location, log: quiet, tries: 2, timeoutMs: 100 });
  assert.equal(robot, apiRobot);
  const tries = app.sockets.length;
  await pause(1700);
  assert.equal(app.sockets.length, tries, "the WebSocket is not tried again");
});

test("mode: the app opens /rpc but is not ready yet: the page keeps asking, it never falls back", async () => {
  let refusals = 4; // more than `tries`
  const app = fakeApp({ handlers: { "game.config": () => {
    if (refusals-- > 0) throw new Error("not ready");
    return { app: "potion_lab", languages: ["fr"], language: "fr", persona: "profile" };
  } } });
  const robot = await chooseRobot({ fetchImpl: contentFetch, WebSocketImpl: app.WebSocket, location, log: quiet, tries: 2, timeoutMs: 100 });
  assert.notEqual(robot, apiRobot);
  assert.equal(app.methods().filter((m) => m === "game.config").length, 5);
});

test("mode: another app on /rpc is not driven", async () => {
  const app = fakeApp({ handlers: { "game.config": () => ({ app: "something_else" }) } });
  assert.equal(await chooseRobot({ fetchImpl: contentFetch, WebSocketImpl: app.WebSocket, location, log: quiet }), apiRobot);
});

test("mode: inside the Reachy Mini app, the page drives the robot over /rpc", async () => {
  const app = fakeApp({ handlers: { "game.config": () => ({ app: "potion_lab", languages: ["fr", "en"], language: "en", persona: "profile" }) } });
  const robot = await chooseRobot({ fetchImpl: contentFetch, WebSocketImpl: app.WebSocket, location: { ...location, search: "?screen=right" }, storage: null, log: quiet, timings: fast });
  assert.notEqual(robot, apiRobot);
  assert.equal(app.sockets[0].url, "ws://reachy-mini.local:7860/rpc");
  assert.deepEqual(await robot.getConfig(), { robot: "mock", voice: "docteur", lang: "en", langs: ["en", "fr"], screenSide: "right" });
  await robot.look("screen");
  await pause(10);
  assert.deepEqual(app.calls.find(([m]) => m === "game.look")[1], { where: "screen", screen_side: "right" });
  await robot.look("screen", "left");
  await pause(10);
  assert.deepEqual(app.calls.filter(([m]) => m === "game.look").at(-1)[1], { where: "screen", screen_side: "left" });
});

test("leaving the page mutes the microphone: conversation.mic inside the app, /api/mic with the Node server", async () => {
  const { app, robot } = await started();
  assert.equal(robot.muteOnLeave(), true);
  await pause(20);
  assert.deepEqual(app.calls.at(-1), ["conversation.mic", { muted: true }]);
  assert.equal(app.methods().includes("game.voice"), false, "voice play was not on: left alone");

  // A page that turned voice play on turns it off too, once.
  const voice = await started({ config: VOICE_APP });
  assert.equal(voice.robot.muteOnLeave(), true);
  voice.robot.muteOnLeave();
  await pause(20);
  assert.deepEqual(voice.app.calls.filter(([m]) => m !== "conversation.status"), [
    ["conversation.mic", { muted: true }], ["game.voice", { enabled: false }], ["conversation.mic", { muted: true }],
  ]);

  const { rpc, robot: away } = setup({ reachable: false });
  rpc.close();
  assert.equal(away.muteOnLeave(), false);

  const beacons = [];
  const nav = { sendBeacon: (url, blob) => (beacons.push([url, blob]), true) };
  assert.equal(apiRobot.muteOnLeave({ nav, fetchImpl: () => assert.fail("no fetch when the beacon is sent") }), true);
  assert.equal(beacons[0][0], "/api/mic");
  assert.deepEqual(JSON.parse(await beacons[0][1].text()), { on: false });

  const fetched = [];
  const fetchImpl = (url, init) => (fetched.push([url, init]), Promise.resolve({ ok: true }));
  assert.equal(apiRobot.muteOnLeave({ nav: { sendBeacon: () => false }, fetchImpl }), true);
  assert.equal(fetched[0][0], "/api/mic");
  assert.equal(fetched[0][1].keepalive, true);
  assert.deepEqual(JSON.parse(fetched[0][1].body), { on: false });
});

// ---- voice play: game.voice, game.action ---------------------------------------------------------
const VOICE_APP = { app: "potion_lab", language: "fr", persona: "profile", voice: { enabled: false, max_open_seconds: 30 } };
const results = (app) => app.calls.filter(([m]) => m === "game.action_result").map(([, p]) => p);

test("voice play: the paragraph in the persona, game.voice on before language.set; keys turn it off", async () => {
  const { app, robot } = setup({ config: VOICE_APP });
  assert.equal(robot.canPlayByVoice, true);
  await robot.start({ lang: "fr", players: [], texts: fr, voicePlay: true });
  assert.deepEqual(without(app.methods(), "conversation.status"), ["game.persona", "game.voice", "language.set", "conversation.mic"]);
  assert.deepEqual(app.calls.find(([m]) => m === "game.voice")[1], { enabled: true, max_open_seconds: 120 });
  const persona = app.calls.find(([m]) => m === "game.persona")[1].instructions;
  const base = readFileSync(new URL("../content/fr/instructions.txt", import.meta.url), "utf8");
  assert.ok(persona.startsWith(base.trimEnd()));
  const paragraph = fr.voicePlay.replace("{regles}", fr.voicePlayRules);
  assert.ok(persona.trimEnd().endsWith(paragraph), "the paragraph comes last, after the base rules");
  // It lifts the « no questions » rule only: every other rule, the safety ones first, still applies.
  assert.ok(!persona.includes("{regles}"));
  assert.ok(persona.indexOf(fr.voicePlayRules) < persona.indexOf("\n- ", persona.indexOf("JOUER À LA VOIX")), "said before the bullets");
  assert.match(fr.voicePlayRules, /Toutes les autres règles plus haut s'appliquent toujours, d'abord celles qui protègent les enfants/);
  assert.doesNotMatch(persona, /passe avant les règles plus haut/);

  const solo = setup({ config: VOICE_APP });
  await solo.robot.start({ lang: "fr", players: [], texts: fr, solo: true, voicePlay: true });
  const soloPersona = solo.app.calls.find(([m]) => m === "game.persona")[1].instructions;
  assert.ok(soloPersona.includes(fr.soloRule) && soloPersona.trimEnd().endsWith(paragraph), "a child alone, by voice: both rules");
  assert.match(fr.soloRule, /Tu ne connais pas son prénom et tu ne le lui demandes jamais/, "a lone child's name is never asked");

  const keys = setup({ config: VOICE_APP });
  await keys.robot.start({ lang: "fr", players: [], texts: fr, voicePlay: false });
  assert.deepEqual(keys.app.calls.find(([m]) => m === "game.voice")[1], { enabled: false });
  assert.equal(keys.app.calls.find(([m]) => m === "game.persona")[1].instructions, base, "no paragraph with keys");
});

test("voice play: an app without it (no voice in game.config) is never asked, and voice play is off", async () => {
  const { app, robot } = setup();
  assert.equal(robot.canPlayByVoice, false);
  await robot.start({ lang: "fr", players: [], texts: fr, voicePlay: true });
  assert.equal(app.methods().includes("game.voice"), false);
  assert.doesNotMatch(app.calls.find(([m]) => m === "game.persona")[1].instructions, /game_pour/);
});

test("voice play: each game.action gets the page's verdict at once, ok or the refusal", async () => {
  const { app, robot } = setup({ config: VOICE_APP });
  const seen = [];
  robot.onAction((action) => (seen.push(action), action.type === "pour" ? "ok" : "not_now"));
  await robot.start({ lang: "fr", players: [], texts: fr, voicePlay: true });
  app.notify("game.action", { id: "a1", type: "pour", potion: "bleu" });
  app.notify("game.action", { id: "a2", type: "shake" });
  await pause(20);
  assert.deepEqual(seen, [{ id: "a1", type: "pour", potion: "bleu" }, { id: "a2", type: "shake" }]);
  assert.deepEqual(results(app), [{ id: "a1", ok: true }, { id: "a2", ok: false, reason: "not_now" }]);
  // A failing handler, or an odd answer, is still a refusal with a token.
  robot.onAction(() => {
    throw new Error("boom");
  });
  app.notify("game.action", { id: "a3", type: "shake" });
  await pause(20);
  assert.deepEqual(results(app).at(-1), { id: "a3", ok: false, reason: "error" });
});

test("voice play: a page that is not waiting for a child answers nothing at all", async () => {
  const { app, robot } = setup({ config: VOICE_APP });
  let waiting = false;
  robot.onAction(() => (waiting ? "ok" : null));
  await robot.start({ lang: "fr", players: [], texts: fr, voicePlay: true });
  app.notify("game.action", { id: "i1", type: "pour", potion: "bleu" });
  await pause(20);
  assert.deepEqual(results(app), [], "silent: the page being played answers instead");
  waiting = true;
  app.notify("game.action", { id: "i2", type: "pour", potion: "bleu" });
  await pause(20);
  assert.deepEqual(results(app), [{ id: "i2", ok: true }]);
});

test("voice play: a page that did not turn it on ignores game.action (another page, keys)", async () => {
  const { app, robot } = setup({ config: VOICE_APP });
  let called = 0;
  robot.onAction(() => (called++, "ok"));
  await robot.start({ lang: "fr", players: [], texts: fr, voicePlay: false });
  app.notify("game.action", { id: "b1", type: "shake" });
  await pause(20);
  assert.equal(called, 0);
  assert.deepEqual(results(app), []);
  // Nor before the page's own start has turned it on.
  const early = setup({ config: VOICE_APP });
  early.robot.onAction(() => (called++, "ok"));
  await early.rpc.open();
  early.app.notify("game.action", { id: "b2", type: "shake" });
  await pause(20);
  assert.equal(called, 0);
  assert.deepEqual(results(early.app), []);
});

test("voice play: after the app restarted, the persona and game.voice are applied again", async () => {
  const { app } = await started({ config: VOICE_APP });
  app.calls.length = 0;
  app.sockets[0].close();
  await pause(80);
  assert.deepEqual(without(app.methods(), "conversation.status"), ["game.config", "game.persona", "game.voice", "language.set", "conversation.mic"]);
});

test("voice play: when only voice play was lost, game.voice alone is sent again", async () => {
  let config = { ...VOICE_APP, persona: "custom", voice: { enabled: true, max_open_seconds: 120 } };
  const s = setup({ config: VOICE_APP, handlers: { "game.config": () => config } });
  await s.robot.start({ lang: "fr", players: [], texts: fr, voicePlay: true });
  s.app.calls.length = 0;
  s.app.sockets[0].close(); // the state survived: nothing to do
  await pause(80);
  assert.deepEqual(s.app.methods(), ["game.config"]);
  config = { ...config, voice: { enabled: false, max_open_seconds: 30 } };
  s.app.calls.length = 0;
  s.app.sockets.at(-1).close();
  await pause(80);
  assert.deepEqual(s.app.calls, [["game.config", {}], ["game.voice", { enabled: true, max_open_seconds: 120 }]]);
  // and the page still obeys
  s.robot.onAction(() => "ok");
  s.app.notify("game.action", { id: "c1", type: "shake" });
  await pause(20);
  assert.deepEqual(results(s.app), [{ id: "c1", ok: true }]);
});
