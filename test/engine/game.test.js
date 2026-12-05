import { test } from "node:test";
import assert from "node:assert/strict";
import { STORE_KEYS } from "../../web/engine/game.js";
import { numberWords } from "../../web/engine/words.js";
import { makeContent, play, createFakeIo, P, SHAKE, NEXT, MENU, MODE, WAIT, ABORT } from "./fixtures.js";
import { runGame } from "../../web/engine/game.js";

const unhandled = [];
process.on("unhandledRejection", (e) => unhandled.push(e));

const T = { timeout: 5000 };
const idx = (arr, x, from = 0) => arr.indexOf(x, from);
// variants alternate A/B (never the same twice in a row): compare without the letter
const turnLines = (f) => f.says().filter((s) => s.startsWith("turn ")).map((s) => s.replace(/^turn [AB]/, "turn"));
const pours = (f) => f.labCalls("pour").map((a) => a[0]);

test("start: welcome, menu with keys 1 to 4, then the chosen mode", T, async () => {
  const f = await play({ script: [MODE("4")] });
  assert.deepEqual(f.cats().slice(0, 3), ["welcome", "menu", "mode_libre"]);
  const menu = f.labCalls("showMenu")[0][0];
  assert.deepEqual(menu.map((m) => m.key), ["1", "2", "3", "4"]);
  assert.deepEqual(menu.map((m) => m.id), ["recette", "piege", "memoire", "libre"]);
  assert.deepEqual(f.labCalls("showMenu")[1], [null]);
  assert.deepEqual(f.labCalls("setMode").at(-1), [{ id: "libre", label: "Libre" }]);
  assert.equal(f.log[0].name, "store.get");
  assert.deepEqual(unhandled, []);
});

test("menu ignores potions and unknown mode keys", T, async () => {
  const f = await play({ script: [P("bleu"), SHAKE, NEXT, MODE("9"), MODE("4")] });
  assert.equal(f.labCalls("showMenu").length, 2);
  assert.deepEqual(f.cats().slice(0, 3), ["welcome", "menu", "mode_libre"]);
});

test("Recette: two rounds, level goes 1 to 2, full round sequence", T, async () => {
  const f = await play({
    script: [
      MODE("1"),
      P("bleu"), P("jaune"), SHAKE, NEXT,
      P("bleu"), P("jaune"), P("rouge"), SHAKE, NEXT,
    ],
  });
  const t = f.trace();
  const from = idx(t, "say:mode_recette");
  assert.ok(from > 0);
  // round 1: objective, intro, turn call, 2 pours, ask shake, shake, reaction, celebrate, reset
  const round1 = t.slice(from, idx(t, "lab.reset"));
  assert.deepEqual(
    round1.filter((x) => !/^lab\.(setTurn|setObjective|flashPotion|setPrompt)/.test(x)),
    ["say:mode_recette", "say:intro", "say:turn", "lab.pour:bleu", "lab.pour:jaune", "say:ask_shake", "lab.shake",
      "lab.react:mousse", "emote:amazed1", "say:reaction", "lab.celebrate"],
  );
  assert.deepEqual(f.labCalls("setObjective").filter((a) => a[0])[0], [{ steps: ["bleu", "jaune"], done: 0, forbidden: [], hidden: false }]);
  // (the engine has already started round 3 when the script runs out)
  assert.deepEqual(f.says().filter((s) => s.startsWith("intro")), ["intro r01", "intro r02", "intro r03"]);
  assert.deepEqual(pours(f), ["bleu", "jaune", "bleu", "jaune", "rouge"]);
  assert.equal(f.labCalls("react").length, 2);
  assert.deepEqual(f.labCalls("react")[1], ["arcenciel"]);
  assert.equal(f.labCalls("reset").length >= 2, true);
  // the emotion is started right before its line
  const e = f.log.findIndex((x) => x.name === "emote" && x.args[0] === "amazed1");
  assert.equal(f.log[e + 1].name, "say");
  assert.match(f.log[e + 1].args[0], /^reaction mousse_fiole/);
});

