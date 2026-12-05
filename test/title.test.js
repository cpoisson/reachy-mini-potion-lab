import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { nextTitleEvent, pickExperiment, playExperiment, FAILURES } from "../web/title.js";
import { composeEvent } from "../server/docteur.js";

const load = (name) => JSON.parse(readFileSync(new URL(`../content/${name}`, import.meta.url), "utf8"));
const reactions = load("reactions.json").reactions;
const potionIds = load("potions.json").potions.map((p) => p.id);

// Small deterministic generator, so a failure can be replayed.
function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

function run(count, random) {
  const kinds = [];
  for (let i = 0; i < count; i++) kinds.push(nextTitleEvent(kinds.slice(-4), random));
  return kinds;
}

test("the title loop starts with a line and never plays two experiments in a row", () => {
  for (const seed of [1, 2, 3, 42, 1234]) {
    const kinds = run(400, seeded(seed));
    assert.equal(kinds[0], "line");
    for (let i = 1; i < kinds.length; i++) {
      assert.ok(!(kinds[i] === "experiment" && kinds[i - 1] === "experiment"), `two experiments in a row at ${i}`);
    }
  }
});

test("an experiment comes every third or fourth event", () => {
  const kinds = run(400, seeded(7));
  const at = kinds.flatMap((k, i) => (k === "experiment" ? [i] : []));
  assert.ok(at[0] === 2 || at[0] === 3, `first experiment at ${at[0]}`);
  for (let i = 1; i < at.length; i++) {
    const gap = at[i] - at[i - 1];
    assert.ok(gap === 3 || gap === 4, `gap of ${gap} events between two experiments`);
  }
  // Between experiments, lines and gestures alternate, and a gesture follows an experiment.
  kinds.forEach((k, i) => {
    if (i && k === "line") assert.equal(kinds[i - 1], "gesture");
    if (kinds[i - 1] === "experiment") assert.equal(k, "gesture");
  });
});

test("failures are much more frequent than successes", () => {
  const random = seeded(99);
  let failures = 0;
  let successes = 0;
  const effects = new Set();
  for (let i = 0; i < 2000; i++) {
    const exp = pickExperiment(reactions, potionIds, random);
    if (exp.success) successes++;
    else failures++;
    effects.add(exp.reaction.effect);
    assert.equal(exp.success, !(exp.reaction.effect in FAILURES));
  }
  assert.ok(successes > 0, "a success now and then");
  assert.ok(failures > 4 * successes, `${failures} failures for ${successes} successes`);
  for (const effect of Object.keys(FAILURES)) assert.ok(effects.has(effect), `${effect} never played`);
});

test("an experiment pours two or three distinct bottles, the reaction's combo when it has one", () => {
  const random = seeded(5);
  const known = new Set(reactions.filter((r) => r.combo).map((r) => r.combo.join("+")));
  for (let i = 0; i < 500; i++) {
    const { reaction, pour } = pickExperiment(reactions, potionIds, random);
    assert.ok(pour.length === 2 || pour.length === 3);
    assert.equal(new Set(pour).size, pour.length);
    for (const id of pour) assert.ok(potionIds.includes(id));
    const key = [...pour].sort().join("+");
    if (reaction.combo) assert.equal(key, reaction.combo.join("+"));
    else assert.ok(!known.has(key), `the pschitt poured a known combo ${key}`);
  }
});

test("an experiment stops starting things once the title screen is gone", async () => {
  const calls = [];
  let alive = true;
  const lab = {
    pour: (id) => (calls.push(`pour ${id}`), Promise.resolve()),
    shake: () => {
      calls.push("shake");
      alive = false; // Space during the shake
      return Promise.resolve();
    },
    react: (effect) => (calls.push(`react ${effect}`), Promise.resolve()),
  };
  const exp = { reaction: { effect: "pschitt" }, pour: ["bleu"] };
  await playExperiment(lab, exp, { alive: () => alive });
  assert.deepEqual(calls, ["pour bleu", "shake"]);
});

test("the Docteur hears what his own experiment gave, as an idea", () => {
  const text = load("fr/lines.json").title_experiment[0];
  const message = composeEvent({ text, category: "title_experiment", detail: "Résultat à l'écran : « Le gros boum orange »" }, load("fr/docteur.json"));
  assert.match(message, /expérience/);
  assert.match(message, /Le gros boum orange/);
  assert.match(message, /Idée : /);
});
