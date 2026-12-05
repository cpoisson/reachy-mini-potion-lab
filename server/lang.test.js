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

test("the server builds the persona with the page's function (web/persona.js)", () => {
  const fr = loadLanguage(contentDir, "fr");
  assert.equal(personaInstructions(fr, []), fr.instructions);
  assert.match(personaInstructions(fr, ["Alpha"]), /Alpha/);
});