test("Recette: wrong pour gets one line then a hint, repeated wrong keys do not stack speeches", T, async () => {
  const f = await play({
    script: [MODE("1"), P("vert"), P("orange"), P("vert"), P("bleu"), P("rouge"), P("jaune"), SHAKE, NEXT],
  });
  assert.equal(f.cats().filter((c) => c === "wrong_pour").length, 2); // one for step 1, one for step 2
  assert.deepEqual(pours(f).slice(0, 2), ["bleu", "jaune"]);
  const flashes = f.labCalls("flashPotion");
  assert.deepEqual(flashes.slice(0, 7), [
    ["vert", "bad"], ["bleu", "hint"],
    ["orange", "bad"], ["bleu", "hint"],
    ["vert", "bad"], ["bleu", "hint"],
    ["bleu", "ok"],
  ]);
  // between the first bad flash and the first hint there is exactly one line
  const t = f.trace();
  const a = t.indexOf("lab.flashPotion:vert");
  assert.deepEqual(t.slice(a, a + 3), ["lab.flashPotion:vert", "say:wrong_pour", "lab.flashPotion:bleu"]);
  // the failed pours did not move the assistant: still assistant 1 when bleu is poured
  const turns = f.labCalls("setTurn").map((x) => x[0]);
  assert.deepEqual(turns.slice(0, 7), [null, 1, 1, 1, 1, 1, 2].slice(0, 7).map((x, i) => (i === 0 ? null : x)));
});

test("Recette: three mistakes keep the level", T, async () => {
  const f = await play({
    script: [MODE("1"), P("vert"), P("vert"), P("vert"), P("bleu"), P("jaune"), SHAKE, NEXT, P("bleu"), P("jaune"), SHAKE, NEXT],
  });
  assert.deepEqual(f.says().filter((s) => s.startsWith("intro")), ["intro r01", "intro r01", "intro r02"]);
});

test("praise is short and not systematic", T, async () => {
  const quiet = await play({ script: [MODE("1"), P("bleu"), P("jaune"), SHAKE, NEXT] });
  assert.equal(quiet.cats().filter((c) => c === "good_pour").length, 0);
  const chatty = await play({
    random: () => 0.1,
    script: [MODE("1"), P("bleu"), P("jaune"), SHAKE, NEXT, P("bleu"), P("jaune"), P("rouge"), SHAKE, NEXT],
  });
  // never after the last pour (the reaction follows), never twice in a row
  assert.equal(chatty.cats().filter((c) => c === "good_pour").length, 2);
});

test("Piège: forbidden potion explodes, no shake, no celebration, then Entrée resets", T, async () => {
  const f = await play({ script: [MODE("2"), P("bleu"), P("rouge"), NEXT] });
  const t = f.trace();
  const from = idx(t, "say:intro");
  assert.deepEqual(
    t.slice(from, idx(t, "lab.reset")).filter((x) => !/setTurn|setObjective|flashPotion|setPrompt/.test(x)),
    ["say:intro", "say:turn", "lab.pour:bleu", "lab.pour:rouge", "lab.react:explosion", "emote:scared1", "say:forbidden_hit"],
  );
  assert.deepEqual(f.labCalls("celebrate"), []);
  assert.equal(f.cats().includes("ask_shake"), false);
  assert.deepEqual(f.labCalls("setObjective").filter((a) => a[0])[0], [{ steps: ["bleu", "jaune"], forbidden: ["rouge"], done: 0, hidden: false }]);
});

test("Piège: complete round, then next level", T, async () => {
  const f = await play({ script: [MODE("2"), P("bleu"), P("jaune"), SHAKE, NEXT, P("bleu"), P("mauve"), NEXT] });
  assert.deepEqual(f.says().filter((s) => s.startsWith("intro")), ["intro t01", "intro t02", "intro t02"]);
  assert.deepEqual(f.labCalls("react"), [["mousse"], ["explosion"]]);
  assert.equal(f.labCalls("celebrate").length, 1);
});

