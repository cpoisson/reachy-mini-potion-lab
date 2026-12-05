// Language packs: one directory per language under content/ (content/fr, content/en...), holding
// everything a translator translates. See docs/specs/traduction.md.
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

/** The two-letter codes of the language directories found, sorted ("fr", "en"...). */
export function listLanguages(contentDir) {
  return readdirSync(contentDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && /^[a-z]{2}$/.test(entry.name) && existsSync(join(contentDir, entry.name, "pack.json")))
    .map((entry) => entry.name)
    .sort();
}

/** What the server needs from a pack: its pack.json, docteur.json, persona instructions and greeting. */
export function loadLanguage(contentDir, lang) {
  const dir = join(contentDir, lang);
  const read = (name) => readFileSync(join(dir, name), "utf8");
  return {
    lang,
    pack: JSON.parse(read("pack.json")),
    texts: JSON.parse(read("docteur.json")),
    instructions: read("instructions.txt"),
    greeting: read("greeting.txt").trim(),
  };
}

// The persona's instructions (first names or not) are built the same way by the page inside the
// Reachy Mini app: the function lives in web/persona.js.
export { personaInstructions } from "../web/persona.js";
