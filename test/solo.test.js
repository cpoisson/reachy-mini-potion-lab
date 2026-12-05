import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { personaInstructions } from "../web/persona.js";

const pack = (lang) => ({
  instructions: readFileSync(new URL(`../content/${lang}/instructions.txt`, import.meta.url), "utf8"),
  texts: JSON.parse(readFileSync(new URL(`../content/${lang}/docteur.json`, import.meta.url), "utf8")),
});

test("a child playing alone: the numbered-assistants rule becomes the solo rule, in every language", () => {
  for (const lang of ["fr", "en", "es", "de", "pt"]) {
    const p = pack(lang);
    const solo = personaInstructions(p, [], { solo: true });
    assert.ok(solo.includes(p.texts.soloRule), lang);
    assert.equal(solo.includes(`\n${p.texts.numberedRule}`), false, lang);
    assert.equal(personaInstructions(p, [], { solo: false }), p.instructions, lang);
    // a name wins over the solo rule
    assert.equal(personaInstructions(p, ["Lune"], { solo: true }).includes(p.texts.soloRule), false, lang);
  }
});