test("Mémoire: success, then failure beats the record and is stored", T, async () => {
  // with random() = 0.5 the sequence is rouge, vert, then grows with rouge
  const f = await play({
    script: [MODE("3"), P("rouge"), P("vert"), P("rouge"), P("vert"), P("bleu"), NEXT],
  });
  const hints = f.labCalls("flashPotion").filter((a) => a[1] === "hint").map((a) => a[0]);
  assert.deepEqual(hints.slice(0, 5), ["rouge", "vert", "rouge", "vert", "rouge"]);
  assert.deepEqual(f.cats().slice(2, 8), ["mode_memoire", "memory_watch", "color_rouge", "color_vert", "memory_your_turn", "turn"]);
  const obj = f.labCalls("setObjective").filter((a) => a[0]);
  assert.deepEqual(obj[0], [{ steps: ["rouge", "vert"], done: 0, forbidden: [], hidden: true }]);
  assert.ok(obj.some((a) => a[0]?.done === 2 && a[0].steps.length === 2));
  assert.ok(obj.some((a) => a[0]?.steps?.length === 3 && a[0].hidden === true));
  assert.deepEqual(f.labCalls("react"), [["explosion"]]);
  assert.equal(f.storeValue(STORE_KEYS.memoryRecord), 2);
  assert.ok(f.says().includes("memory_record B deux"));
  assert.equal(f.cats().includes("memory_fail"), false);
  assert.equal(f.labCalls("celebrate").length, 1);
  assert.ok(f.says().includes("memory_fail B deux") === false);
  // after Entrée a new game restarts at two potions
  const last = f.labCalls("setObjective").filter((a) => a[0]).at(-1)[0];
  assert.equal(last.steps.length, 2);
  assert.equal(last.done, 0);
});

test("Mémoire: failing under the record keeps it and says memory_fail with the record in words", T, async () => {
  const f = await play({ store: { [STORE_KEYS.memoryRecord]: 5 }, script: [MODE("3"), P("bleu"), NEXT] });
  assert.ok(f.says().includes("memory_fail B cinq"));
  assert.deepEqual(f.log.filter((e) => e.name === "store.set"), []);
  assert.deepEqual(f.labCalls("react"), [["explosion"]]);
  assert.deepEqual(f.labCalls("celebrate"), []);
  assert.equal(f.storeValue(STORE_KEYS.memoryRecord), 5);
});

test("Mémoire: a record already stored is read at start, a lower score does not overwrite", T, async () => {
  const f = await play({
    store: { [STORE_KEYS.memoryRecord]: 2 },
    script: [MODE("3"), P("rouge"), P("vert"), P("rouge"), P("vert"), P("bleu"), NEXT],
  });
  // completed 2, record 2: not beaten
  assert.ok(f.says().includes("memory_fail B deux"));
  assert.equal(f.log.filter((e) => e.name === "store.set").length, 0);
});

