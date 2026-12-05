import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, cpSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkData, checkLangsList, checkLanguage, loadData, loadReference, packLanguages, CONTENT_DIR, PACK_FILES } from "../scripts/check-content.mjs";

const data = loadData();
const reference = loadReference();
const fixture = new URL("./fixtures/lang-incomplete", import.meta.url).pathname;

test("the data and the French pack pass the checks", () => {
  assert.deepEqual(checkData(data), []);
  assert.deepEqual(checkLanguage(`${CONTENT_DIR}/fr`, data), []);
  assert.deepEqual(checkLanguage(`${CONTENT_DIR}/fr`, data, reference), []); // French against itself
});

test("an incomplete language pack gets the list of what is missing or wrong", () => {
  const problems = checkLanguage(fixture, data, reference);
  const has = (re) => assert.ok(problems.some((p) => re.test(p)), `no problem matching ${re} in:\n${problems.join("\n")}`);
  // Files to copy from content/fr
  for (const name of ["reactions.json", "recipes.json", "docteur.json", "instructions.txt", "greeting.txt"]) {
    has(new RegExp(`fichier manquant : test/fixtures/lang-incomplete/${name.replace(".", "\\.")}`));
  }
  assert.equal(problems.filter((p) => p.startsWith("fichier manquant")).length, PACK_FILES.length - 3);
  // Screen texts, games and numbers
  has(/pack\.json: « screen\.enter » manquant/);
  has(/« screen\.playersKey » n'existe plus/);
  has(/« screen\.playVoice » \(écran des réglages\) manquant/);
  has(/jeu « modes\.piege » sans « label »/);
  has(/« numbers » doit donner les nombres en lettres/);
  // Potions: missing, unknown, keys
  has(/potion « vert » manquante/);
  has(/potion « rose » inconnue/);
  has(/potion « jaune »: la touche « b » est déjà celle de « bleu »/);
  has(/potion « mauve »: la touche « p » est réservée/);
  // Lines: missing categories, then the rules of every language
  has(/catégorie « turn » manquante/);
  has(/catégorie « welcome » variante 3: question interdite/);
  has(/catégorie « welcome » variante 4: chiffre dans le texte/);
});

test("content/langs.json lists the complete packs, for the page without a server", () => {
  assert.deepEqual(checkLangsList(), []);
  assert.ok(packLanguages().includes("fr"));
  assert.equal(packLanguages().includes("lang-incomplete"), false);
});

test("docteur.json: the voice-play paragraph and the round detail are required, tool names kept", () => {
  for (const lang of packLanguages()) {
    const docteur = JSON.parse(readFileSync(join(CONTENT_DIR, lang, "docteur.json"), "utf8"));
    assert.ok(docteur.voicePlay.includes("game_pour"), lang);
    assert.ok(docteur.page.voiceRound, lang);
  }
  const dir = mkdtempSync(join(tmpdir(), "voice-play-"));
  cpSync(join(CONTENT_DIR, "en"), dir, { recursive: true });
  const docteur = JSON.parse(readFileSync(join(dir, "docteur.json"), "utf8"));
  docteur.voicePlay = docteur.voicePlay.replaceAll("game_shake", "game_secouer");
  delete docteur.page.voiceRound;
  writeFileSync(join(dir, "docteur.json"), JSON.stringify(docteur));
  const problems = checkLanguage(dir, data, reference);
  assert.ok(problems.some((p) => /« voicePlay » doit garder « game_shake »/.test(p)), problems.join("\n"));
  assert.ok(problems.some((p) => /« page\.voiceRound » \(début de manche/.test(p)), problems.join("\n"));
  assert.ok(problems.some((p) => /« page\.voiceRound » manquant/.test(p)), "the French reference requires it too");
});
