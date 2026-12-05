// The players: how many, and a name or nickname for each. Kept with the settings of this browser
// (web/settings.js), never in the repository. With the Docteur voice the names are sent to the robot
// and, through it, to its cloud voice service: in the persona (inside the Reachy Mini app) and in the
// lines that call a child.

export const MAX_PLAYERS = 12;
export const MAX_NAME = 20;

/**
 * One name as the Docteur may hear it: letters of any script (with their accents), spaces, apostrophes
 * and hyphens only, spaces collapsed, 20 characters at most. A name is only a name: nothing typed
 * here can read as a sentence or an instruction to him.
 */
export function cleanName(name) {
  return String(name ?? '')
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .replace(/[^\p{L}\p{M} '’-]/gu, '')
    .replace(/ +/g, ' ')
    .trim()
    .slice(0, MAX_NAME)
    .trim();
}

/** A clean list of 1 to 12 names; an empty name means « Assistant n ». Null when the list is unusable. */
export function normalizePlayers(list) {
  if (!Array.isArray(list) || list.length < 1) return null;
  return list.slice(0, MAX_PLAYERS).map(cleanName);
}

/** Same names, for another number of players: cut, or completed with empty names. */
export function resizePlayers(list, count) {
  const n = Math.min(MAX_PLAYERS, Math.max(1, Math.floor(Number(count) || 1)));
  return Array.from({ length: n }, (_, i) => list[i] ?? '');
}