test("Libre: new, known and unknown combos; grimoire persisted", T, async () => {
  const f = await play({
    script: [
      MODE("4"),
      P("bleu"), P("jaune"), SHAKE, NEXT,          // new: mousse_fiole
      P("jaune"), P("bleu"), SHAKE, NEXT,          // same combo, other order: known
      P("orange"), P("vert"), SHAKE, NEXT,         // unknown: pschitt fallback
      P("rouge"), P("jaune"), P("bleu"), SHAKE, NEXT, // three potions: arc_en_ciel, new
    ],
  });
  assert.deepEqual(f.labCalls("react"), [["mousse"], ["mousse"], ["pschitt"], ["arcenciel"]]);
  const cats = f.cats();
  assert.equal(cats.filter((c) => c === "libre_new").length, 2);
  assert.equal(cats.filter((c) => c === "libre_known").length, 1);
  assert.deepEqual(f.labCalls("celebrate").length, 2);
  assert.deepEqual(f.storeValue(STORE_KEYS.grimoire), ["mousse_fiole", "arc_en_ciel"]);
  assert.deepEqual(f.labCalls("setGrimoire").filter(([g]) => g).at(-1), [{ discovered: ["mousse_fiole", "arc_en_ciel"], total: 5 }]);
  assert.deepEqual(f.labCalls("setGrimoire")[0], [{ discovered: [], total: 5 }]);
  // fallback uses its own name's emotion and lines, never enters the grimoire
  const t = f.trace();
  const k = t.indexOf("lab.react:pschitt");
  assert.deepEqual(t.slice(k, k + 3), ["lab.react:pschitt", "emote:oops1", "say:reaction"]);
  assert.ok(f.says().includes("reaction pschitt_raté B"));
  // known combo: no reaction line, the libre_known line instead, with the reaction's emotion
  const kk = f.log.findIndex((e) => e.name === "say" && e.args[0].startsWith("libre_known"));
  assert.equal(f.log[kk - 1].name, "emote");
});

test("Libre: grimoire survives a restart and ignores unknown ids", T, async () => {
  const f = await play({
    store: { [STORE_KEYS.grimoire]: ["mousse_fiole", "n_importe_quoi", "pschitt_raté"] },
    script: [MODE("4"), P("bleu"), P("jaune"), SHAKE, NEXT],
  });
  assert.deepEqual(f.labCalls("setGrimoire")[0], [{ discovered: ["mousse_fiole"], total: 5 }]);
  assert.ok(f.cats().includes("libre_known"));
  assert.equal(f.cats().includes("libre_new"), false);
  assert.equal(f.log.filter((e) => e.name === "store.set").length, 0);
});

test("Libre: shake needs two potions, a fourth potion asks for the shake once", T, async () => {
  const f = await play({
    script: [MODE("4"), SHAKE, P("bleu"), SHAKE, P("bleu"), P("jaune"), P("rouge"), P("vert"), P("orange"), SHAKE, NEXT],
  });
  assert.deepEqual(pours(f), ["bleu", "jaune", "rouge"]);
  assert.equal(f.cats().filter((c) => c === "ask_shake").length, 1);
  assert.deepEqual(f.labCalls("react"), [["arcenciel"]]);
  assert.equal(f.labCalls("shake").length, 1);
  assert.deepEqual(f.labCalls("flashPotion"), [["bleu", "bad"]]);
});

test("turn-taking: 5 assistants rotate across rounds, called aloud once per round", T, async () => {
  const f = await play({
    script: [MODE("4"), P("bleu"), P("jaune"), SHAKE, NEXT, P("bleu"), P("jaune"), SHAKE, NEXT, P("bleu"), P("jaune"), SHAKE, NEXT],
  });
  // (the fourth call is the start of round 4, when the script runs out)
  assert.deepEqual(turnLines(f), ["turn un", "turn trois", "turn cinq", "turn deux"]);
  // setTurn shows the right assistant right before each pour
  let shown = null;
  const seen = [];
  for (const e of f.log) {
    if (e.name === "lab.setTurn") shown = e.args[0];
    if (e.name === "lab.pour") seen.push(shown);
  }
  assert.deepEqual(seen, [1, 2, 3, 4, 5, 1]);
});

test("turn-taking: a round of four potions has one spoken call, not four", T, async () => {
  const f = await play({
    script: [
      MODE("1"),
      P("bleu"), P("jaune"), SHAKE, NEXT,
      P("bleu"), P("jaune"), P("rouge"), SHAKE, NEXT,
      P("rouge"), P("bleu"), P("jaune"), P("vert"), SHAKE, NEXT,
    ],
  });
  assert.deepEqual(turnLines(f), ["turn un", "turn trois", "turn un", "turn cinq"]);
  assert.equal(f.labCalls("setTurn").filter((a) => a[0] === 5).length >= 1, true);
});

