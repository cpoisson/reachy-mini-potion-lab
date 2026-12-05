import { test } from "node:test";
import assert from "node:assert/strict";
import { validateContent, EFFECTS } from "../../web/engine/validate.js";
import { makeContent, EMOTIONS } from "./fixtures.js";

const has = (problems, re) => assert.ok(problems.some((p) => re.test(p)), `expected a problem matching ${re}, got:\n${problems.join("\n")}`);

test("fixtures are valid, with or without an emotions list", () => {
  assert.deepEqual(validateContent(makeContent()), []);
  assert.deepEqual(validateContent(makeContent(), EMOTIONS), []);
  assert.deepEqual(validateContent(makeContent(), { moves: EMOTIONS }), []);
});

test("the thirteen effects", () => assert.equal(EFFECTS.length, 13));

test("unknown potion ids", () => {
  const c = makeContent();
  c.reactions[0].combo = ["bleu", "licorne"];
  c.recipes[0].steps = ["bleu", "caca"];
  c.recipes[3].forbidden = ["zut"];
  const p = validateContent(c);
  has(p, /reactions\[0\] "mousse_fiole".*unknown potion "licorne"/);
  has(p, /recipes\[0\] "r01".*unknown potion "caca" in steps/);
  has(p, /recipes\[3\] "t01".*unknown potion "zut" in forbidden/);
});

test("unknown effect", () => {
  const c = makeContent();
  c.reactions[1].effect = "tornade";
  has(validateContent(c), /reactions\[1\] "arc_en_ciel": unknown effect "tornade"/);
});

test("unknown emotions, only when a list is supplied", () => {
  const c = makeContent();
  c.reactions[1].emotion = "danse_du_ventre";
  c.lines.idle.emotion = "bailler";
  assert.deepEqual(validateContent(c), []);
  const p = validateContent(c, EMOTIONS);
  has(p, /"arc_en_ciel": unknown emotion "danse_du_ventre"/);
  has(p, /lines\.idle: unknown emotion "bailler"/);
});

test("duplicate combos, even in another order", () => {
  const c = makeContent();
  c.reactions[2].combo = ["jaune", "bleu"];
  has(validateContent(c), /duplicate combo bleu\+jaune/);
});

test("combo shape: size, repeated potion", () => {
  const c = makeContent();
  c.reactions[0].combo = ["bleu"];
  c.reactions[1].combo = ["bleu", "bleu"];
  const p = validateContent(c);
  has(p, /combo must list 2 or 3 potions/);
  has(p, /repeated potion/);
});

test("fallback: exactly one pschitt reaction with a null combo", () => {
  let c = makeContent();
  c.reactions.pop();
  has(validateContent(c), /no fallback reaction/);
  c = makeContent();
  c.reactions[0].combo = null;
  has(validateContent(c), /"mousse_fiole": combo is null but only the pschitt fallback/);
  c = makeContent();
  c.reactions.push({ ...c.reactions.at(-1), id: "autre_pschitt" });
  has(validateContent(c), /several fallback reactions/);
});

test("recipes never point at the fallback or at unknown reactions", () => {
  const c = makeContent();
  c.recipes[0].reaction = "pschitt_raté";
  c.recipes[1].reaction = "fantome";
  const p = validateContent(c);
  has(p, /points at the fallback reaction/);
  has(p, /unknown reaction "fantome"/);
});

test("modes need recipes: none with a forbidden potion, none without", () => {
  const c = makeContent();
  c.recipes = c.recipes.filter((r) => r.forbidden.length === 0);
  has(validateContent(c), /Piège would be empty/);
  const d = makeContent();
  d.recipes = d.recipes.filter((r) => r.forbidden.length > 0);
  has(validateContent(d), /Recette would be empty/);
});

test("missing line categories, including color_<potion> and turn", () => {
  const c = makeContent();
  delete c.lines.idle;
  delete c.lines.color_mauve;
  delete c.lines.turn;
  c.lines.good_pour.variants = [];
  const p = validateContent(c);
  has(p, /missing category "idle"/);
  has(p, /missing category "color_mauve"/);
  has(p, /missing category "turn"/);
  has(p, /lines\.good_pour: no variants/);
});

test("placeholders: unknown ones and a turn line without {numero}", () => {
  const c = makeContent();
  c.lines.welcome.variants = ["Salut {prenom}"];
  c.lines.turn.variants = ["À toi !"];
  const p = validateContent(c);
  has(p, /unknown placeholder \{prenom\}/);
  has(p, /lines\.turn: every variant must contain \{numero\}/);
});

test("duplicate ids and bad level", () => {
  const c = makeContent();
  c.recipes[1].id = "r01";
  c.recipes[2].level = 4;
  c.reactions[1].id = "mousse_fiole";
  const p = validateContent(c);
  has(p, /duplicate recipe id/);
  has(p, /level must be 1, 2 or 3/);
  has(p, /duplicate reaction id/);
});

test("missing sections do not crash", () => {
  const p = validateContent({});
  has(p, /potions: missing/);
  assert.ok(p.length >= 4);
  assert.ok(Array.isArray(validateContent(null)));
});

test("a recipe pointing at the pschitt fallback is rejected", () => {
  const c = makeContent();
  c.recipes[4].reaction = "pschitt_raté";
  has(validateContent(c), /recipes\[4\] "t02": points at the fallback reaction "pschitt_raté"/);
});
