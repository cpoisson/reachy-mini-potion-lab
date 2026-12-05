// Voice play on the page: web/voice-play.js (the input queue shared by keys and voice actions, the
// microphone policy), with the real engine on the fake io of test/engine/fixtures.js.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createInputQueue, actionToInput, createMicPolicy, voiceRoundMeta, MIC_REARM_MS, VOICE_MIC_OPEN_SECONDS } from "../web/voice-play.js";
import { runGame } from "../web/engine/game.js";
import { makeContent, createFakeIo } from "./engine/fixtures.js";

const POTIONS = ["bleu", "jaune", "vert", "rouge", "orange", "mauve"];
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const T = { timeout: 5000 };

async function until(check, what = "condition") {
  for (let i = 0; i < 400; i++) {
    if (check()) return;
    await pause(2);
  }
  assert.fail(`timed out waiting for ${what}`);
}

// ---- the queue: one path for keys and voice actions ------------------------------------------
test("queue: a voice action is judged by the wait's verdict, and only an ok one is handed over", async () => {
  const q = createInputQueue();
  assert.equal(q.offer({ type: "shake" }), "not_now", "nobody waits");
  const verdict = (x) => (x.type === "potion" ? (x.potionId === "bleu" ? "already_poured" : "ok") : "not_now");
  const waiting = q.nextInput({ timeoutMs: 1000, verdict });
  assert.equal(q.waiting, true);
  assert.equal(q.offer({ type: "shake" }), "not_now");
  assert.equal(q.offer({ type: "potion", potionId: "bleu" }), "already_poured");
  assert.equal(q.offer(null), "unknown");
  assert.equal(q.waiting, true, "a refusal leaves the wait as it was");
  assert.equal(q.offer({ type: "potion", potionId: "jaune" }), "ok");
  assert.deepEqual(await waiting, { type: "potion", potionId: "jaune" });
  assert.equal(q.waiting, false);
});

test("queue: a key and a voice action never both act on the same wait", async () => {
  const q = createInputQueue();
  const first = q.nextInput({ timeoutMs: 1000, verdict: () => "ok" });
  assert.equal(q.press({ type: "shake" }), true);
  assert.equal(q.offer({ type: "shake" }), "not_now", "the key took the wait");
  assert.deepEqual(await first, { type: "shake" });

  const second = q.nextInput({ timeoutMs: 1000, verdict: () => "ok" });
  assert.equal(q.offer({ type: "potion", potionId: "rouge" }), "ok");
  assert.equal(q.press({ type: "potion", potionId: "vert" }), false, "the voice action took the wait: the key is dropped");
  assert.deepEqual(await second, { type: "potion", potionId: "rouge" });

  // Keys are handed over whatever the verdict says (the engine sorts them out), as before.
  const third = q.nextInput({ timeoutMs: 1000, verdict: () => "not_now" });
  assert.equal(q.press({ type: "potion", potionId: "vert" }), true);
  assert.deepEqual(await third, { type: "potion", potionId: "vert" });
});

test("queue: Escape with nobody waiting is kept for the next wait; a silent wait ends with null", async () => {
  const seen = [];
  const q = createInputQueue({ onWaiting: (on) => seen.push(on) });
  assert.equal(q.press({ type: "menu" }), false);
  assert.deepEqual(await q.nextInput({ timeoutMs: 1000 }), { type: "menu" });
  assert.equal(await q.nextInput({ timeoutMs: 0 }), null);
  assert.equal(await q.nextInput({ timeoutMs: 10 }), null);
  assert.deepEqual(seen, [true, false], "the drain is not a wait; the silent one starts and ends");
});

test("a game.action becomes the input its key gives; unknown games and potions are refused", () => {
  assert.deepEqual(actionToInput({ type: "choose", game: "recette" }, POTIONS), { type: "mode", key: "1" });
  assert.deepEqual(actionToInput({ type: "choose", game: "libre" }, POTIONS), { type: "mode", key: "4" });
  assert.deepEqual(actionToInput({ type: "choose", game: "invention" }, POTIONS), { type: "mode", key: "5" });
  assert.deepEqual(actionToInput({ type: "pour", potion: "mauve" }, POTIONS), { type: "potion", potionId: "mauve" });
  assert.deepEqual(actionToInput({ type: "shake" }, POTIONS), { type: "shake" });
  for (const bad of [{ type: "choose", game: "cuisine" }, { type: "pour", potion: "rose" }, { type: "dance" }, null]) {
    assert.equal(actionToInput(bad, POTIONS), null);
  }
  const q = createInputQueue();
  q.nextInput({ timeoutMs: 20, verdict: () => "ok" });
  assert.equal(q.offer(actionToInput({ type: "choose", game: "cuisine" }, POTIONS)), "unknown");
});

