import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mergeContent, PACK_JSON } from "../web/content.js";
import { validateContent } from "../web/engine/validate.js";

const load = (path) => JSON.parse(readFileSync(new URL(`../content/${path}.json`, import.meta.url), "utf8"));
const data = Object.fromEntries(["potions", "reactions", "recipes", "lines", "settings", "emotions"].map((n) => [n, load(n)]));
const pack = Object.fromEntries(PACK_JSON.map((n) => [n, load(`fr/${n}`)]));

test("the data and the French pack make a valid game content", () => {
  const content = mergeContent(data, pack);
  assert.deepEqual(validateContent(content, content.emotions), []);
  assert.deepEqual(content.potions[0], { id: "bleu", color: "#2f7bff", key: "b", label: "Bleu", spoken: "la potion bleue" });
  assert.equal(content.lines.welcome.emotion, "welcoming1");
  assert.equal(content.lines.welcome.variants.length, pack.lines.welcome.length);
  assert.equal(content.numbers[3], "trois");
  assert.equal(content.modes.recette.label, "Recette");
  assert.equal(content.screen.space, "Espace");
});
