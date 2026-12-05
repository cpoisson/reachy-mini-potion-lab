import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { composeEvent, composeGesture, composeLook, createDocteurBridge, isSilent } from "./docteur.js";

const quiet = { info() {}, warn() {} };
// What the game tells him, in French (content/fr/docteur.json).
const fr = JSON.parse(readFileSync(new URL("../content/fr/docteur.json", import.meta.url), "utf8"));
const persona = { name: "p", instructions: "i", tools: "t", voice: "v", greeting: "g", texts: fr };

// A fake of the app's RPC: records calls, lets the test emit notifications.
function fakeRpc({ failSay = false } = {}) {
  const listeners = new Map();
  const calls = [];
  return {
    calls,
    connected: true,
    emit(method, params) {
      for (const cb of listeners.get(method) ?? []) cb(params);
    },
    on(method, cb) {
      if (!listeners.has(method)) listeners.set(method, new Set());
      listeners.get(method).add(cb);
    },
    async call(method, params) {
      calls.push([method, params]);
      if (method === "conversation.status") return { backend_connected: true };
      if (method === "conversation.say" && failSay) throw new Error("no active session");
      if (method === "conversation.mic") return { muted: params.muted };
      return { ok: true };
    },
    close() {},
  };
}

const robot = {
  currentApp: async () => ({ info: { name: "reachy_mini_conversation_app" }, state: "running" }),
  startApp: async () => ({}),
};
const fast = { startWithinMs: 150, silenceMs: 40, maxMs: 1000, tickMs: 5, silentLineMs: 5 };

test("composeEvent: info lines are announced, flavour lines are ideas", () => {
  assert.equal(
    composeEvent({ text: "Assistant numéro trois, à toi !", category: "turn" }, fr),
    "[LABO] C'est au tour d'un autre assistant de jouer. À annoncer : Assistant numéro trois, à toi !",
  );
  assert.match(composeEvent({ text: "Bravo !", category: "good_pour" }, fr), /bonne potion\. Idée : Bravo !$/);
  assert.match(
    composeEvent({ text: "Il me faut la bleue !", category: "intro", detail: "Potions à verser, dans cet ordre : la potion bleue" }, fr),
    /^\[LABO\] Nouvelle recette à dicter\. Potions à verser, dans cet ordre : la potion bleue\. À annoncer : Il me faut la bleue !$/,
  );
  // An unknown line is announced as is: nothing is lost.
  assert.equal(composeEvent({ text: "Autre chose." }, fr), "[LABO] À annoncer : Autre chose.");
});

