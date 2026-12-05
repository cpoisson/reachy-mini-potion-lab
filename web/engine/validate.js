// Content validation. Pure functions, no I/O.

export const EFFECTS = [
  "explosion", "mousse", "arcenciel", "neige", "feu_artifice", "slime", "bulles",
  "fumee", "etoiles", "electrique", "danse", "dodo", "pschitt",
];

export const REQUIRED_CATEGORIES = [
  "welcome", "menu", "mode_recette", "mode_piege", "mode_memoire", "mode_libre",
  "mode_invention", "invent_ask", "invent_nothing", "invent_result",
  "good_pour", "wrong_pour", "ask_shake", "forbidden_hit", "piege_doubt", "piege_relief", "memory_watch",
  "memory_your_turn", "memory_fail", "memory_record", "libre_invite", "libre_new",
  "libre_known", "idle", "back_to_title", "next_team", "goodbye", "turn",
];

const PLACEHOLDERS = new Set(["numero", "record", "premiere", "seconde"]);

/** The games of the menu, on keys 1 to 5 (web/engine/game.js, MODES). */
export const MODE_IDS = ["recette", "piege", "memoire", "libre", "invention"];

const pick = (value, key) =>
  Array.isArray(value) ? value : value && Array.isArray(value[key]) ? value[key] : null;

/**
 * The JSON files may be handed over as they are on disk ({ reactions: [...] })
 * or already unwrapped ([...]). Both are accepted.
 */
export function normalizeContent(content) {
  const c = content ?? {};
  const rawLines = c.lines && typeof c.lines.lines === "object" && !Array.isArray(c.lines.lines)
    ? c.lines.lines
    : c.lines;
  const rawEmotions = Array.isArray(c.emotions) ? c.emotions : c.emotions?.moves;
  return {
    potions: pick(c.potions, "potions"),
    reactions: pick(c.reactions, "reactions"),
    recipes: pick(c.recipes, "recipes"),
    lines: rawLines && typeof rawLines === "object" ? rawLines : null,
    settings: { players: 1, idleMs: 20000, ...(c.settings ?? {}) },
    emotions: Array.isArray(rawEmotions) ? rawEmotions : null,
    // From the language pack (content/<lang>/pack.json).
    numbers: Array.isArray(c.numbers) ? c.numbers : null,
    modes: c.modes && typeof c.modes === "object" ? c.modes : null,
  };
}

/**
 * Returns a list of human-readable problems (empty when the content is fine).
 * `emotions` is optional: a list of move names, or the emotions.json object.
 */
