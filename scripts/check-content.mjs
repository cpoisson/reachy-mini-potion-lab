// Checks the game content against the contract: the language-free data of content/*.json once,
// then every language directory found (content/fr, content/en...), or only the ones named.
// Usage: node scripts/check-content.mjs [langue...]
//        node scripts/check-content.mjs --write-langs   (writes content/langs.json, then checks)
// Exits 1 with one line per problem, or prints OK and exits 0.
// The translators' guide: docs/specs/traduction.md.

import { readFileSync, readdirSync, existsSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { MODE_IDS } from '../web/engine/validate.js';
import { EXTRA_SITUATIONS } from '../web/docteur-core.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
export const CONTENT_DIR = join(root, 'content');

const EFFECTS = [
  'explosion', 'mousse', 'arcenciel', 'neige', 'feu_artifice', 'slime', 'bulles',
  'fumee', 'etoiles', 'electrique', 'danse', 'dodo', 'pschitt',
];
const FIXED_LINE_CATEGORIES = [
  'title', 'title_mix', 'title_experiment', 'welcome', 'menu', 'mode_recette', 'mode_piege', 'mode_memoire', 'mode_libre',
  'mode_invention', 'invent_ask', 'invent_nothing', 'invent_result',
  'good_pour', 'wrong_pour', 'ask_shake', 'forbidden_hit', 'piege_doubt', 'piege_relief', 'memory_watch',
  'memory_your_turn', 'memory_fail', 'memory_record', 'libre_invite', 'libre_new',
  'libre_known', 'idle', 'back_to_title', 'next_team', 'goodbye', 'turn',
];
const SIX_VARIANTS = ['good_pour', 'wrong_pour', 'idle', 'turn'];
const PLACEHOLDERS = { turn: '{numero}', libre_invite: '{numero}', memory_record: '{record}', piege_doubt: ['{premiere}', '{seconde}'] };
const KNOWN_PLACEHOLDERS = ['{numero}', '{record}', '{premiere}', '{seconde}'];
const QUESTIONS_ALLOWED = ['invent_ask', 'piege_doubt'];
const MAX_WORDS = 14;
const STEPS_BY_LEVEL = { 1: 2, 2: 3, 3: 4 };

/** Every file of a language pack, in content/<langue>/. */
export const PACK_FILES = [
  'pack.json', 'potions.json', 'reactions.json', 'recipes.json', 'lines.json', 'docteur.json',
  'instructions.txt', 'greeting.txt',
];
// Words of docteur.json « voicePlay » that the app and the game read as they are: the tools of the
// Reachy Mini app, the page's refusals, the marker of the game's messages.
export const VOICE_PLAY_WORDS = ['game_choose', 'game_pour', 'game_shake', 'game_menu', 'not_now', 'already_poured', 'unknown', '[LABO]'];
// Where docteur.json « voicePlay » takes « voicePlayRules »: the sentence that limits its precedence.
export const VOICE_PLAY_RULES = '{regles}';
// A potion key is one lowercase letter (so never the space bar, a digit, Entrée or Échap), and
// never `p`, held down to open the Docteur's microphone. The settings open with Tab, in every language.
const RESERVED_KEYS = ['p'];
// The texts of the settings screen (web/settings-screen.js), required in every pack, French included.
export const SETTINGS_TEXTS = [
  'settings', 'language', 'players', 'playersNames', 'playersNote', 'playersForget', 'play', 'playAuto',
  'playAutoHint', 'playVoice', 'playVoiceHint', 'playKeys', 'playKeysHint', 'playNoVoice', 'screenSide',
  'screenLeft', 'screenRight', 'cancel', 'ok',
];

// Rules for any sentence Reachy says aloud, in every language. `where` names the place in the report.
function checkSpeech(problem, text, where, { maxWords = null, question = false } = {}) {
  if (typeof text !== 'string' || text.trim() === '') {
    problem(`${where}: texte vide ou non textuel`);
    return;
  }
  const words = text.trim().split(/\s+/);
  if (maxWords !== null && words.length > maxWords) {
    problem(`${where}: ${words.length} mots, maximum ${maxWords} (« ${text} »)`);
  }
  if (/\d/.test(text)) problem(`${where}: chiffre dans le texte, écrire le nombre en lettres (« ${text} »)`);
  if (/[()]/.test(text)) problem(`${where}: parenthèse interdite (« ${text} »)`);
  if (/…|\.\.\./.test(text)) problem(`${where}: points de suspension interdits (« ${text} »)`);
  if (/\p{Extended_Pictographic}/u.test(text)) problem(`${where}: émoji interdit (« ${text} »)`);
  if (!question && /[?¿]/.test(text)) problem(`${where}: question interdite, Reachy n'entend pas de réponse (« ${text} »)`);
  for (const word of words) {
    const letters = word.replace(/[^\p{L}]/gu, '');
    if (letters.length >= 2 && letters === letters.toUpperCase() && letters !== letters.toLowerCase()) {
      problem(`${where}: mot en capitales « ${word} » (« ${text} »)`);
    }
  }
}

const isText = (value) => typeof value === 'string' && value.trim() !== '';
const placeholdersOf = (text) => [...String(text).matchAll(/\{(\w+)\}/g)].map((m) => m[0]).sort().join(' ');
const plain = (text) => String(text).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const escapeRe = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function readJson(path, problem, label) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    problem(`${label}: fichier illisible (${error.message})`);
    return null;
  }
}

