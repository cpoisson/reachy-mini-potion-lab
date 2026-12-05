import { BASE } from './base.js';
// The game content: the language-free data of content/*.json, completed by one language pack,
// content/<lang>/*.json (see docs/specs/traduction.md). Each pack file is keyed by the ids of the
// data file of the same name.

/** The JSON files of a language pack (the persona's instructions.txt and greeting.txt: server/lang.js, or web/robot-rpc.js inside the app). */
export const PACK_JSON = ["pack", "potions", "reactions", "recipes", "lines", "docteur"];
const DATA_JSON = ["potions", "reactions", "recipes", "lines", "settings", "emotions"];

/**
 * `data` and `pack`: the files as they are on disk, by name without `.json`. Returns the content of
 * the engine (contract, route C), plus `screen` and `docteur`, the pack's texts for the page.
 */
export function mergeContent(data, pack) {
  const texts = (file, id) => pack[file]?.[id] ?? {};
  return {
    potions: data.potions.potions.map((p) => ({ ...p, ...texts("potions", p.id) })),
    mixes: data.potions.mixes,
    reactions: data.reactions.reactions.map((r) => ({ ...r, ...texts("reactions", r.id) })),
    recipes: data.recipes.recipes.map((r) => ({ ...r, ...texts("recipes", r.id) })),
    lines: Object.fromEntries(Object.entries(data.lines).map(([category, line]) => [category, { ...line, variants: pack.lines?.[category] }])),
    settings: data.settings,
    emotions: data.emotions.moves,
    numbers: pack.pack?.numbers,
    modes: pack.pack?.modes,
    screen: pack.pack?.screen ?? {},
    docteur: pack.docteur ?? {},
  };
}

async function loadJson(path) {
  const res = await fetch(`${BASE}content/${path}.json`);
  if (!res.ok) throw new Error(`content/${path}.json: HTTP ${res.status}`);
  return res.json();
}

/** Loads the data and the pack of `lang` from the server. */
export async function loadContent(lang) {
  const load = async (names, dir = "") =>
    Object.fromEntries(await Promise.all(names.map(async (name) => [name, await loadJson(`${dir}${name}`)])));
  const [data, pack] = await Promise.all([load(DATA_JSON), load(PACK_JSON, `${lang}/`)]);
  return mergeContent(data, pack);
}

/**
 * Each language of `langs` named in its own language (`name` of its pack.json), for the settings
 * screen: [{ code, name }]. A pack that does not load is named by its code.
 */
export async function loadLanguageNames(langs) {
  return Promise.all(langs.map(async (code) => {
    try {
      const pack = await loadJson(`${code}/pack`);
      return { code, name: typeof pack.name === "string" && pack.name.trim() ? pack.name : code.toUpperCase() };
    } catch {
      return { code, name: code.toUpperCase() };
    }
  }));
}