test("turn-taking with one child: nobody is called aloud", T, async () => {
  const content = makeContent();
  content.settings.players = 1;
  const f = await play({ script: [MODE("4"), P("bleu"), P("jaune"), SHAKE, NEXT] }, content);
  assert.deepEqual(turnLines(f), []);
  assert.ok(f.labCalls("setTurn").some((a) => a[0] === 1));
});

test("idle: one reminder per idleMs, never faster", T, async () => {
  const f = await play({ script: [MODE("1"), WAIT(45000), P("bleu"), P("jaune"), SHAKE, NEXT] });
  const idles = f.log.filter((e) => e.name === "say" && e.args[0].startsWith("idle"));
  assert.equal(idles.length, 2);
  assert.ok(idles[1].t - idles[0].t >= 20000);
  const emoteBefore = f.log[f.log.indexOf(idles[0]) - 1];
  assert.deepEqual([emoteBefore.name, emoteBefore.args[0]], ["emote", "waiting"]);
  const waits = f.log.filter((e) => e.name === "nextInput" && e.args[0] > 0);
  assert.ok(waits.every((e) => e.args[0] === 20000));
});

test("idle while waiting for Entrée uses the next_team line", T, async () => {
  const f = await play({ script: [MODE("4"), P("bleu"), P("jaune"), SHAKE, WAIT(25000), NEXT] });
  assert.equal(f.cats().filter((c) => c === "next_team").length, 1);
  assert.equal(f.cats().filter((c) => c === "idle").length, 0);
});

test("inputs during speech and animation are dropped, not queued", T, async () => {
  const f = await play({
    noise: [
      { on: "say", match: /^intro r01/, inputs: [P("vert"), P("bleu"), P("bleu")] },
      { on: "lab.react", inputs: [NEXT, NEXT] },
    ],
    script: [MODE("1"), P("bleu"), P("jaune"), SHAKE, WAIT(25000), NEXT],
  });
  assert.deepEqual(pours(f), ["bleu", "jaune"]);
  assert.equal(f.cats().includes("wrong_pour"), false);
  // the Entrée pressed during the reaction did not count: the wait went idle
  assert.equal(f.cats().filter((c) => c === "next_team").length, 1);
  // the engine drained with timeoutMs 0 before each real wait
  assert.ok(f.log.some((e) => e.name === "nextInput" && e.args[0] === 0));
});

test("wrong keys in the wrong place are ignored without any speech", T, async () => {
  const f = await play({ script: [MODE("1"), NEXT, SHAKE, MODE("2"), P("bleu"), P("jaune"), NEXT, SHAKE, NEXT] });
  assert.equal(f.cats().includes("wrong_pour"), false);
  assert.deepEqual(pours(f), ["bleu", "jaune"]);
  assert.equal(f.labCalls("shake").length, 1);
});

for (const [key, name] of [["1", "Recette"], ["2", "Piège"], ["3", "Mémoire"], ["4", "Libre"]]) {
  test(`menu in the middle of ${name} goes back to the menu`, T, async () => {
    const mid = { 1: [P("bleu")], 2: [P("bleu")], 3: [P("rouge")], 4: [P("bleu")] }[key];
    const f = await play({ script: [MODE(key), ...mid, MENU, MODE("4"), P("bleu"), P("jaune"), SHAKE, NEXT] });
    const menus = f.labCalls("showMenu").filter((a) => Array.isArray(a[0]));
    assert.equal(menus.length, 2);
    const second = f.log.indexOf(f.log.filter((e) => e.name === "lab.showMenu" && Array.isArray(e.args[0]))[1]);
    assert.ok(f.log.slice(0, second).some((e) => e.name === "lab.reset"), "scene reset before the menu comes back");
    assert.deepEqual(f.labCalls("setMode").filter((a) => a[0] === null).length >= 2, true);
    assert.deepEqual(f.labCalls("react").at(-1), ["mousse"]); // Libre works after the detour
    assert.ok(f.labCalls("setObjective").some((a) => a[0] === null));
  });
}

