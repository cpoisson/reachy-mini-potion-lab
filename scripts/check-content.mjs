// Checks the French content of route D against the contract.
// Usage: node scripts/check-content.mjs
// Exits 1 with one line per problem, or prints OK and exits 0.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const problems = [];
const problem = (message) => problems.push(message);

const EFFECTS = [
  'explosion', 'mousse', 'arcenciel', 'neige', 'feu_artifice', 'slime', 'bulles',
  'fumee', 'etoiles', 'electrique', 'danse', 'dodo', 'pschitt',
];
const FIXED_LINE_CATEGORIES = [
  'title', 'title_mix', 'title_experiment', 'welcome', 'menu', 'mode_recette', 'mode_piege', 'mode_memoire', 'mode_libre',
  'mode_invention', 'invent_ask', 'invent_nothing', 'invent_result',
  'good_pour', 'wrong_pour', 'ask_shake', 'forbidden_hit', 'piege_doubt', 'piege_relief', 'memory_watch',
  'memory_your_turn', 'memory_fail', 'memory_record', 'libre_invite', 'libre_new',
  'libre_known', 'idle', 'next_team', 'goodbye', 'turn',
];
const SIX_VARIANTS = ['good_pour', 'wrong_pour', 'idle', 'turn'];
const PLACEHOLDERS = { turn: '{numero}', libre_invite: '{numero}', memory_record: '{record}', piege_doubt: ['{premiere}', '{seconde}'] };
const QUESTIONS_ALLOWED = ['invent_ask', 'piege_doubt'];
const MAX_WORDS = 14;

function load(name) {
  try {
    return JSON.parse(readFileSync(join(root, 'content', name), 'utf8'));
  } catch (error) {
    problem(`content/${name}: fichier illisible (${error.message})`);
    return null;
  }
}

// Rules for any sentence Reachy says aloud. `where` names the place in the report.
function checkSpeech(text, where, { maxWords = null, question = false } = {}) {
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
  if (!question && /\?/.test(text)) problem(`${where}: question interdite, Reachy n'entend pas de réponse (« ${text} »)`);
  for (const word of words) {
    const letters = word.replace(/[^\p{L}]/gu, '');
    if (letters.length >= 2 && letters === letters.toUpperCase() && letters !== letters.toLowerCase()) {
      problem(`${where}: mot en capitales « ${word} » (« ${text} »)`);
    }
  }
}

const potionsFile = load('potions.json');
const emotionsFile = load('emotions.json');
const reactionsFile = load('reactions.json');
const recipesFile = load('recipes.json');
const linesFile = load('lines.json');

const potions = potionsFile?.potions ?? [];
const potionIds = potions.map((p) => p.id);
const emotions = new Set(emotionsFile?.moves ?? []);

function checkEmotion(emotion, where) {
  if (emotion === null) return;
  if (typeof emotion !== 'string' || !emotions.has(emotion)) {
    problem(`${where}: émotion « ${emotion} » absente de content/emotions.json`);
  }
}

// Reactions ---------------------------------------------------------------
const reactions = reactionsFile?.reactions ?? [];
if (reactionsFile && !Array.isArray(reactionsFile.reactions)) problem('reactions.json: « reactions » doit être un tableau');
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

  if (!EFFECTS.includes(reaction.effect)) {
    problem(`${where}: effet « ${reaction.effect} » inconnu`);
  } else {
    usedEffects.add(reaction.effect);
  }
  checkEmotion(reaction.emotion, where);

  if (typeof reaction.name !== 'string' || reaction.name.trim() === '') problem(`${where}: nom manquant`);
  else checkSpeech(reaction.name, `${where} (nom)`);

  if (reaction.effect === 'pschitt') {
    if (reaction.combo !== null) problem(`${where}: le pschitt doit avoir "combo": null (il sert de repli)`);
  }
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

  if (!Array.isArray(reaction.lines) || reaction.lines.length !== 3) {
    problem(`${where}: ${Array.isArray(reaction.lines) ? reaction.lines.length : 0} variantes, il en faut 3`);
  } else {
    reaction.lines.forEach((line, i) => checkSpeech(line, `${where} variante ${i + 1}`, { maxWords: MAX_WORDS }));
  }
}

for (const effect of EFFECTS) {
  if (!usedEffects.has(effect)) problem(`effet « ${effect} » jamais utilisé par une réaction`);
}
if (nullCombos !== 1) problem(`${nullCombos} réactions sans combo, il en faut exactement 1 (le pschitt)`);
if (comboSizes[2] < 8 || comboSizes[2] > 9) problem(`${comboSizes[2]} combos de 2 potions, il en faut environ 9 (8 à 9)`);
if (comboSizes[3] < 5 || comboSizes[3] > 6) problem(`${comboSizes[3]} combos de 3 potions, il en faut environ 6 (5 à 6)`);

// Recipes -----------------------------------------------------------------
const recipes = recipesFile?.recipes ?? [];
if (recipes.length !== 18) problem(`recipes.json: ${recipes.length} recettes, il en faut 18`);

