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

/**
 * The persona's instructions. With first names, the pack's rule about numbered assistants (the line
 * starting with `numberedRule`) is replaced by `namesRule`, filled with the names.
 */
export function personaInstructions({ instructions, texts }, players = []) {
  if (!players.length) return instructions;
  const rule = String(texts.namesRule).replace("{prenoms}", () => players.join(", "));
  const start = `\n${texts.numberedRule}`;
  const at = `\n${instructions}`.indexOf(start);
  if (at === -1) return `${instructions.trimEnd()}\n${rule}\n`;
  const end = instructions.indexOf("\n", at);
  return instructions.slice(0, at) + rule + (end === -1 ? "" : instructions.slice(end));
}