test("menu pressed during a speech is not lost", T, async () => {
  const f = await play({
    noise: [{ on: "say", match: /^intro r01/, inputs: [MENU] }],
    script: [MODE("1"), P("bleu"), MODE("4"), P("bleu"), P("jaune"), SHAKE],
  });
  assert.equal(f.labCalls("showMenu").filter((a) => Array.isArray(a[0])).length, 2);
  assert.deepEqual(pours(f), ["bleu", "jaune"]);
});

test("abort while waiting for an input ends cleanly", T, async () => {
  const f = await play({ script: [MODE("1"), P("bleu"), ABORT] });
  assert.equal(f.controller.signal.aborted, true);
  assert.deepEqual(unhandled, []);
});

test("abort during a speech and during an animation ends cleanly", T, async () => {
  const a = await play({ noise: [{ on: "say", match: /^intro r01/, abort: true }], script: [MODE("1")] });
  assert.equal(a.log.at(-1).name, "say"); // nothing at all after the speech during which we aborted
  const b = await play({ noise: [{ on: "lab.react", abort: true }], script: [MODE("4"), P("bleu"), P("jaune"), SHAKE] });
  assert.equal(b.cats().includes("reaction"), false); // nothing is said once aborted
  assert.equal(b.log.at(-1).name, "lab.react");
  assert.deepEqual(unhandled, []);
});

test("abort before the start returns at once; after abort the engine touches nothing", T, async () => {
  const fake = createFakeIo({ script: [MODE("4")] });
  fake.controller.abort();
  await runGame(fake.io, makeContent());
  assert.equal(fake.log.filter((e) => e.name === "say").length, 0);
  assert.equal(fake.log.filter((e) => e.name.startsWith("lab.")).length, 0);
});

test("runGame throws a clear error on invalid content, before any call", T, async () => {
  const content = makeContent();
  content.reactions[0].combo = ["bleu", "licorne"];
  content.recipes[0].reaction = "nope";
  const fake = createFakeIo({});
  await assert.rejects(runGame(fake.io, content), (e) => {
    assert.match(e.message, /2 problems/);
    assert.match(e.message, /unknown potion "licorne"/);
    assert.match(e.message, /unknown reaction "nope"/);
    return true;
  });
  assert.equal(fake.log.length, 0);
});

test("content files can be handed over as they are on disk (wrapped)", T, async () => {
  const c = makeContent();
  const wrapped = { ...c, reactions: { reactions: c.reactions }, recipes: { recipes: c.recipes }, potions: c.potions, lines: c.lines };
  const f = await play({ script: [MODE("4"), P("bleu"), P("jaune"), SHAKE, NEXT] }, wrapped);
  assert.deepEqual(f.labCalls("react"), [["mousse"]]);
});

test("numbers are spoken as French words", () => {
  const w = [0, 1, 5, 11, 16, 17, 20, 21, 22, 30, 31, 45, 70, 71, 77, 80, 81, 90, 99].map(numberWords);
  assert.deepEqual(w, ["zéro", "un", "cinq", "onze", "seize", "dix-sept", "vingt", "vingt et un", "vingt-deux", "trente",
    "trente et un", "quarante-cinq", "soixante-dix", "soixante et onze", "soixante-dix-sept", "quatre-vingts",
    "quatre-vingt-un", "quatre-vingt-dix", "quatre-vingt-dix-neuf"]);
});

test("a failing voice or gesture never blocks the game", T, async () => {
  const fake = createFakeIo({ script: [MODE("4"), P("bleu"), P("jaune"), SHAKE, NEXT] });
  fake.io.say = async () => { throw new Error("tts down"); };
  fake.io.emote = async () => { throw new Error("robot down"); };
  await Promise.race([runGame(fake.io, makeContent()), new Promise((_, r) => setTimeout(() => r(new Error("stuck")), 2000))]);
  assert.deepEqual(fake.log.filter((e) => e.name === "lab.react").map((e) => e.args[0]), ["mousse"]);
  assert.deepEqual(unhandled, []);
});

