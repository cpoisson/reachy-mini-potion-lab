import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { listLanguages, loadLanguage, personaInstructions } from "./lang.js";

const contentDir = fileURLToPath(new URL("../content", import.meta.url));

test("the French pack is found and loaded", () => {
  assert.ok(listLanguages(contentDir).includes("fr"));
  const fr = loadLanguage(contentDir, "fr");
  assert.equal(fr.pack.name, "Français");
  assert.match(fr.instructions, /\[LABO\]/);
  assert.ok(fr.greeting.length > 0);
});

test("first names replace the rule about numbered assistants, as before the packs", () => {
  const fr = loadLanguage(contentDir, "fr");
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