/** The data files of content/, the same for every language. */
export function loadData(contentDir = CONTENT_DIR, problem = () => {}) {
  const load = (name) => readJson(join(contentDir, name), problem, `content/${name}`);
  return {
    potions: load('potions.json'),
    emotions: load('emotions.json'),
    reactions: load('reactions.json'),
    recipes: load('recipes.json'),
    lines: load('lines.json'),
  };
}

/** The language directories of content/: every directory, complete or not. */
export function listLanguageDirs(contentDir = CONTENT_DIR) {
  return readdirSync(contentDir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort();
}

// The list of languages ------------------------------------------------------------
/** The complete packs: two-letter directories with a pack.json, as the server lists them (server/lang.js). */
export function packLanguages(contentDir = CONTENT_DIR) {
  return listLanguageDirs(contentDir).filter((name) => /^[a-z]{2}$/.test(name) && existsSync(join(contentDir, name, 'pack.json')));
}

/** content/langs.json, the packs as the page sees them without a server (inside the Reachy Mini app). */
export function checkLangsList(contentDir = CONTENT_DIR) {
  const expected = JSON.stringify(packLanguages(contentDir));
  let found = null;
  try {
    found = JSON.stringify(JSON.parse(readFileSync(join(contentDir, 'langs.json'), 'utf8')));
  } catch {
    // missing or not JSON: reported below
  }
  return found === expected
    ? []
    : [`content/langs.json doit valoir ${expected} (node scripts/check-content.mjs --write-langs)`];
}

export function writeLangsList(contentDir = CONTENT_DIR) {
  writeFileSync(join(contentDir, 'langs.json'), `${JSON.stringify(packLanguages(contentDir))}\n`);
}

// Data ------------------------------------------------------------------------------
/** Problems of the language-free data: potions, reactions, recipes, emotions of the lines. */
export function checkData(data) {
  const problems = [];
  const problem = (message) => problems.push(message);
  const potionIds = (data.potions?.potions ?? []).map((p) => p.id);
  const emotions = new Set(data.emotions?.moves ?? []);
  const checkEmotion = (emotion, where) => {
    if (emotion === null) return;
    if (typeof emotion !== 'string' || !emotions.has(emotion)) {
      problem(`${where}: émotion « ${emotion} » absente de content/emotions.json`);
    }
  };

  for (const potion of data.potions?.potions ?? []) {
    if (typeof potion.color !== 'string') problem(`potion « ${potion.id} »: couleur manquante`);
  }

  // Reactions
  const reactions = data.reactions?.reactions ?? [];
  if (data.reactions && !Array.isArray(data.reactions.reactions)) problem('reactions.json: « reactions » doit être un tableau');
  if (reactions.length !== 15) problem(`reactions.json: ${reactions.length} réactions, il en faut 15`);
  const reactionIds = new Set();
  const usedEffects = new Set();
  const comboKeys = new Set();
  const comboSizes = { 2: 0, 3: 0 };
  let nullCombos = 0;
  for (const reaction of reactions) {
    const where = `reaction « ${reaction.id} »`;
    if (reactionIds.has(reaction.id)) problem(`${where}: id en double`);
    reactionIds.add(reaction.id);
    if (!EFFECTS.includes(reaction.effect)) problem(`${where}: effet « ${reaction.effect} » inconnu`);
    else usedEffects.add(reaction.effect);
    checkEmotion(reaction.emotion, where);
    if (reaction.effect === 'pschitt' && reaction.combo !== null) problem(`${where}: le pschitt doit avoir "combo": null (il sert de repli)`);
    if (reaction.combo === null) {
      nullCombos += 1;
      if (reaction.effect !== 'pschitt') problem(`${where}: combo null réservé au pschitt`);
    } else if (Array.isArray(reaction.combo)) {
      const sorted = [...reaction.combo].sort();
      if (reaction.combo.length < 2 || reaction.combo.length > 3) {
        problem(`${where}: combo de ${reaction.combo.length} potions, il en faut 2 ou 3`);
      }
      if (JSON.stringify(sorted) !== JSON.stringify(reaction.combo)) {
        problem(`${where}: combo non trié par ordre alphabétique (${reaction.combo.join(', ')})`);
      }
      if (new Set(reaction.combo).size !== reaction.combo.length) problem(`${where}: potion en double dans le combo`);
      for (const id of reaction.combo) {
        if (!potionIds.includes(id)) problem(`${where}: potion « ${id} » inconnue dans le combo`);
      }
      const key = sorted.join('+');
      if (comboKeys.has(key)) problem(`${where}: combo « ${key} » déjà utilisé`);
      comboKeys.add(key);
      if (reaction.combo.length in comboSizes) comboSizes[reaction.combo.length] += 1;
    } else {
      problem(`${where}: combo doit être un tableau ou null`);
    }
  }
  for (const effect of EFFECTS) {
    if (!usedEffects.has(effect)) problem(`effet « ${effect} » jamais utilisé par une réaction`);
  }
  if (nullCombos !== 1) problem(`${nullCombos} réactions sans combo, il en faut exactement 1 (le pschitt)`);
  if (comboSizes[2] < 8 || comboSizes[2] > 9) problem(`${comboSizes[2]} combos de 2 potions, il en faut environ 9 (8 à 9)`);
  if (comboSizes[3] < 5 || comboSizes[3] > 6) problem(`${comboSizes[3]} combos de 3 potions, il en faut environ 6 (5 à 6)`);

  // Recipes
  const recipes = data.recipes?.recipes ?? [];
  if (recipes.length !== 36) problem(`recipes.json: ${recipes.length} recettes, il en faut 36`);
  const expectedIds = [
    ...Array.from({ length: 24 }, (_, i) => `r${String(i + 1).padStart(2, '0')}`),
    ...Array.from({ length: 12 }, (_, i) => `p${String(i + 1).padStart(2, '0')}`),
  ];
  const recipeIds = recipes.map((r) => r.id);
  for (const id of expectedIds) {
    if (!recipeIds.includes(id)) problem(`recette « ${id} » manquante`);
  }
  if (new Set(recipeIds).size !== recipeIds.length) problem('recipes.json: id de recette en double');
  for (const recipe of recipes) {
    const where = `recette « ${recipe.id} »`;
    const isTrap = recipe.id.startsWith('p');
    if (!(recipe.level in STEPS_BY_LEVEL)) {
      problem(`${where}: niveau « ${recipe.level} » invalide (1 à 3)`);
      continue;
    }
    if (!Array.isArray(recipe.steps) || recipe.steps.length !== STEPS_BY_LEVEL[recipe.level]) {
      problem(`${where}: ${recipe.steps?.length} étapes, il en faut ${STEPS_BY_LEVEL[recipe.level]} au niveau ${recipe.level}`);
    }
    const steps = Array.isArray(recipe.steps) ? recipe.steps : [];
    for (const id of steps) {
      if (!potionIds.includes(id)) problem(`${where}: potion « ${id} » inconnue`);
    }
    if (recipe.level < 3 && new Set(steps).size !== steps.length) {
      problem(`${where}: potion répétée, seul le niveau 3 le permet`);
    }
    const forbidden = recipe.forbidden;
    if (!Array.isArray(forbidden)) {
      problem(`${where}: forbidden doit être un tableau`);
    } else {
      if (isTrap && forbidden.length !== 1) problem(`${where}: piège sans exactement une potion interdite`);
      if (isTrap && steps.length !== 3) problem(`${where}: un piège a trois potions (niveau 2) : le Docteur verse les deux premières, l'enfant choisit la troisième`);
      if (!isTrap && forbidden.length !== 0) problem(`${where}: recette sans piège avec une potion interdite`);
      for (const id of forbidden) {
        if (!potionIds.includes(id)) problem(`${where}: potion interdite « ${id} » inconnue`);
        if (steps.includes(id)) problem(`${where}: la potion interdite « ${id} » est dans les étapes`);
      }
    }
    if (!reactionIds.has(recipe.reaction)) problem(`${where}: réaction « ${recipe.reaction} » inconnue`);
  }

  // Lines: every category, with the emotion that goes with it
  const lines = data.lines ?? {};
  for (const category of [...FIXED_LINE_CATEGORIES, ...potionIds.map((id) => `color_${id}`)]) {
    if (!lines[category]) problem(`catégorie « ${category} »: absente de content/lines.json`);
  }
  for (const [category, entry] of Object.entries(lines)) checkEmotion(entry?.emotion ?? null, `catégorie « ${category} »`);
  return problems;
}

// One language ---------------------------------------------------------------------
/**
 * Problems of one language directory, `dir` (content/<langue>/). `reference`: the French
 * pack.json and docteur.json, whose keys and placeholders every other pack must keep.
 */
export function checkLanguage(dir, data, reference = null) {
  const problems = [];
  const label = relative(root, dir) || dir;
  const problem = (message) => problems.push(message);
  const missing = PACK_FILES.filter((name) => !existsSync(join(dir, name)));
  for (const name of missing) problem(`fichier manquant : ${label}/${name} (à copier depuis content/fr/${name}, puis à traduire)`);
  const load = (name) => (missing.includes(name) ? null : readJson(join(dir, name), problem, `${label}/${name}`));
  const text = (name) => (missing.includes(name) ? null : readFileSync(join(dir, name), 'utf8'));
  const potionIds = (data.potions?.potions ?? []).map((p) => p.id);

  // Ids of a pack file against the data file of the same name: what is missing, what is unknown.
  function sameIds(file, entries, ids, noun) {
    for (const id of ids) if (!(id in entries)) problem(`${file}: ${noun} « ${id} » manquante`);
    for (const id of Object.keys(entries)) if (!ids.includes(id)) problem(`${file}: ${noun} « ${id} » inconnue (l'id ne doit pas changer)`);
  }
  // Keys and placeholders of a pack object against the French one.
  function sameShape(file, value, ref, path = '') {
    for (const [key, refValue] of Object.entries(ref ?? {})) {
      const where = `${file}: « ${path}${key} »`;
      if (!value || !(key in value)) problem(`${where} manquant`);
      else if (typeof refValue === 'string') {
        if (!isText(value[key])) problem(`${where}: texte vide`);
        else if (placeholdersOf(value[key]) !== placeholdersOf(refValue)) {
          problem(`${where}: il faut garder les placeholders du français (${placeholdersOf(refValue) || 'aucun'})`);
        }
      } else if (refValue && typeof refValue === 'object' && !Array.isArray(refValue)) {
        sameShape(file, value[key], refValue, `${path}${key}.`);
      }
    }
    for (const key of Object.keys(value ?? {})) if (ref && !(key in ref)) problem(`${file}: « ${path}${key} » inconnu`);
  }

  // pack.json: name of the language, screen texts, games, number words
  const pack = load('pack.json');
  if (pack) {
    const file = `${label}/pack.json`;
    if (!isText(pack.name)) problem(`${file}: « name » (nom de la langue, écrit dans la langue elle-même) manquant`);
    if (pack.macVoice != null && !isText(pack.macVoice)) problem(`${file}: « macVoice » doit être le nom d'une voix du Mac`);
    if (!pack.screen || typeof pack.screen !== 'object') problem(`${file}: « screen » (textes à l'écran) manquant`);
    else {
      if (reference?.pack) sameShape(file, pack.screen, reference.pack.screen, 'screen.');
      for (const [key, value] of Object.entries(pack.screen)) if (!isText(value)) problem(`${file}: « screen.${key} » vide`);
      for (const key of SETTINGS_TEXTS) {
        if (!isText(pack.screen[key])) problem(`${file}: « screen.${key} » (écran des réglages) manquant`);
      }
      if ('playersKey' in pack.screen) problem(`${file}: « screen.playersKey » n'existe plus (les réglages s'ouvrent avec Tab)`);
    }
    for (const id of MODE_IDS) {
      const mode = pack.modes?.[id];
      if (!isText(mode?.label) || !isText(mode?.hint)) problem(`${file}: jeu « modes.${id} » sans « label » ou sans « hint »`);
    }
    for (const id of Object.keys(pack.modes ?? {})) if (!MODE_IDS.includes(id)) problem(`${file}: jeu « modes.${id} » inconnu`);
    if (!Array.isArray(pack.numbers) || pack.numbers.length < 21) {
      problem(`${file}: « numbers » doit donner les nombres en lettres, de zéro à vingt au moins`);
    } else {
      pack.numbers.forEach((word, n) => {
        if (!isText(word) || /\d/.test(word)) problem(`${file}: le nombre ${n} doit être écrit en lettres (« ${word} »)`);
      });
    }
  }

  // potions.json: key, label and spoken name of each colour
  const potions = load('potions.json');
  const colourWord = {};
  if (potions) {
    const file = `${label}/potions.json`;
    sameIds(file, potions, potionIds, 'potion');
    const keys = new Map();
    for (const id of potionIds) {
      const p = potions[id];
      if (!p) continue;
      const where = `${file}: potion « ${id} »`;
      if (!isText(p.label)) problem(`${where}: « label » (nom sur la bouteille) manquant`);
      checkSpeech(problem, p.spoken, `${where} (spoken)`);
      colourWord[id] = String(p.stem ?? p.label ?? id).toLowerCase();
      const key = String(p.key ?? '');
      if (!/^\p{Ll}$/u.test(key)) problem(`${where}: la touche doit être une seule lettre minuscule (« ${key} »)`);
      else if (RESERVED_KEYS.includes(key)) problem(`${where}: la touche « ${key} » est réservée (micro du Docteur)`);
      else if (keys.has(key)) problem(`${where}: la touche « ${key} » est déjà celle de « ${keys.get(key)} »`);
      else if (isText(p.label) && !plain(p.label).includes(plain(key))) problem(`${where}: la touche « ${key} » n'est pas une lettre de « ${p.label} »`);
      if (/^\p{Ll}$/u.test(key) && !keys.has(key)) keys.set(key, id);
    }
  }

  // reactions.json: name and three lines of each reaction
  const reactions = load('reactions.json');
  if (reactions) {
    const file = `${label}/reactions.json`;
    const ids = (data.reactions?.reactions ?? []).map((r) => r.id);
    sameIds(file, reactions, ids, 'réaction');
    for (const id of ids) {
      const r = reactions[id];
      if (!r) continue;
      const where = `${file}: réaction « ${id} »`;
      if (!isText(r.name)) problem(`${where}: nom manquant`);
      else checkSpeech(problem, r.name, `${where} (nom)`);
      if (!Array.isArray(r.lines) || r.lines.length !== 3) {
        problem(`${where}: ${Array.isArray(r.lines) ? r.lines.length : 0} variantes, il en faut 3`);
      } else {
        r.lines.forEach((line, i) => checkSpeech(problem, line, `${where} variante ${i + 1}`, { maxWords: MAX_WORDS }));
      }
    }
  }

  // recipes.json: the intro of each recipe names its potions in order
  const recipes = load('recipes.json');
  if (recipes) {
    const file = `${label}/recipes.json`;
    const list = data.recipes?.recipes ?? [];
    sameIds(file, recipes, list.map((r) => r.id), 'recette');
    for (const recipe of list) {
      if (!recipes[recipe.id]) continue;
      const intro = recipes[recipe.id].intro;
      const where = `${file}: recette « ${recipe.id} » (intro)`;
      checkSpeech(problem, intro, where);
      if (typeof intro !== 'string') continue;
      // The potions are named in order, by their colour name (the potion's `stem`, else its label).
      // A trap names only the potions the Docteur is sure of: the last one is a doubt between it
      // and the forbidden one.
      const isTrap = recipe.id.startsWith('p');
      const steps = Array.isArray(recipe.steps) ? recipe.steps : [];
      const sure = isTrap ? steps.slice(0, -1) : steps;
      const word = (id) => colourWord[id] ?? id;
      const lower = intro.toLowerCase();
      let cursor = 0;
      for (const id of sure) {
        const at = lower.indexOf(word(id), cursor);
        if (at === -1) {
          problem(`${where}: ne nomme pas « ${word(id)} » dans l'ordre des étapes`);
          break;
        }
        cursor = at + word(id).length;
      }
      if (isTrap) {
        for (const id of [steps.at(-1), ...(Array.isArray(recipe.forbidden) ? recipe.forbidden : [])]) {
          if (id && !sure.includes(id) && new RegExp(`(?<!\\p{L})${escapeRe(word(id))}`, 'u').test(lower)) {
            problem(`${where}: ne doit pas nommer « ${word(id)} », la potion du doute`);
          }
        }
      }
    }
  }

  // lines.json: the variants of each category
  const lines = load('lines.json');
  if (lines) {
    const file = `${label}/lines.json`;
    const categories = Object.keys(data.lines ?? {});
    for (const category of categories) {
      const where = `${file}: catégorie « ${category} »`;
      const variants = lines[category];
      if (!(category in lines)) {
        problem(`${where} manquante`);
        continue;
      }
      if (!Array.isArray(variants)) {
        problem(`${where}: doit être une liste de variantes`);
        continue;
      }
      const colour = category.startsWith('color_');
      const minimum = colour ? 1 : SIX_VARIANTS.includes(category) ? 6 : 4;
      if (variants.length < minimum) problem(`${where}: ${variants.length} variantes, il en faut ${minimum}`);
      if (colour && variants.length !== 1) problem(`${where}: ${variants.length} variante(s), il en faut 1`);
      const placeholders = [PLACEHOLDERS[category] ?? []].flat();
      variants.forEach((variant, i) => {
        const itemWhere = `${where} variante ${i + 1}`;
        // Only two lines may ask a question: the Invention one (the microphone opens for the answer)
        // and the Piège doubt (the child answers with one of the two potions).
        checkSpeech(problem, variant, itemWhere, { maxWords: MAX_WORDS, question: QUESTIONS_ALLOWED.includes(category) });
        if (category === 'invent_ask' && !/\?\s*$/.test(String(variant))) problem(`${itemWhere}: la réplique doit finir par une question`);
        for (const placeholder of placeholders) {
          if (!String(variant).includes(placeholder)) problem(`${itemWhere}: placeholder « ${placeholder} » manquant`);
        }
        for (const [found] of String(variant).matchAll(/\{\w+\}/g)) {
          if (!KNOWN_PLACEHOLDERS.includes(found)) problem(`${itemWhere}: placeholder « ${found} » inconnu`);
        }
      });
    }
    for (const category of Object.keys(lines)) if (!categories.includes(category)) problem(`${file}: catégorie « ${category} » inconnue`);
  }

  // docteur.json: what the game tells the Docteur voice
  const docteur = load('docteur.json');
  if (docteur) {
    const file = `${label}/docteur.json`;
    const { situations, ...rest } = docteur;
    if (reference?.docteur) {
      const { situations: _, ...refRest } = reference.docteur;
      sameShape(file, rest, refRest);
    }
    // Voice play: the paragraph added to the persona keeps the tools' names, the refusals and [LABO]
    // as they are; the detail of a round's start says the child will speak.
    if (!isText(docteur.voicePlay)) problem(`${file}: « voicePlay » (paragraphe du jeu à la voix) manquant`);
    else {
      for (const word of VOICE_PLAY_WORDS) {
        if (!docteur.voicePlay.includes(word)) problem(`${file}: « voicePlay » doit garder « ${word} » tel quel`);
      }
      // The rules of the persona still apply in voice play, the safety ones first: that sentence is
      // its own field, `voicePlayRules`, put in place of {regles} before the first bullet (web/persona.js).
      const at = docteur.voicePlay.indexOf(VOICE_PLAY_RULES);
      const bullet = docteur.voicePlay.indexOf('\n-');
      if (at === -1 || docteur.voicePlay.indexOf(VOICE_PLAY_RULES, at + 1) !== -1 || (bullet !== -1 && at > bullet)) {
        problem(`${file}: « voicePlay » doit contenir ${VOICE_PLAY_RULES} une seule fois, avant la première ligne « - »`);
      }
    }
    if (!isText(docteur.voicePlayRules)) {
      problem(`${file}: « voicePlayRules » (seule la règle des questions change, toutes les autres s'appliquent, la sécurité d'abord) manquant`);
    }
    if (!isText(docteur.page?.recipePour)) problem(`${file}: « page.recipePour » (Piège : le Docteur verse lui-même) manquant`);
    if (!isText(docteur.page?.voiceRound)) problem(`${file}: « page.voiceRound » (début de manche, jeu à la voix) manquant`);
    const needed = [...Object.keys(data.lines ?? {}).filter((c) => !c.startsWith('color_')), ...EXTRA_SITUATIONS];
    if (!situations || typeof situations !== 'object') problem(`${file}: « situations » manquant`);
    else {
      for (const category of needed) if (!isText(situations[category])) problem(`${file}: situation « ${category} » manquante`);
      for (const category of Object.keys(situations)) if (!needed.includes(category)) problem(`${file}: situation « ${category} » inconnue`);
    }
  }

  // The persona keeps the [LABO] marker, the words of « À annoncer » and « Idée » as docteur.json
  // writes them, and its rule about numbered assistants (replaced when first names are known).
  const instructions = text('instructions.txt');
  if (instructions !== null) {
    const file = `${label}/instructions.txt`;
    if (!instructions.includes('[LABO]')) problem(`${file}: le marqueur [LABO] doit rester tel quel`);
    for (const key of ['announce', 'idea']) {
      const word = String(docteur?.[key] ?? '').split('{')[0].replace(/[\s:]+$/, '');
      if (word && !instructions.includes(word)) problem(`${file}: ne cite pas « ${word} » (docteur.json, « ${key} »)`);
    }
    if (isText(docteur?.numberedRule) && !`\n${instructions}`.includes(`\n${docteur.numberedRule}`)) {
      problem(`${file}: aucune ligne ne commence par « ${docteur.numberedRule} » (docteur.json, « numberedRule »)`);
    }
  }
  const greeting = text('greeting.txt');
  if (greeting !== null && !greeting.trim()) problem(`${label}/greeting.txt: vide`);
  return problems;
}

/** The French pack.json and docteur.json, the reference of every other language. */
export function loadReference(contentDir = CONTENT_DIR) {
  const fr = join(contentDir, 'fr');
  return { pack: readJson(join(fr, 'pack.json'), () => {}, ''), docteur: readJson(join(fr, 'docteur.json'), () => {}, '') };
}

// Command line ----------------------------------------------------------------------
function main(args) {
  const write = args.includes('--write-langs');
  const asked = args.filter((arg) => !arg.startsWith('--'));
  let failed = 0;
  const report = (title, problems) => {
    if (!problems.length) return console.log(`${title} : OK`);
    failed += problems.length;
    console.error(`${title} : ${problems.length} problème(s)`);
    for (const message of problems) console.error(`- ${message}`);
  };
  const loadProblems = [];
  const data = loadData(CONTENT_DIR, (message) => loadProblems.push(message));
  report(
    `content/, données : ${data.reactions?.reactions?.length ?? 0} réactions, ${data.recipes?.recipes?.length ?? 0} recettes, ` +
      `${Object.keys(data.lines ?? {}).length} catégories de répliques`,
    [...loadProblems, ...checkData(data)],
  );
  if (write) writeLangsList();
  report('content/langs.json', checkLangsList());
  const reference = loadReference();
  for (const lang of asked.length ? asked : listLanguageDirs()) {
    const dir = join(CONTENT_DIR, lang);
    if (!existsSync(dir)) report(`content/${lang}`, [`dossier absent : content/${lang}`]);
    else report(`content/${lang}`, checkLanguage(dir, data, lang === 'fr' ? null : reference));
  }
  if (failed) {
    console.error(`${failed} problème(s).`);
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
