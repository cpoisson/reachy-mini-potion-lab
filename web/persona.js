// The Docteur's persona in one language: shared by the Node server (server/lang.js) and the page
// when it runs inside the Reachy Mini app (web/robot-rpc.js). Pure functions: no file, no network.
// The first names given here are never written anywhere: the app keeps the persona in memory.

/**
 * The persona's instructions. With first names, the pack's rule about numbered assistants (the line
 * starting with `numberedRule`) is replaced by `namesRule`, filled with the names.
 * `instructions`: content/<lang>/instructions.txt; `texts`: content/<lang>/docteur.json.
 */
export function personaInstructions({ instructions, texts }, players = [], { solo = false } = {}) {
  // One child without a name: the pack's `soloRule` replaces the numbered-assistants line.
  if (!players.length && !(solo && texts.soloRule)) return instructions;
  const rule = players.length
    ? String(texts.namesRule).replace("{prenoms}", () => players.join(", "))
    : String(texts.soloRule);
  const start = `\n${texts.numberedRule}`;
  const at = `\n${instructions}`.indexOf(start);
  if (at === -1) return `${instructions.trimEnd()}\n${rule}\n`;
  const end = instructions.indexOf("\n", at);
  return instructions.slice(0, at) + rule + (end === -1 ? "" : instructions.slice(end));
}

/**
 * The names of the players panel to tell him: all of them, or none when one player has no name (an
 * empty name is « Assistant n », and the persona's rule is « by first name, never by number »).
 */
export function playerNames(players) {
  const names = (Array.isArray(players) ? players : []).map((name) => String(name ?? "").trim());
  return names.length && names.every(Boolean) ? names : [];
}

/**
 * The instructions for voice play: the pack's `voicePlay` paragraph (docteur.json) appended at the
 * end. It lifts one base rule only (no questions); its `{regles}` takes the pack's `voicePlayRules`,
 * which says so and that every other rule, the safety ones first, still applies. Unchanged when the
 * pack has no paragraph.
 */
export function withVoicePlay(instructions, texts) {
  const paragraph = String(texts?.voicePlay ?? '')
    .replace('{regles}', () => String(texts?.voicePlayRules ?? '').trim())
    .trim();
  if (!paragraph) return instructions;
  return `${String(instructions).trimEnd()}\n\n${paragraph}\n`;
}