const expectedIds = [
  ...Array.from({ length: 12 }, (_, i) => `r${String(i + 1).padStart(2, '0')}`),
  ...Array.from({ length: 6 }, (_, i) => `p${String(i + 1).padStart(2, '0')}`),
];
const recipeIds = recipes.map((r) => r.id);
for (const id of expectedIds) {
  if (!recipeIds.includes(id)) problem(`recette « ${id} » manquante`);
}
if (new Set(recipeIds).size !== recipeIds.length) problem('recipes.json: id de recette en double');

const STEPS_BY_LEVEL = { 1: 2, 2: 3, 3: 4 };
const COLOUR_WORD = Object.fromEntries(potionIds.map((id) => [id, id]));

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
    if (!isTrap && forbidden.length !== 0) problem(`${where}: recette sans piège avec une potion interdite`);
    for (const id of forbidden) {
      if (!potionIds.includes(id)) problem(`${where}: potion interdite « ${id} » inconnue`);
      if (steps.includes(id)) problem(`${where}: la potion interdite « ${id} » est dans les étapes`);
    }
  }

  checkSpeech(recipe.intro, `${where} (intro)`);
  if (typeof recipe.intro === 'string') {
    // The potions must be named in order, using their colour names. A trap names only the potions
    // the Docteur is sure of: the last one is a doubt between it and the forbidden one.
    let cursor = 0;
    const lower = recipe.intro.toLowerCase();
    const sure = isTrap ? steps.slice(0, -1) : steps;
    for (const id of sure) {
      const at = lower.indexOf(COLOUR_WORD[id] ?? id, cursor);
      if (at === -1) {
        problem(`${where}: l'intro ne nomme pas « ${id} » dans l'ordre des étapes`);
        break;
      }
      cursor = at + (COLOUR_WORD[id] ?? id).length;
    }
    if (isTrap) {
      const names = (id) => new RegExp(`(?<!\\p{L})${COLOUR_WORD[id] ?? id}`, 'u').test(lower);
      for (const id of [steps[steps.length - 1], ...(Array.isArray(forbidden) ? forbidden : [])]) {
        if (id && !sure.includes(id) && names(id)) {
          problem(`${where}: l'intro ne doit pas nommer « ${id} », la potion du doute`);
        }
      }
    }
  }

  if (!reactionIds.has(recipe.reaction)) problem(`${where}: réaction « ${recipe.reaction} » inconnue`);
}

// Lines -------------------------------------------------------------------
const lines = linesFile ?? {};
const colourCategories = potionIds.map((id) => `color_${id}`);
const allCategories = [...FIXED_LINE_CATEGORIES, ...colourCategories];

for (const category of allCategories) {
  const where = `catégorie « ${category} »`;
  const entry = lines[category];
  if (!entry) {
    problem(`${where}: absente de lines.json`);
    continue;
  }
  checkEmotion(entry.emotion ?? null, where);
  if (!Array.isArray(entry.variants)) {
    problem(`${where}: variants doit être un tableau`);
    continue;
  }

  let minimum = SIX_VARIANTS.includes(category) ? 6 : 4;
  let exact = null;
  if (category.startsWith('color_')) {
    minimum = 1;
    exact = 1;
  }
  if (entry.variants.length < minimum) problem(`${where}: ${entry.variants.length} variantes, il en faut ${minimum}`);
  if (exact !== null && entry.variants.length !== exact) problem(`${where}: ${entry.variants.length} variante(s), il en faut ${exact}`);

  const placeholders = [PLACEHOLDERS[category] ?? []].flat();
  entry.variants.forEach((text, i) => {
    const itemWhere = `${where} variante ${i + 1}`;
    if (category.startsWith('color_')) {
      checkSpeech(text, itemWhere, { maxWords: MAX_WORDS });
      return;
    }
    // Only two lines may ask a question: the Invention one (the microphone opens for the answer)
    // and the Piège doubt (the child answers with one of the two potions).
    checkSpeech(text, itemWhere, { maxWords: MAX_WORDS, question: QUESTIONS_ALLOWED.includes(category) });
    if (category === 'invent_ask' && !/\?\s*$/.test(String(text))) problem(`${itemWhere}: la réplique doit finir par une question`);
    for (const placeholder of placeholders) {
      if (!String(text).includes(placeholder)) problem(`${itemWhere}: placeholder « ${placeholder} » manquant`);
    }
  });
}

// Result ------------------------------------------------------------------
if (problems.length > 0) {
  for (const message of problems) console.error(`- ${message}`);
  console.error(`${problems.length} problème(s).`);
  process.exit(1);
}

console.log(
  `OK : ${reactions.length} réactions (${comboSizes[2]} combos de 2, ${comboSizes[3]} de 3, 1 repli), ` +
    `${recipes.length} recettes, ${allCategories.length} catégories de répliques.`,
);