test("chaos: 2000 random key presses, bursts and silences never crash or hang the engine", T, async () => {
  let seed = 42;
  const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
  const keys = [...["bleu", "jaune", "vert", "rouge", "orange", "mauve", "inconnue"].map(P), SHAKE, NEXT, MENU, MODE("1"), MODE("2"), MODE("3"), MODE("4"), MODE("x"), WAIT(30000)];
  const script = Array.from({ length: 2000 }, () => keys[Math.floor(rnd() * keys.length)]);
  const noise = [{ on: "say", inputs: Array.from({ length: 50 }, () => keys[Math.floor(rnd() * 7)]) }];
  const f = await play({ script, noise, random: rnd });
  assert.ok(f.labCalls("react").length > 0);
  assert.deepEqual(unhandled, []);
});

const prompts = (f) => f.labCalls("setPrompt").map((a) => a[0]);

test("prompts: shake while waiting for Espace, next while waiting for Entrée, cleared on receipt", T, async () => {
  const f = await play({ script: [MODE("1"), P("bleu"), P("jaune"), SHAKE, NEXT] });
  assert.deepEqual(prompts(f).slice(0, 4), ["shake", null, "next", null]);
  const t = f.trace();
  assert.ok(t.indexOf("lab.setPrompt") < t.indexOf("lab.shake"));
  // idle reminder keeps the prompt up, it is cleared once only
  const g = await play({ script: [MODE("1"), P("bleu"), P("jaune"), WAIT(25000), SHAKE, NEXT] });
  assert.deepEqual(prompts(g).slice(0, 4), ["shake", null, "next", null]);
});

test("prompts: cleared when the wait is abandoned by menu or abort", T, async () => {
  const m = await play({ script: [MODE("1"), P("bleu"), P("jaune"), MENU, ABORT] });
  assert.deepEqual(prompts(m), ["shake", null]);
  const a = await play({ script: [MODE("1"), P("bleu"), P("jaune"), ABORT] });
  assert.deepEqual(prompts(a), ["shake", null]);
  const n = await play({ script: [MODE("1"), P("bleu"), P("jaune"), SHAKE, MENU, ABORT] });
  assert.deepEqual(prompts(n), ["shake", null, "next", null]);
});

test("prompts in Libre: shake only once two potions are in; Mémoire failure asks for Entrée", T, async () => {
  const f = await play({ script: [MODE("4"), P("bleu"), P("jaune"), SHAKE, NEXT] });
  assert.deepEqual(prompts(f).slice(0, 4), ["shake", null, "next", null]);
  const g = await play({ script: [MODE("3"), P("bleu"), NEXT] });
  assert.deepEqual(prompts(g).slice(0, 2), ["next", null]);
});

test("record display: shown on entering Mémoire, updated when beaten, cleared on leaving", T, async () => {
  const none = await play({ script: [MODE("3"), MENU, ABORT] });
  assert.deepEqual(none.labCalls("setRecord"), [[null], [null]]);
  const stored = await play({ store: { [STORE_KEYS.memoryRecord]: 4 }, script: [MODE("3"), MENU, ABORT] });
  assert.deepEqual(stored.labCalls("setRecord"), [[4], [null]]);
  const beaten = await play({ script: [MODE("3"), P("rouge"), P("vert"), P("rouge"), P("vert"), P("bleu"), NEXT, MENU, ABORT] });
  assert.deepEqual(beaten.labCalls("setRecord"), [[null], [2], [null]]);
  const other = await play({ script: [MODE("4"), ABORT] });
  assert.deepEqual(other.labCalls("setRecord"), []);
});