export function validateContent(content, emotions) {
  const problems = [];
  const add = (msg) => problems.push(msg);
  const n = normalizeContent(content);
  const moves = Array.isArray(emotions) ? emotions : emotions?.moves ?? n.emotions;

  if (!n.potions || n.potions.length === 0) add("potions: missing or empty list");
  if (!n.reactions) add("reactions: missing list");
  if (!n.recipes) add("recipes: missing list");
  if (!n.lines) add("lines: missing object");
  if (!n.numbers || n.numbers.length < 21) add("numbers: the words for 0 to 20 at least are missing");
  for (const id of MODE_IDS) {
    if (typeof n.modes?.[id]?.label !== "string") add(`modes.${id}: missing label`);
  }
  const players = n.settings.players;
  if (!Number.isInteger(players) || players < 1) add(`settings.players: must be a positive integer, got ${JSON.stringify(players)}`);
  const idleMs = n.settings.idleMs;
  if (typeof idleMs !== "number" || !(idleMs > 0)) add(`settings.idleMs: must be a positive number, got ${JSON.stringify(idleMs)}`);
  if (!n.potions || !n.reactions || !n.recipes || !n.lines) return problems;

  const potionIds = new Set();
  for (const [i, p] of n.potions.entries()) {
    if (!p || typeof p.id !== "string") add(`potions[${i}]: missing id`);
    else if (potionIds.has(p.id)) add(`potions[${i}]: duplicate potion id "${p.id}"`);
    else potionIds.add(p.id);
  }

  const checkEmotion = (where, emotion) => {
    if (emotion == null) return;
    if (typeof emotion !== "string") add(`${where}: emotion must be a string or null`);
    else if (moves && !moves.includes(emotion)) add(`${where}: unknown emotion "${emotion}"`);
  };
  const checkText = (where, text) => {
    if (typeof text !== "string" || text.trim() === "") {
      add(`${where}: empty or non-text line`);
      return;
    }
    for (const m of text.matchAll(/\{(\w+)\}/g)) {
      if (!PLACEHOLDERS.has(m[1])) add(`${where}: unknown placeholder {${m[1]}}`);
    }
  };

  // Reactions
  const reactionIds = new Set();
  const combos = new Map();
  const fallbacks = [];
  for (const [i, r] of n.reactions.entries()) {
    const where = `reactions[${i}] "${r?.id ?? "?"}"`;
    if (!r || typeof r.id !== "string") { add(`reactions[${i}]: missing id`); continue; }
    if (reactionIds.has(r.id)) add(`${where}: duplicate reaction id`);
    reactionIds.add(r.id);
    if (!EFFECTS.includes(r.effect)) add(`${where}: unknown effect "${r.effect}"`);
    checkEmotion(where, r.emotion);
    if (!Array.isArray(r.lines) || r.lines.length === 0) add(`${where}: no lines`);
    else r.lines.forEach((l, j) => checkText(`${where} lines[${j}]`, l));
    if (r.combo === null || r.combo === undefined) {
      if (r.effect === "pschitt") fallbacks.push(r.id);
      else add(`${where}: combo is null but only the pschitt fallback may have no combo`);
      continue;
    }
    if (!Array.isArray(r.combo) || r.combo.length < 2 || r.combo.length > 3) {
      add(`${where}: combo must list 2 or 3 potions`);
      continue;
    }
    for (const id of r.combo) if (!potionIds.has(id)) add(`${where}: unknown potion "${id}" in combo`);
    if (new Set(r.combo).size !== r.combo.length) add(`${where}: combo has a repeated potion`);
    const key = [...r.combo].sort().join("+");
    if (combos.has(key)) add(`${where}: duplicate combo ${key} (already used by "${combos.get(key)}")`);
    else combos.set(key, r.id);
  }
  if (fallbacks.length === 0) add('reactions: no fallback reaction (effect "pschitt" with "combo": null)');
  if (fallbacks.length > 1) add(`reactions: several fallback reactions (${fallbacks.join(", ")}), exactly one allowed`);

  // Recipes
  const recipeIds = new Set();
  let plain = 0;
  let trap = 0;
  for (const [i, r] of n.recipes.entries()) {
    const where = `recipes[${i}] "${r?.id ?? "?"}"`;
    if (!r || typeof r.id !== "string") { add(`recipes[${i}]: missing id`); continue; }
    if (recipeIds.has(r.id)) add(`${where}: duplicate recipe id`);
    recipeIds.add(r.id);
    if (![1, 2, 3].includes(r.level)) add(`${where}: level must be 1, 2 or 3`);
    if (!Array.isArray(r.steps) || r.steps.length === 0) add(`${where}: no steps`);
    else for (const id of r.steps) if (!potionIds.has(id)) add(`${where}: unknown potion "${id}" in steps`);
    const forbidden = r.forbidden ?? [];
    if (!Array.isArray(forbidden)) add(`${where}: forbidden must be a list`);
    else {
      for (const id of forbidden) {
        if (!potionIds.has(id)) add(`${where}: unknown potion "${id}" in forbidden`);
        if (r.steps?.includes?.(id)) add(`${where}: potion "${id}" is both a step and forbidden`);
      }
      if (forbidden.length > 0) trap++; else plain++;
    }
    checkText(`${where} intro`, r.intro);
    if (!reactionIds.has(r.reaction)) add(`${where}: unknown reaction "${r.reaction}"`);
    else if (fallbacks.includes(r.reaction)) add(`${where}: points at the fallback reaction "${r.reaction}"`);
  }
  if (plain === 0) add("recipes: no recipe without forbidden potion (mode Recette would be empty)");
  if (trap === 0) add("recipes: no recipe with a forbidden potion (mode Piège would be empty)");

  // Lines
  const required = [...REQUIRED_CATEGORIES, ...[...potionIds].map((id) => `color_${id}`)];
  for (const cat of required) {
    const l = n.lines[cat];
    if (!l) { add(`lines: missing category "${cat}"`); continue; }
    if (!Array.isArray(l.variants) || l.variants.length === 0) add(`lines.${cat}: no variants`);
  }
  for (const [cat, l] of Object.entries(n.lines)) {
    if (!l || typeof l !== "object") { add(`lines.${cat}: must be { emotion, variants }`); continue; }
    checkEmotion(`lines.${cat}`, l.emotion);
    if (Array.isArray(l.variants)) l.variants.forEach((t, j) => checkText(`lines.${cat}.variants[${j}]`, t));
  }
  if (n.lines.libre_invite?.variants?.some?.((t) => typeof t === "string" && !t.includes("{numero}"))) {
    add("lines.libre_invite: every variant must contain {numero}");
  }
  if (n.lines.turn?.variants?.some?.((t) => typeof t === "string" && !t.includes("{numero}"))) {
    add("lines.turn: every variant must contain {numero}");
  }
  if (n.lines.piege_doubt?.variants?.some?.((t) => typeof t === "string" && !(t.includes("{premiere}") && t.includes("{seconde}")))) {
    add("lines.piege_doubt: every variant must contain {premiere} and {seconde}");
  }
  return problems;
}