// ---- the microphone ----------------------------------------------------------------------------
function fakeTimers() {
  let id = 0;
  const pending = new Map();
  return {
    setTimeout: (fn, ms) => (pending.set(++id, { fn, ms }), id),
    clearTimeout: (key) => pending.delete(key),
    fire() {
      const due = [...pending.entries()];
      pending.clear();
      for (const [, { fn }] of due) fn();
      return due.map(([, { ms }]) => ms);
    },
    get count() {
      return pending.size;
    },
  };
}

function micSetup({ voice = true } = {}) {
  const calls = [];
  const signs = [];
  const timers = fakeTimers();
  const mic = createMicPolicy({ mic: async (on) => calls.push(on), setListening: (on) => signs.push(on), voice, timers, log: { warn() {} } });
  return { mic, calls, signs, timers };
}

test("mic by voice: open while the engine waits, closed while he speaks, shown on the screen", async () => {
  const { mic, calls, signs } = micSetup();
  mic.setWaiting(true);
  await mic.settled();
  assert.deepEqual(calls, [true]);
  let release;
  const speech = mic.speaking(() => new Promise((r) => (release = r)));
  await mic.settled();
  assert.deepEqual(calls, [true, false], "closed for his line");
  release("done");
  assert.equal(await speech, "done");
  await mic.settled();
  assert.deepEqual(calls, [true, false, true], "open again once he has finished, the wait going on");
  mic.setWaiting(false);
  await mic.settled();
  assert.deepEqual(calls, [true, false, true, false]);
  assert.deepEqual(signs, [true, false, true, false]);
  // A wait that starts while he speaks opens nothing until he is done.
  const quiet = micSetup();
  const line = quiet.mic.speaking(() => pause(10));
  quiet.mic.setWaiting(true);
  await quiet.mic.settled();
  assert.deepEqual(quiet.calls, []);
  await line;
  await quiet.mic.settled();
  assert.deepEqual(quiet.calls, [true]);
});

test("mic by voice: re-armed (muted, then opened) before the app's limit, only while open", async () => {
  assert.ok(MIC_REARM_MS < VOICE_MIC_OPEN_SECONDS * 1000);
  const { mic, calls, timers } = micSetup();
  mic.setWaiting(true);
  assert.deepEqual(timers.fire(), [MIC_REARM_MS]);
  assert.deepEqual(timers.fire(), [MIC_REARM_MS], "and again for a very long wait");
  await mic.settled();
  assert.deepEqual(calls, [true, false, true, false, true]);
  mic.setWaiting(false);
  assert.equal(timers.count, 0, "closed: nothing to re-arm");
});

test("mic: push-to-talk works in both ways of playing; with keys a wait opens nothing", async () => {
  const keys = micSetup({ voice: false });
  keys.mic.setWaiting(true);
  keys.mic.hold(true);
  keys.mic.hold(true);
  keys.mic.hold(false);
  await keys.mic.settled();
  assert.deepEqual(keys.calls, [true, false]);
  assert.deepEqual(keys.signs, [], "no sign with keys, as before");
  assert.equal(keys.timers.count, 0);

  const voice = micSetup();
  voice.mic.setWaiting(true);
  voice.mic.hold(true);
  voice.mic.hold(false);
  await voice.mic.settled();
  assert.deepEqual(voice.calls, [true], "releasing p during a wait leaves it open");
  voice.mic.setWaiting(false);
  voice.mic.hold(true);
  voice.mic.hold(false);
  await voice.mic.settled();
  assert.deepEqual(voice.calls, [true, false, true, false]);
});

// ---- with the real engine ----------------------------------------------------------------------
// The engine on the fake io, its inputs through the page's queue, its lines through the mic policy.
function voiceGame({ listens = null } = {}) {
  const content = makeContent();
  content.settings.players = 1;
  content.settings.idleMs = 300;
  content.settings.playMode = "voice";
  const fake = createFakeIo({ listens });
  const calls = [];
  const mic = createMicPolicy({ mic: async (on) => calls.push(on), voice: true, log: { warn() {} } });
  const queue = createInputQueue({ onWaiting: (on) => mic.setWaiting(on) });
  const saidWithMic = [];
  const say = fake.io.say;
  fake.io.say = (text) => mic.speaking(() => {
    saidWithMic.push([text.split(" ")[0], mic.open]);
    return say(text);
  });
  fake.io.nextInput = queue.nextInput;
  const game = runGame(fake.io, content);
  const act = async (action) => {
    await until(() => queue.waiting, `a wait before ${JSON.stringify(action)}`);
    return queue.offer(actionToInput(action, POTIONS));
  };
  const end = async () => {
    fake.controller.abort();
    await game;
  };
  return { fake, queue, mic, calls, saidWithMic, act, end };
}

