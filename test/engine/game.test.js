import { test } from "node:test";
import assert from "node:assert/strict";
import { STORE_KEYS, IDLE_REMINDERS_BEFORE_TITLE } from "../../web/engine/game.js";
import { readFileSync } from "node:fs";
import { numberWords } from "../../web/engine/words.js";
import { makeContent, play, createFakeIo, P, SHAKE, NEXT, MENU, MODE, WAIT, ABORT, VOICE } from "./fixtures.js";
import { runGame } from "../../web/engine/game.js";

const unhandled = [];
process.on("unhandledRejection", (e) => unhandled.push(e));

const T = { timeout: 5000 };
const idx = (arr, x, from = 0) => arr.indexOf(x, from);
// variants alternate A/B (never the same twice in a row): compare without the letter
const turnLines = (f) => f.says().filter((s) => s.startsWith("turn ")).map((s) => s.replace(/^turn [AB]/, "turn"));
const pours = (f) => f.labCalls("pour").map((a) => a[0]);
const inviteLines = (f) => f.says().filter((s) => s.startsWith("libre_invite ")).map((s) => s.replace(/^libre_invite [AB]/, "libre_invite"));
const withPlayers = (n) => { const c = makeContent(); c.settings.players = n; return c; };
// the child shown (lab.setTurn) at the moment of each pour
const turnAtPours = (f) => {
  let shown = null;
  const seen = [];
  for (const e of f.log) {
    if (e.name === "lab.setTurn") shown = e.args[0];
    if (e.name === "lab.pour") seen.push(shown);
  }
  return seen;
};
const intros = (f) => f.says().filter((s) => s.startsWith("intro")).map((s) => s.replace("intro ", ""));

test("start after a title screen: no welcome line, straight to the menu", T, async () => {
  const content = makeContent();
  content.settings.skipWelcome = true;
  const f = await play({ script: [MODE("4")] }, content);
  assert.deepEqual(f.cats().slice(0, 2), ["menu", "mode_libre"]);
});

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