test("composeEvent: the Piège doubt names both colours and asks him to have the child choose", () => {
  const event = composeEvent({
    text: "Je ne sais plus. C'est la potion verte ou la potion rouge ? Choisis pour moi.",
    category: "piege_doubt",
    detail: "Les deux potions : la potion verte et la potion rouge",
  }, fr);
  assert.match(event, /demande à l'assistant de choisir pour toi/);
  assert.match(event, /Les deux potions : la potion verte et la potion rouge\. À annoncer : Je ne sais plus\./);
  assert.match(composeEvent({ text: "Je le savais.", category: "piege_relief" }, fr), /Idée : Je le savais\.$/);
});

test("colour names of the memory game are not spoken", async () => {
  assert.equal(isSilent("color_bleu"), true);
  assert.equal(isSilent("turn"), false);
  const rpc = fakeRpc();
  const bridge = createDocteurBridge({ rpc, robot, persona, log: quiet, timings: fast });
  await bridge.start();
  await bridge.say("Bleu !", { category: "color_bleu" });
  assert.equal(rpc.calls.some(([m]) => m === "conversation.say"), false);
});

test("start applies the persona and mutes the microphone", async () => {
  const rpc = fakeRpc();
  const bridge = createDocteurBridge({ rpc, robot, persona, log: quiet, timings: fast });
  assert.equal(bridge.robotState, "mock");
  await bridge.start();
  assert.equal(bridge.robotState, "live");
  const methods = rpc.calls.map(([m]) => m);
  assert.deepEqual(
    methods.filter((m) => m !== "conversation.status"),
    ["personalities.save", "personalities.apply", "conversation.mic"],
  );
  assert.deepEqual(rpc.calls.at(-1), ["conversation.mic", { muted: true }]);
});

test("say resolves once he has stopped speaking, with what he said", async () => {
  const rpc = fakeRpc();
  const bridge = createDocteurBridge({ rpc, robot, persona, log: quiet, timings: fast });
  await bridge.start();
  let done = false;
  const saying = bridge.say("Bravo !", { category: "good_pour" }).then((out) => {
    done = true;
    return out;
  });
  const speak = setInterval(() => rpc.emit("conversation.level", { role: "assistant", rms: 1 }), 10);
  await new Promise((r) => setTimeout(r, 120));
  assert.equal(done, false, "still speaking");
  rpc.emit("conversation.transcript", { role: "assistant", final: true, text: "Pas mal." });
  clearInterval(speak);
  const out = await saying;
  assert.equal(out.transcript, "Pas mal.");
  assert.equal(out.robot, "live");
  assert.match(rpc.calls.find(([m]) => m === "conversation.say")[1].text, /^\[LABO\] /);
});

test("say gives up when he stays silent, and never blocks when the app fails", async () => {
  const rpc = fakeRpc();
  const bridge = createDocteurBridge({ rpc, robot, persona, log: quiet, timings: fast });
  await bridge.start();
  const t0 = Date.now();
  await bridge.say("Hum.", { category: "idle" });
  assert.ok(Date.now() - t0 < 600);

  const broken = createDocteurBridge({ rpc: fakeRpc({ failSay: true }), robot, persona, log: quiet, timings: fast });
  await broken.start();
  const out = await broken.say("Hum.", { category: "idle" });
  assert.equal(out.robot, "mock");
});

test("mic opens only while asked", async () => {
  const rpc = fakeRpc();
  const bridge = createDocteurBridge({ rpc, robot, persona, log: quiet, timings: fast });
  await bridge.start();
  assert.deepEqual(await bridge.mic(true), { ok: true, muted: false });
  assert.deepEqual(await bridge.mic(false), { ok: true, muted: true });
});

test("composeGesture: strong moments only, with the app's own tools", () => {
  assert.match(composeGesture({ move: "scared1", category: "forbidden_hit" }, fr), /Ne dis rien.*play_emotion.*« scared »/);
  assert.match(composeGesture({ move: "dance1", category: "reaction" }, fr), /appelle l'outil dance\.$/);
  assert.match(composeGesture({ move: "sleep1", category: "reaction" }, fr), /« sleepy »/);
  assert.equal(composeGesture({ move: "yes1", category: "good_pour" }, fr), null); // frequent line: no gesture
  assert.equal(composeGesture({ move: "toc-toc-toc", category: "reaction" }, fr), null); // no fitting tool
  assert.equal(composeGesture({ category: "reaction" }, fr), null);
});

test("a gesture is its own message, sent before the line, once the tool has run", async () => {
  const rpc = fakeRpc();
  const bridge = createDocteurBridge({ rpc, robot, persona, log: quiet, timings: { ...fast, gestureMs: 300 } });
  await bridge.start();
  const saying = bridge.say("Boum.", { category: "forbidden_hit", gesture: "scared1" });
  await new Promise((r) => setTimeout(r, 40));
  const said = () => rpc.calls.filter(([m]) => m === "conversation.say").map(([, p]) => p.text);
  assert.equal(said().length, 1, "the line waits for the gesture");
  assert.match(said()[0], /Fais seulement un geste/);
  rpc.emit("conversation.activity", { reason: "tool_result_ready" });
  await saying;
  assert.equal(said().length, 2);
  assert.match(said()[1], /Idée : Boum\.$/);

  // If he never runs the tool, the line still goes out.
  const late = createDocteurBridge({ rpc: fakeRpc(), robot, persona, log: quiet, timings: { ...fast, gestureMs: 30 } });
  await late.start();
  await late.say("Boum.", { category: "forbidden_hit", gesture: "scared1" });
});

test("composeLook: towards the screen, away from it, back to the children", () => {
  assert.match(composeLook({ where: "screen" }, fr), /Ne dis rien.*move_head.*« left »/);
  assert.match(composeLook({ where: "away" }, fr), /« right »/);
  assert.match(composeLook({ where: "front" }, fr), /« front »/);
  assert.match(composeLook({ where: "screen", screenSide: "right" }, fr), /« right »/);
  assert.match(composeLook({ where: "away", screenSide: "right" }, fr), /« left »/);
  assert.equal(composeLook({ where: "up" }, fr), null);
});

test("a head turn is its own message; a line waits for it and is never cut by one", async () => {
  const rpc = fakeRpc();
  const bridge = createDocteurBridge({ rpc, robot, persona, log: quiet, timings: { ...fast, gestureMs: 200 } });
  await bridge.start();
  const said = () => rpc.calls.filter(([m]) => m === "conversation.say").map(([, p]) => p.text);

  assert.deepEqual(bridge.look("screen"), { ok: true });
  const saying = bridge.say("Pas mal.", { category: "good_pour" });
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(said().length, 1, "the line waits for the head turn");
  assert.match(said()[0], /move_head/);
  // A turn asked while a line is being said is dropped.
  assert.deepEqual(bridge.look("away"), { ok: false });
  rpc.emit("conversation.activity", { reason: "tool_result_ready" });
  await saying;
  assert.equal(said().length, 2);
  assert.match(said()[1], /Idée : Pas mal\.$/);
  assert.deepEqual(bridge.look("nowhere"), { ok: false });
});

test("a silent gesture on its own: sent when he is quiet, dropped while he speaks", async () => {
  const rpc = fakeRpc();
  const bridge = createDocteurBridge({ rpc, robot, persona, log: quiet, timings: { ...fast, gestureMs: 30 } });
  await bridge.start();
  const said = () => rpc.calls.filter(([m]) => m === "conversation.say").map(([, p]) => p.text);
  assert.equal(bridge.emote("thoughtful1").ok, true);
  await new Promise((r) => setTimeout(r, 60));
  assert.match(said()[0], /Ne dis rien.*play_emotion.*« thinking »/);
  assert.equal(bridge.emote("toc-toc-toc").ok, false); // no fitting tool
  const saying = bridge.say("Pas mal.", { category: "good_pour" });
  assert.equal(bridge.emote("curious1").ok, false); // he is speaking
  await saying;
});

test("a robot that is slow at start is retried until the Docteur is ready", async () => {
  let calls = 0;
  const slowRobot = {
    currentApp: async () => {
      if (++calls === 1) throw new Error("timeout");
      return { info: { name: "reachy_mini_conversation_app" }, state: "running" };
    },
    startApp: async () => ({}),
  };
  const bridge = createDocteurBridge({ rpc: fakeRpc(), robot: slowRobot, persona, log: quiet, timings: { ...fast, retryStartMs: 20 } });
  await bridge.start();
  assert.equal(bridge.robotState, "mock");
  await new Promise((r) => setTimeout(r, 120));
  assert.equal(bridge.robotState, "live");
  await bridge.shutdown();
});

test("start sets the app's language once the persona is applied, without breaking on an older app", async () => {
  const rpc = fakeRpc();
  const bridge = createDocteurBridge({ rpc, robot, persona: { ...persona, language: "en" }, log: quiet, timings: fast });
  await bridge.start();
  const methods = rpc.calls.map(([m]) => m).filter((m) => m !== "conversation.status");
  assert.deepEqual(methods, ["personalities.save", "personalities.apply", "language.get", "language.set", "conversation.mic"]);
  assert.deepEqual(rpc.calls.find(([m]) => m === "language.set")[1], { language: "en", scope: "profile" });

  // Already in that language: nothing to set.
  const same = fakeRpc();
  same.call = ((call) => async (method, params) => (method === "language.get" ? (same.calls.push([method]), { language: "en" }) : call(method, params)))(same.call);
  await createDocteurBridge({ rpc: same, robot, persona: { ...persona, language: "en" }, log: quiet, timings: fast }).start();
  assert.equal(same.calls.some(([m]) => m === "language.set"), false);

  // An app without the language methods: the Docteur is ready all the same.
  const old = fakeRpc();
  old.call = ((call) => async (method, params) => {
    if (method.startsWith("language.")) throw new Error("Method not found");
    return call(method, params);
  })(old.call);
  const bridgeOld = createDocteurBridge({ rpc: old, robot, persona: { ...persona, language: "en" }, log: quiet, timings: fast });
  await bridgeOld.start();
  assert.equal(bridgeOld.robotState, "live");
});

test("setPersona applies another language's persona and texts", async () => {
  const rpc = fakeRpc();
  const bridge = createDocteurBridge({ rpc, robot, persona, log: quiet, timings: fast });
  await bridge.start();
  const texts = { ...fr, idea: "Idea: {texte}", situations: { ...fr.situations, good_pour: "A good pour." } };
  assert.deepEqual(await bridge.setPersona({ ...persona, instructions: "other", language: "en", texts }), { ok: true });
  assert.equal(bridge.robotState, "live");
  const saves = rpc.calls.filter(([m]) => m === "personalities.save").map(([, p]) => p.instructions);
  assert.deepEqual(saves, ["i", "other"]);
  setTimeout(() => {
    rpc.emit("conversation.level", { role: "assistant" });
    rpc.emit("conversation.transcript", { role: "assistant", final: true, text: "Nice." });
  }, 20);
  await bridge.say("Nice.", { category: "good_pour" });
  assert.equal(rpc.calls.filter(([m]) => m === "conversation.say").at(-1)[1].text, "[LABO] A good pour. Idea: Nice.");
});

// ---- listening to one child (the Invention game) -----------------------------
const micCalls = (rpc) => rpc.calls.filter(([m]) => m === "conversation.mic").map(([, p]) => p.muted);

test("listen opens the microphone, closes it when the child has finished, waits for the reply", async () => {
  const rpc = fakeRpc();
  const bridge = createDocteurBridge({ rpc, robot, persona, log: quiet, timings: { ...fast, listenMs: 300 } });
  await bridge.start();
  let done = false;
  const listening = bridge.listen().then((out) => {
    done = true;
    return out;
  });
  await new Promise((r) => setTimeout(r, 30));
  assert.deepEqual(micCalls(rpc), [true, false], "muted at start, open while listening");
  rpc.emit("conversation.activity", { reason: "user_speech_started" });
  await new Promise((r) => setTimeout(r, 30));
  rpc.emit("conversation.activity", { reason: "user_speech_stopped" });
  await new Promise((r) => setTimeout(r, 30));
  assert.deepEqual(micCalls(rpc), [true, false, true], "closed as soon as the child has finished");
  assert.equal(done, false, "the Docteur has not answered yet");
  const speak = setInterval(() => rpc.emit("conversation.level", { role: "assistant", rms: 1 }), 10);
  await new Promise((r) => setTimeout(r, 80));
  rpc.emit("conversation.transcript", { role: "assistant", final: true, text: "Une chaussette. Audacieux." });
  clearInterval(speak);
  const out = await listening;
  assert.equal(out.heard, true);
  assert.equal(out.transcript, "Une chaussette. Audacieux.");
});

test("listen gives up when nobody speaks, but never cuts a child in mid-sentence", async () => {
  const rpc = fakeRpc();
  const bridge = createDocteurBridge({
    rpc, robot, persona, log: quiet,
    timings: { ...fast, listenMs: 60, listenMoreMs: 80, listenMaxMs: 400 },
  });
  await bridge.start();
  const silent = await bridge.listen();
  assert.equal(silent.heard, false);
  assert.deepEqual(micCalls(rpc).slice(-2), [false, true], "the microphone is closed again");

  // a child who starts late and speaks past the first deadline is still heard
  const listening = bridge.listen();
  await new Promise((r) => setTimeout(r, 40));
  rpc.emit("conversation.activity", { reason: "user_speech_started" });
  await new Promise((r) => setTimeout(r, 90));
  rpc.emit("conversation.activity", { reason: "user_speech_stopped" });
  rpc.emit("conversation.level", { role: "assistant", rms: 1 });
  rpc.emit("conversation.transcript", { role: "assistant", final: true, text: "Bien." });
  assert.equal((await listening).heard, true);
});

test("listen: stop closes the microphone at once; without the Docteur nothing is heard", async () => {
  const rpc = fakeRpc();
  const bridge = createDocteurBridge({ rpc, robot, persona, log: quiet, timings: { ...fast, listenMs: 2000 } });
  assert.equal((await bridge.listen()).heard, false, "not started: no microphone");
  assert.deepEqual(micCalls(rpc), []);
  await bridge.start();
  const listening = bridge.listen();
  await new Promise((r) => setTimeout(r, 30));
  await bridge.stop();
  assert.equal((await listening).heard, false);
  assert.equal(micCalls(rpc).at(-1), true);
});