test("by voice with the engine: a whole Recette, the verdicts, a line after each pour", T, async () => {
  const g = voiceGame();
  assert.equal(await g.act({ type: "pour", potion: "bleu" }), "not_now", "on the menu");
  assert.equal(await g.act({ type: "choose", game: "cuisine" }), "unknown");
  assert.equal(await g.act({ type: "choose", game: "recette" }), "ok");
  assert.equal(await g.act({ type: "shake" }), "not_now", "nothing poured yet");
  assert.equal(await g.act({ type: "pour", potion: "bleu" }), "ok");
  assert.equal(await g.act({ type: "pour", potion: "jaune" }), "ok");
  assert.equal(await g.act({ type: "shake" }), "ok");
  await until(() => g.fake.labCalls("react").length === 1, "the reaction");
  await g.end();
  assert.deepEqual(g.fake.labCalls("pour").map(([id]) => id), ["bleu", "jaune"]);
  const cats = g.fake.cats();
  assert.equal(cats[cats.indexOf("intro") + 1], "good_pour", "the first pour got its line");
  assert.ok(cats.includes("ask_shake"), "the last one is followed by ask_shake");
  // The microphone was never open while he said a line, and was opened for the waits.
  assert.deepEqual(g.saidWithMic.filter(([, open]) => open), []);
  assert.ok(g.calls.filter((on) => on).length >= 4, "opened for the menu, two pours and the shake");
});

test("by voice with the engine: Libre, already_poured, and a shake only after two potions", T, async () => {
  const g = voiceGame();
  assert.equal(await g.act({ type: "choose", game: "libre" }), "ok");
  assert.equal(await g.act({ type: "pour", potion: "bleu" }), "ok");
  assert.equal(await g.act({ type: "shake" }), "not_now");
  assert.equal(await g.act({ type: "pour", potion: "bleu" }), "already_poured");
  assert.equal(await g.act({ type: "pour", potion: "jaune" }), "ok");
  assert.equal(await g.act({ type: "shake" }), "ok");
  await until(() => g.fake.labCalls("react").length === 1, "the reaction");
  await g.end();
  assert.deepEqual(g.fake.labCalls("react"), [["mousse"]]);
  assert.equal(g.fake.cats().filter((c) => c === "good_pour").length, 2);
  assert.deepEqual(g.saidWithMic.filter(([, open]) => open), []);
});

test("by voice with the engine: a key and a voice action at once act once; the mic closes on Escape", T, async () => {
  const g = voiceGame();
  assert.equal(await g.act({ type: "choose", game: "recette" }), "ok");
  await until(() => g.queue.waiting, "the first pour");
  assert.equal(g.queue.press({ type: "potion", potionId: "bleu" }), true);
  assert.equal(g.queue.offer({ type: "potion", potionId: "bleu" }), "not_now");
  await until(() => g.queue.waiting, "the second pour");
  assert.equal(g.mic.open, true);
  g.queue.press({ type: "menu" });
  assert.equal(g.mic.open, false, "closed at once on Escape");
  await until(() => g.fake.labCalls("showMenu").length === 2, "the menu again");
  await g.end();
  assert.deepEqual(g.fake.labCalls("pour").map(([id]) => id), ["bleu"]);
});

test("by voice: Invention keeps its own listening; the policy only opens for the shake", T, async () => {
  const g = voiceGame({ listens: [true, true] });
  assert.equal(await g.act({ type: "choose", game: "invention" }), "ok");
  await g.mic.settled();
  const before = g.calls.length;
  assert.equal(g.calls.at(-1), false, "closed once the game is chosen");
  assert.equal(await g.act({ type: "shake" }), "ok");
  await until(() => g.fake.labCalls("react").length === 1, "the reaction");
  await g.end();
  const listens = g.fake.log.filter((e) => e.name === "listen");
  assert.ok(listens.length >= 2, "io.listen as before");
  assert.deepEqual(g.calls.slice(before, before + 2), [true, false], "nothing during the two answers; opened for the shake only");
});

test("the start of a Recette or Libre round by voice tells him the child will speak", () => {
  const fr = JSON.parse(readFileSync(new URL("../content/fr/docteur.json", import.meta.url), "utf8"));
  const page = fr.page;
  const intro = { category: "intro", detail: "Potions à verser, dans cet ordre : bleu, puis jaune." };
  assert.deepEqual(voiceRoundMeta(intro, "recette", page), { category: "intro", detail: `Potions à verser, dans cet ordre : bleu, puis jaune. ${page.voiceRound}` });
  assert.deepEqual(voiceRoundMeta({ category: "libre_invite" }, "libre", page), { category: "libre_invite", detail: page.voiceRound });
  assert.equal(voiceRoundMeta(intro, "piege", page), intro, "Piège unchanged");
  const pour = { category: "good_pour" };
  assert.equal(voiceRoundMeta(pour, "recette", page), pour);
});
