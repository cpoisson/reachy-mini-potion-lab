import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { personaInstructions, playerNames } from "../web/persona.js";

const read = (name) => readFileSync(new URL(`../content/fr/${name}`, import.meta.url), "utf8");
const fr = { instructions: read("instructions.txt"), texts: JSON.parse(read("docteur.json")) };

test("first names replace the rule about numbered assistants, as before the packs", () => {
  assert.equal(personaInstructions(fr, []), fr.instructions);
  const names = ["Alpha", "Bravo $&"];
  // The French rule before the language packs (server/index.js).
  const rule = `- Tes assistants d'aujourd'hui s'appellent : ${names.join(", ")}. Appelle-les par leur prénom, jamais par un numéro.`;
  const before = fr.instructions.replace(/^- Les enfants sont tes assistants.*$/m, () => rule);
  assert.equal(personaInstructions(fr, names), before);
  assert.notEqual(before, fr.instructions);
  // No such line: the rule is added at the end.
  assert.match(personaInstructions({ ...fr, instructions: "Rien.\n" }, names), /^Rien\.\n- Tes assistants .*\n$/);
});

test("the players panel gives names only when every player has one", () => {
  assert.deepEqual(playerNames([" Alpha ", "Bravo"]), ["Alpha", "Bravo"]);
  assert.deepEqual(playerNames(["Alpha", ""]), [], "« Assistant 2 » is not a name: numbered assistants for all");
  assert.deepEqual(playerNames([]), []);
  assert.deepEqual(playerNames(null), []);
});