test("Recette: one child alone, two rounds, level goes 1 to 2, full round sequence", T, async () => {
  const f = await play({
    script: [
      MODE("1"),
      P("bleu"), P("jaune"), SHAKE, NEXT,
      P("bleu"), P("jaune"), P("rouge"), SHAKE, NEXT,
    ],
  }, withPlayers(1));
  const t = f.trace();
  const from = idx(t, "say:mode_recette");
  assert.ok(from > 0);
  // round 1: objective, intro, (no turn call for one child), 2 pours, ask shake, shake, reaction, celebrate, reset
  const round1 = t.slice(from, idx(t, "lab.reset"));
  assert.deepEqual(
    round1.filter((x) => !/^lab\.(setTurn|setObjective|flashPotion|setPrompt)/.test(x)),
    ["say:mode_recette", "say:intro", "lab.pour:bleu", "lab.pour:jaune", "say:ask_shake", "lab.shake",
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
  // neither the failed pours nor the good ones move the child: one child, one recipe
  assert.deepEqual(turnAtPours(f), [1, 1]);
});

test("Recette: mistakes neither hold the level nor move the child", T, async () => {
  const f = await play({
    script: [MODE("1"), P("vert"), P("vert"), P("vert"), P("bleu"), P("jaune"), SHAKE, NEXT, P("bleu"), P("jaune"), P("rouge"), SHAKE, NEXT],
  }, withPlayers(1));
  assert.deepEqual(intros(f), ["r01", "r02", "r03"]);
  assert.deepEqual(turnAtPours(f), [1, 1, 1, 1, 1]);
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

// Piège: candidates are [last step, forbidden]; random() < 0.5 makes the last step explode, the default 0.5 the forbidden one.
const choices = (f) => f.labCalls("setChoice").map((a) => a[0]);

test("Piège: the Docteur pours the sure potions himself while he reads the recipe, then a doubt between two marked bottles; the bad one explodes", T, async () => {
  const f = await play({ script: [MODE("2"), P("rouge"), NEXT] });
  const t = f.trace();
  const from = idx(t, "say:intro");
  assert.deepEqual(
    t.slice(from, idx(t, "lab.reset")).filter((x) => !/setTurn|setObjective|flashPotion|setPrompt/.test(x)),
    ["say:intro", "lab.pour:bleu", "say:turn", "lab.setChoice", "say:piege_doubt", "lab.setChoice",
      "lab.pour:rouge", "lab.react:explosion", "emote:scared1", "say:forbidden_hit"],
  );
  // both candidates marked while the child chooses, cleared before the pour; their spoken names in the line
  assert.deepEqual(choices(f).slice(0, 2), [["jaune", "rouge"], null]); // the next round starts by itself
  assert.ok(f.says().some((s) => /^piege_doubt [AB] la potion Jaune \/ la potion Rouge$/.test(s)));
  assert.deepEqual(f.labCalls("celebrate"), []);
  assert.equal(f.cats().includes("ask_shake"), false);
  assert.equal(f.cats().includes("piege_relief"), false);
});

test("Piège: the objective shows the sure potions and a « ? », never the forbidden potion", T, async () => {
  const f = await play({ script: [MODE("2"), P("jaune"), NEXT] });
  const obj = f.labCalls("setObjective").filter((a) => a[0]).map((a) => a[0]);
  assert.deepEqual(obj[0], { steps: ["bleu"], done: 0, forbidden: [], hidden: false, doubt: true });
  assert.deepEqual(obj[1], { steps: ["bleu"], done: 1, forbidden: [], hidden: false, doubt: true });
  // once the right one is poured, it takes the place of the « ? »
  assert.deepEqual(obj[2], { steps: ["bleu", "jaune"], done: 2, forbidden: [], hidden: false });
  assert.ok(obj.every((o) => o.forbidden.length === 0));
  assert.ok(obj.every((o) => !o.steps.includes("rouge")));
});

test("Piège: which candidate explodes comes from random(), not from the recipe", T, async () => {
  // random 0.1: the recipe's own last step (jaune) explodes...
  const a = await play({ random: () => 0.1, script: [MODE("2"), P("jaune"), NEXT] });
  assert.deepEqual(a.labCalls("react"), [["explosion"]]);
  assert.ok(a.cats().includes("forbidden_hit"));
  // ...and the forbidden potion (rouge) is the good one: relief, then at once the shake and the reaction
  const b = await play({ random: () => 0.1, script: [MODE("2"), P("rouge"), NEXT] });
  assert.deepEqual(pours(b).slice(0, 2), ["bleu", "rouge"]);
  const t = b.trace();
  const k = idx(t, "lab.pour:rouge");
  assert.deepEqual(
    t.slice(k, idx(t, "lab.reset")).filter((x) => !/setTurn|setPrompt/.test(x)),
    ["lab.pour:rouge", "lab.flashPotion:rouge", "lab.setObjective", "say:piege_relief",
      "lab.shake", "lab.react:mousse", "emote:amazed1", "say:reaction", "lab.celebrate", "lab.setObjective"],
  );
  assert.deepEqual(b.labCalls("setObjective").find((x) => x[0]?.done === 2),
    [{ steps: ["bleu", "rouge"], done: 2, forbidden: [], hidden: false }]);
  assert.equal(b.cats().includes("forbidden_hit"), false);
});

test("Piège: during the doubt other keys are refused with a flash, no speech, no hint", T, async () => {
  const f = await play({
    script: [MODE("2"), P("vert"), SHAKE, P("bleu"), P("jaune"), NEXT],
  });
  assert.deepEqual(pours(f).slice(0, 2), ["bleu", "jaune"]);
  assert.deepEqual(f.labCalls("react"), [["mousse"]]);
  assert.equal(f.cats().includes("wrong_pour"), false);
  assert.equal(f.cats().includes("ask_shake"), false);
  assert.deepEqual(f.labCalls("flashPotion").slice(0, 4), [["bleu", "ok"], ["vert", "bad"], ["bleu", "bad"], ["jaune", "ok"]]);
  assert.deepEqual(choices(f).slice(0, 2), [["jaune", "rouge"], null]); // the next round starts by itself
  assert.equal(f.cats().includes("piege_relief"), true);
});

test("Piège: the marked bottles are cleared when the menu is pressed during the doubt", T, async () => {
  const f = await play({ script: [MODE("2"), MENU, ABORT] });
  assert.deepEqual(choices(f).slice(0, 2), [["jaune", "rouge"], null]); // the next round starts by itself
  assert.deepEqual(pours(f), ["bleu"]);
});

test("Piège: one child per round, the next round is for the next child after either outcome", T, async () => {
  const f = await play({
    script: [MODE("2"), P("rouge"), NEXT, P("jaune"), NEXT, ABORT],
  }, withPlayers(3));
  assert.deepEqual(turnAtPours(f).slice(0, 5), [1, 1, 2, 2, 3]);
  assert.deepEqual(turnLines(f), ["turn un", "turn deux", "turn trois"]);
  assert.deepEqual(f.labCalls("react"), [["explosion"], ["mousse"]]);
});

test("Piège: complete round, then next level (an explosion counts as a played round)", T, async () => {
  const f = await play({ script: [MODE("2"), P("jaune"), NEXT, P("mauve"), NEXT] }, withPlayers(1));
  assert.deepEqual(intros(f), ["t01", "t02", "t03"]);
  assert.deepEqual(f.labCalls("react"), [["mousse"], ["explosion"]]);
  assert.equal(f.labCalls("celebrate").length, 1);
  assert.deepEqual(choices(f).slice(0, 4), [["jaune", "rouge"], null, ["rouge", "mauve"], null]);
});

test("Mémoire: success, then failure beats the record and is stored", T, async () => {
  // with random() = 0.5 the sequence is rouge, vert, then grows with rouge
  const f = await play({
    script: [MODE("3"), P("rouge"), P("vert"), P("rouge"), P("vert"), P("bleu"), NEXT],
  });
  const hints = f.labCalls("flashPotion").filter((a) => a[1] === "hint").map((a) => a[0]);
  assert.deepEqual(hints.slice(0, 5), ["rouge", "vert", "rouge", "vert", "rouge"]);
  assert.deepEqual(f.cats().slice(2, 8), ["mode_memoire", "turn", "memory_watch", "color_rouge", "color_vert", "memory_your_turn"]);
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
  assert.deepEqual(inviteLines(f), ["libre_invite un", "libre_invite deux", "libre_invite trois", "libre_invite quatre"]);
  assert.deepEqual(turnLines(f), []); // in Libre the instruction itself calls the child
  // setTurn shows the right assistant right before each pour
  let shown = null;
  const seen = [];
  for (const e of f.log) {
    if (e.name === "lab.setTurn") shown = e.args[0];
    if (e.name === "lab.pour") seen.push(shown);
  }
  assert.deepEqual(seen, [1, 1, 2, 2, 3, 3]);
});

test("turn-taking: in Libre a round of three potions has one spoken call, not three", T, async () => {
  const f = await play({
    script: [MODE("4"), P("bleu"), P("jaune"), P("rouge"), SHAKE, NEXT],
  });
  // (the second call is the start of round 2, when the script runs out)
  assert.deepEqual(inviteLines(f), ["libre_invite un", "libre_invite deux"]);
  assert.deepEqual(turnAtPours(f), [1, 1, 1]);
  // the places to fill: three in all, two needed, filled as the potions go in
  const places = f.labCalls("setObjective").map((a) => a[0]).filter((o) => o?.slots);
  assert.deepEqual(places.slice(0, 4).map((o) => [o.steps.length, o.slots, o.needed]), [[0, 3, 2], [1, 3, 2], [2, 3, 2], [3, 3, 2]]);
});

test("Recette: within a round the same child pours every potion, the next round is the next child", T, async () => {
  const f = await play({
    script: [MODE("1"), P("bleu"), P("jaune"), SHAKE, NEXT, P("bleu"), P("jaune"), SHAKE, NEXT],
  }, withPlayers(2));
  assert.deepEqual(turnAtPours(f), [1, 1, 2, 2]);
  // the child is on the screen before every pour, and never changes between two pours of a round
  const shown = f.labCalls("setTurn").map((a) => a[0]).filter((x) => x !== null);
  assert.deepEqual(shown.slice(0, 6), [1, 1, 1, 2, 2, 2]);
});

test("Recette: with N children the level stays 1 for N rounds, then 2, then 3, never above", T, async () => {
  const steps = { r01: ["bleu", "jaune"], r02: ["bleu", "jaune", "rouge"], r03: ["rouge", "bleu", "jaune", "vert"] };
  const plan = ["r01", "r01", "r02", "r02", "r03", "r03", "r03", "r03"];
  const script = [MODE("1")];
  for (const id of plan) script.push(...steps[id].map(P), SHAKE, NEXT);
  const f = await play({ script }, withPlayers(2));
  // (the ninth intro is the start of the next round, when the script runs out)
  assert.deepEqual(intros(f), [...plan, "r03"]);
  const g = await play({ script: [MODE("2"), P("bleu"), P("jaune"), SHAKE, NEXT, P("bleu"), P("jaune"), SHAKE, NEXT] }, withPlayers(3));
  assert.deepEqual(intros(g), ["t01", "t01", "t01"]);
});

test("Mémoire: one child plays a whole game, the next game is for the next child", T, async () => {
  // game 1: rouge, vert, then rouge, vert, rouge (failed with bleu); game 2 starts with rouge
  const m = await play({ script: [MODE("3"), P("rouge"), P("vert"), P("rouge"), P("vert"), P("bleu"), NEXT, P("rouge")] });
  assert.deepEqual(turnAtPours(m), [1, 1, 1, 1, 2]); // the failed fifth pour is not poured
  assert.deepEqual(turnLines(m), ["turn un", "turn deux"]); // called once per game, not per sequence
});

test("Libre: one child pours and shakes, the next mix is for the next child", T, async () => {
  const l = await play({ script: [MODE("4"), P("bleu"), P("jaune"), SHAKE, NEXT, P("bleu")] });
  assert.deepEqual(turnAtPours(l), [1, 1, 2]);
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

test("the end of a round asks for no key: a short pause, then the next child", T, async () => {
  const f = await play({ script: [MODE("4"), P("bleu"), P("jaune"), SHAKE, P("rouge")] });
  assert.equal(f.cats().includes("next_team"), false);
  assert.equal(prompts(f).includes("next"), false);
  assert.ok(f.log.some((e) => e.name === "sleep" && e.args[0] >= 2000));
  assert.deepEqual(inviteLines(f), ["libre_invite un", "libre_invite deux"]);
  assert.deepEqual(pours(f), ["bleu", "jaune", "rouge"]);
});

test("inputs during speech and animation are dropped, not queued", T, async () => {
  const f = await play({
    noise: [
      { on: "say", match: /^intro r01/, inputs: [P("vert"), P("bleu"), P("bleu")] },
      { on: "lab.react", inputs: [NEXT, P("rouge")] },
    ],
    script: [MODE("1"), P("bleu"), P("jaune"), SHAKE],
  });
  assert.deepEqual(pours(f), ["bleu", "jaune"]);
  assert.equal(f.cats().includes("wrong_pour"), false);
  // the engine drained with timeoutMs 0 before each real wait
  assert.ok(f.log.some((e) => e.name === "nextInput" && e.args[0] === 0));
});

test("rounds chain by themselves in every mode", T, async () => {
  const runs = {
    recette: [MODE("1"), P("bleu"), P("jaune"), SHAKE, P("bleu")],
    piege: [MODE("2"), P("bleu"), P("rouge"), P("bleu")],
    memoire: [MODE("3"), P("bleu"), P("rouge")],
    libre: [MODE("4"), P("bleu"), P("jaune"), SHAKE, P("bleu")],
  };
  for (const [mode, script] of Object.entries(runs)) {
    const f = await play({ script });
    assert.equal(f.labCalls("reset").length >= 1, true, mode);
    assert.equal(prompts(f).includes("next"), false, mode);
    assert.equal(f.cats().includes("next_team"), false, mode);
  }
});

test("a space bar pressed during the reaction animation is dropped, it shakes nothing later", T, async () => {
  const f = await play({
    noise: [{ on: "lab.react", inputs: [SHAKE, SHAKE] }],
    script: [MODE("1"), P("bleu"), P("jaune"), SHAKE, P("bleu")],
  });
  assert.equal(f.labCalls("shake").length, 1);
  assert.equal(f.labCalls("reset").length >= 1, true);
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
  const fr = JSON.parse(readFileSync(new URL("../../content/fr/pack.json", import.meta.url), "utf8")).numbers;
  const w = [0, 1, 5, 11, 16, 17, 20, 21, 22, 30, 31, 45, 70, 71, 77, 80, 81, 90, 99].map((n) => numberWords(n, fr));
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

test("prompts: shake while waiting for Espace, cleared on receipt", T, async () => {
  const f = await play({ script: [MODE("1"), P("bleu"), P("jaune"), SHAKE] });
  assert.deepEqual(prompts(f), ["shake", null]);
  const t = f.trace();
  assert.ok(t.indexOf("lab.setPrompt") < t.indexOf("lab.shake"));
  // idle reminder keeps the prompt up, it is cleared once only
  const g = await play({ script: [MODE("1"), P("bleu"), P("jaune"), WAIT(25000), SHAKE] });
  assert.deepEqual(prompts(g), ["shake", null]);
});

test("prompts: cleared when the wait is abandoned by menu or abort", T, async () => {
  const m = await play({ script: [MODE("1"), P("bleu"), P("jaune"), MENU, ABORT] });
  assert.deepEqual(prompts(m), ["shake", null]);
  const a = await play({ script: [MODE("1"), P("bleu"), P("jaune"), ABORT] });
  assert.deepEqual(prompts(a), ["shake", null]);
});

test("Échap during the pause at the end of a round leaves for the menu", T, async () => {
  const f = await play({
    script: [MODE("1"), P("bleu"), P("jaune"), SHAKE, MODE("4")],
    noise: [{ on: "lab.celebrate", inputs: [MENU] }],
  });
  const cats = f.cats();
  assert.equal(cats[cats.lastIndexOf("menu") + 1], "mode_libre");
  assert.equal(cats.filter((c) => c === "intro").length, 1); // no second recipe was started
});

test("prompts in Libre: shake only once two potions are in; no prompt after a Mémoire failure", T, async () => {
  const f = await play({ script: [MODE("4"), P("bleu"), P("jaune"), SHAKE] });
  assert.deepEqual(prompts(f), ["shake", null]);
  const g = await play({ script: [MODE("3"), P("bleu"), P("rouge")] });
  assert.deepEqual(prompts(g), []);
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

// ---- Invention: the children speak (only when the io can listen) -------------
test("Invention is offered on key 5 only when the io can listen", T, async () => {
  const without = await play({ script: [MODE("5"), MODE("4")] });
  assert.deepEqual(without.labCalls("showMenu")[0][0].map((m) => m.key), ["1", "2", "3", "4"]);
  assert.deepEqual(without.cats().slice(0, 3), ["welcome", "menu", "mode_libre"]); // key 5 was ignored
  const withIt = await play({ script: [MODE("5")], listens: [] });
  assert.deepEqual(withIt.labCalls("showMenu")[0][0].map((m) => m.id), ["recette", "piege", "memoire", "libre", "invention"]);
  assert.deepEqual(withIt.cats().slice(0, 3), ["welcome", "menu", "mode_invention"]);
});

test("Invention: no key to speak; two ingredients, then shake and the Docteur's own result", T, async () => {
  const f = await play({ script: [MODE("5"), SHAKE], listens: [true, true] });
  const t = f.trace();
  const from = idx(t, "say:mode_invention");
  assert.deepEqual(
    t.slice(from, idx(t, "lab.reset", from)).filter((x) => !/setTurn|setObjective|flashPotion/.test(x)),
    [
      "say:mode_invention", "say:invent_ask",
      "lab.setListening", "listen", "lab.setListening", "lab.pour:rouge",
      "lab.setListening", "listen", "lab.setListening", "lab.pour:vert",
      "lab.setPrompt:shake", "lab.setPrompt", "lab.shake",
      "lab.react:feu_artifice", "emote:amazed1", "say:invent_result", "lab.celebrate",
    ],
  );
  assert.equal(prompts(f).includes("talk"), false);
  assert.equal(f.cats().includes("invent_nothing"), false);
  assert.equal(f.cats().includes("reaction"), false); // the result is his, not a stock reaction line
});

test("Invention: nothing heard is asked again once per ingredient, then the round goes on anyway", T, async () => {
  const f = await play({ script: [MODE("5"), SHAKE], listens: [false, false, true] });
  assert.equal(f.cats().filter((c) => c === "invent_nothing").length, 1); // not after the last try
  assert.equal(f.log.filter((e) => e.name === "listen").length >= 3, true);
  assert.equal(f.labCalls("pour").length >= 2, true);
  assert.notEqual(f.labCalls("pour")[0][0], f.labCalls("pour")[1][0]);
  assert.equal(f.labCalls("react").length, 1);
});

test("Invention: one child per round, and a failing microphone never blocks the game", T, async () => {
  const f = await play({ script: [MODE("5"), SHAKE, SHAKE], listens: ["throw", true, true, true, true, true, true] });
  const shown = [];
  let current = null;
  for (const e of f.log) {
    if (e.name === "lab.setTurn") current = e.args[0];
    if (e.name === "listen") shown.push(current);
  }
  assert.deepEqual(shown.slice(0, 5), [1, 1, 1, 2, 2]);
  assert.equal(f.cats().includes("turn"), false); // he calls the child inside his question
  const reacts = f.labCalls("react").map((a) => a[0]);
  assert.notEqual(reacts[0], reacts[1]);
  assert.deepEqual(unhandled, []);
});

test("Invention: back to the menu while the microphone is open closes the indicator", T, async () => {
  const f = await play({
    script: [MODE("5"), SHAKE, MODE("4")],
    listens: [true],
    noise: [{ on: "listen", inputs: [MENU] }],
  });
  assert.deepEqual(f.labCalls("setListening").at(-1), [false]);
  const cats = f.cats();
  assert.equal(cats[cats.lastIndexOf("menu") + 1], "mode_libre");
});

// ---- Échap on the menu: back to the title screen (only when the io has one) ---
test("Échap on the menu goes back to the title screen, then the menu is shown again", T, async () => {
  const fake = createFakeIo({ script: [MENU, MODE("4")] });
  let titles = 0;
  fake.io.title = async () => { titles++; };
  await runGame(fake.io, makeContent());
  assert.equal(titles, 1);
  const cats = fake.cats();
  assert.deepEqual(cats.slice(0, 4), ["welcome", "menu", "menu", "mode_libre"]);
  assert.deepEqual(fake.labCalls("showMenu").map((a) => Array.isArray(a[0])).slice(0, 4), [true, false, true, false]);
  // without a title screen, Échap on the menu is ignored as before
  const plain = await play({ script: [MENU, MODE("4")] });
  assert.deepEqual(plain.cats().slice(0, 3), ["welcome", "menu", "mode_libre"]);
});

test("Échap pressed while the menu line is spoken also goes back to the title screen", T, async () => {
  const fake = createFakeIo({ script: [MODE("4")], noise: [{ on: "say", match: /^menu/, inputs: [MENU] }] });
  let titles = 0;
  fake.io.title = async () => { titles++; };
  await runGame(fake.io, makeContent());
  assert.equal(titles, 1);
  assert.ok(fake.cats().includes("mode_libre"));
});

// ---- Nobody plays: back to the title screen (only when the io has one) -------------------------
const STIR = { type: "stir" };
const withTitle = (options) => {
  const fake = createFakeIo(options);
  fake.titles = [];
  fake.io.title = async () => { fake.titles.push(fake.now); fake.log.push({ t: fake.now, name: "title", args: [] }); };
  return fake;
};

test("nobody plays during a round: three reminders, the line, a clean lab, the title, then the menu", T, async () => {
  const fake = withTitle({ script: [MODE("1"), WAIT(80000), MODE("4")] });
  await runGame(fake.io, makeContent());
  assert.equal(IDLE_REMINDERS_BEFORE_TITLE, 3);
  assert.equal(fake.titles.length, 1);
  const cats = fake.cats();
  const at = cats.indexOf("back_to_title");
  assert.deepEqual(cats.slice(at - 3, at + 2), ["idle", "idle", "idle", "back_to_title", "menu"], "said before the title, then the menu again");
  // The lab is emptied between the line and the title screen: no objective, turn or game left on it.
  const from = fake.log.findIndex((e) => e.name === "say" && e.args[0].startsWith("back_to_title"));
  const to = fake.log.findIndex((e) => e.name === "title");
  const between = fake.log.slice(from, to).map((e) => `${e.name}:${JSON.stringify(e.args[0] ?? null)}`);
  for (const step of ["lab.setObjective:null", "lab.setTurn:null", "lab.setMode:null", "lab.reset:null"]) assert.ok(between.includes(step), step);
  const waits = fake.log.filter((e) => e.name === "nextInput" && e.args[0] > 0 && e.t < fake.titles[0]);
  assert.ok(waits.every((e) => e.args[0] === 20000));
});

test("nobody chooses a game: back to the title screen from the menu too", T, async () => {
  const fake = withTitle({ script: [WAIT(61000), MODE("4")] });
  await runGame(fake.io, makeContent());
  assert.equal(fake.titles.length, 1);
  assert.deepEqual(fake.cats().slice(0, 7), ["welcome", "menu", "idle", "idle", "idle", "back_to_title", "menu"]);
});

test("any input resets the count: a key, a refused key, or a stir the io kept", T, async () => {
  // A potion, then one reminder, then a wrong potion (not taken, still an input), then one reminder.
  const keys = withTitle({ script: [MODE("1"), WAIT(25000), P("rouge"), WAIT(25000), P("bleu"), P("jaune"), SHAKE, ABORT] });
  await runGame(keys.io, makeContent());
  assert.equal(keys.titles.length, 0);
  assert.equal(keys.cats().filter((c) => c === "idle").length, 2);
  // Someone played without anything being handed over (a refused voice action, a key during a line):
  // the io buffers a stir, read by the engine's drain.
  const stirred = withTitle({
    script: [MODE("1"), WAIT(25000), WAIT(25000), P("bleu"), ABORT],
    noise: [{ on: "say", match: /^idle/, inputs: [STIR] }],
  });
  await runGame(stirred.io, makeContent());
  assert.equal(stirred.titles.length, 0, "the stir during the first reminder starts the count again");
  // Without a title screen, the reminders go on as before.
  const plain = await play({ script: [MODE("1"), WAIT(90000), ABORT] });
  assert.equal(plain.cats().filter((c) => c === "idle").length, 4);
  assert.equal(plain.cats().includes("back_to_title"), false);
});

test("Invention: answers heard of nobody count as reminders", T, async () => {
  // Two silent answers to the first ingredient, then a third to the second: back to the title.
  const fake = withTitle({ script: [MODE("5"), MODE("4")], listens: [false, false, false] });
  await runGame(fake.io, makeContent());
  assert.equal(fake.titles.length, 1);
  const cats = fake.cats();
  assert.deepEqual(cats.slice(cats.indexOf("invent_ask"), cats.indexOf("back_to_title") + 1), ["invent_ask", "invent_nothing", "back_to_title"]);
  assert.deepEqual(fake.labCalls("setListening").at(-1), [false]);
  // A heard answer is an input.
  const heard = withTitle({ script: [MODE("5"), SHAKE, ABORT], listens: [false, true, true] });
  await runGame(heard.io, makeContent());
  assert.equal(heard.titles.length, 0);
});

// ---- Voice play: what the engine accepts now (io.nextInput's verdict) ---------------------------
const voiceContent = (players = 1) => {
  const c = withPlayers(players);
  c.settings.playMode = "voice";
  return c;
};
const verdicts = (f) => f.voices().map(([input, said]) => `${input.type}:${input.potionId ?? input.key ?? ""}=${said}`);

test("voice play: every real wait carries a verdict, keys are handed over as before", T, async () => {
  const f = createFakeIo({ script: [] });
  const seen = [];
  const next = f.io.nextInput;
  f.io.nextInput = (options) => {
    if (options.timeoutMs > 0) seen.push(typeof options.verdict);
    return next(options);
  };
  await runGame(f.io, makeContent());
  assert.deepEqual(seen, ["function"]);
});

test("voice play: on the menu a game is ok, a game not offered is unknown, anything else not_now", T, async () => {
  const f = await play({ script: [VOICE(P("bleu")), VOICE(SHAKE), VOICE(MODE("5")), VOICE(MODE("4"))] }, voiceContent());
  assert.deepEqual(verdicts(f), ["potion:bleu=not_now", "shake:=not_now", "mode:5=unknown", "mode:4=ok"]);
  assert.ok(f.cats().includes("mode_libre"));
  const withInvention = await play({ script: [VOICE(MODE("5"))], listens: [] }, voiceContent());
  assert.deepEqual(verdicts(withInvention), ["mode:5=ok"]);
  assert.ok(withInvention.cats().includes("mode_invention"));
});

test("voice play: a whole Recette by voice; the shake is not_now until every potion is in", T, async () => {
  const f = await play({
    script: [VOICE(MODE("1")), VOICE(SHAKE), VOICE(P("vert")), VOICE(P("bleu")), VOICE(P("jaune")), VOICE(P("rouge")), VOICE(SHAKE)],
  }, voiceContent());
  assert.deepEqual(verdicts(f), [
    "mode:1=ok", "shake:=not_now", "potion:vert=ok", "potion:bleu=ok", "potion:jaune=ok", "potion:rouge=not_now", "shake:=ok",
  ]);
  assert.deepEqual(pours(f).slice(0, 2), ["bleu", "jaune"]);
  assert.deepEqual(f.labCalls("react")[0], ["mousse"]);
});

test("voice play: every pour of a Recette gets a line, a wrong one each time; keys mode unchanged", T, async () => {
  const script = [MODE("1"), P("vert"), P("vert"), P("bleu"), P("jaune"), P("rouge"), SHAKE, NEXT, P("bleu"), P("jaune"), P("rouge"), SHAKE];
  const voice = await play({ script }, voiceContent());
  const lines = (f) => f.trace().filter((x) => /^(lab\.pour|lab\.flashPotion:vert|say:(good_pour|wrong_pour|ask_shake))/.test(x));
  assert.deepEqual(lines(voice).slice(0, 8), [
    "lab.flashPotion:vert", "say:wrong_pour", "lab.flashPotion:vert", "say:wrong_pour",
    "lab.pour:bleu", "say:good_pour", "lab.pour:jaune", "say:ask_shake",
  ]);
  // the second recipe (three potions): a line after each pour but the last, which ask_shake follows
  const second = lines(voice).slice(lines(voice).lastIndexOf("say:ask_shake") - 5);
  assert.deepEqual(second, ["lab.pour:bleu", "say:good_pour", "lab.pour:jaune", "say:good_pour", "lab.pour:rouge", "say:ask_shake"]);
  // with keys: one wrong_pour for the step, praise left to chance (0.5 > 0.4: none)
  const keys = await play({ script }, withPlayers(1));
  assert.equal(keys.cats().filter((c) => c === "wrong_pour").length, 1);
  assert.equal(keys.cats().filter((c) => c === "good_pour").length, 0);
});

test("voice play: Libre by voice; already_poured, not_now before two potions and once the flask is full", T, async () => {
  const f = await play({
    script: [
      VOICE(MODE("4")), VOICE(SHAKE), VOICE(P("bleu")), VOICE(P("bleu")), VOICE(SHAKE), VOICE(P("jaune")),
      VOICE(P("rouge")), VOICE(P("vert")), VOICE(P("jaune")), VOICE(SHAKE),
    ],
  }, voiceContent());
  assert.deepEqual(verdicts(f), [
    "mode:4=ok", "shake:=not_now", "potion:bleu=ok", "potion:bleu=already_poured", "shake:=not_now", "potion:jaune=ok",
    "potion:rouge=ok", "potion:vert=not_now", "potion:jaune=already_poured", "shake:=ok",
  ]);
  assert.deepEqual(pours(f), ["bleu", "jaune", "rouge"]);
  assert.deepEqual(f.labCalls("react"), [["arcenciel"]]);
  // a refused action leaves no trace in the lab: no flash, no ask_shake
  assert.deepEqual(f.labCalls("flashPotion"), []);
  assert.equal(f.cats().includes("ask_shake"), false);
  // each pour got its line
  const t = f.trace().filter((x) => /^(lab\.pour|say:good_pour)/.test(x));
  assert.deepEqual(t, ["lab.pour:bleu", "say:good_pour", "lab.pour:jaune", "say:good_pour", "lab.pour:rouge", "say:good_pour"]);
});

test("voice play: keys and voice mix in the same round; Libre with keys keeps its old answers", T, async () => {
  const f = await play({ script: [MODE("4"), VOICE(P("bleu")), P("bleu"), P("jaune"), VOICE(SHAKE)] }, voiceContent());
  assert.deepEqual(pours(f), ["bleu", "jaune"]);
  assert.deepEqual(f.labCalls("flashPotion"), [["bleu", "bad"]]); // the key duplicate is flashed, as before
  assert.equal(f.labCalls("shake").length, 1);
});

test("voice play: Piège and Mémoire take voice pours through the same verdicts", T, async () => {
  // Piège: the doubt accepts only its two candidates.
  const piege = await play({
    script: [VOICE(MODE("2")), VOICE(P("bleu")), VOICE(P("vert")), VOICE(P("jaune"))],
  }, voiceContent());
  // the Docteur already poured the sure potion (bleu) himself
  assert.deepEqual(verdicts(piege), ["mode:2=ok", "potion:bleu=not_now", "potion:vert=not_now", "potion:jaune=ok"]);
  assert.deepEqual(piege.labCalls("flashPotion").filter(([, kind]) => kind === "bad"), []); // a refused voice pour flashes nothing
  // Mémoire: any potion is taken while the child replays the sequence.
  const memoire = await play({ script: [VOICE(MODE("3")), VOICE(SHAKE), VOICE(P("rouge"))] }, voiceContent());
  assert.deepEqual(verdicts(memoire), ["mode:3=ok", "shake:=not_now", "potion:rouge=ok"]);
});
