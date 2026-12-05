import { test } from "node:test";
import assert from "node:assert/strict";
import {
  loadSettings, saveSettings, forgetNames, normalizeSettings, sessionSettings, pickLanguage, playMode,
  SETTINGS_KEY, SETTINGS_VERSION, DEFAULT_SETTINGS,
} from "../web/settings.js";

const memory = (initial = {}) => {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
  };
};

test("settings: one player, automatic way of playing, nothing chosen by default", () => {
  assert.deepEqual(DEFAULT_SETTINGS, { version: SETTINGS_VERSION, lang: null, players: 1, names: [], play: "auto", screen: null });
});

test("settings: the very first visit is told apart, then the saved object is read back", () => {
  const store = memory();
  assert.deepEqual(loadSettings(store), { settings: { ...DEFAULT_SETTINGS }, firstVisit: true });
  const saved = saveSettings({ lang: "de", players: 3, names: ["Lune", "", "Soleil"], play: "keys", screen: "right" }, store);
  assert.deepEqual(saved, { version: 1, lang: "de", players: 3, names: ["Lune", "", "Soleil"], play: "keys", screen: "right" });
  assert.deepEqual(JSON.parse(store.getItem(SETTINGS_KEY)), saved);
  assert.deepEqual(loadSettings(store), { settings: saved, firstVisit: false });
});

test("settings: the keys of before are moved into one object, once", () => {
  const store = memory({
    "savant-fou:players": JSON.stringify(["Lune", "", "Soleil #1"]),
    "savant-fou:lang": "en",
    "savant-fou:screen": "right",
    "savant-fou:record": "6",
  });
  const { settings, firstVisit } = loadSettings(store);
  assert.equal(firstVisit, false);
  assert.deepEqual(settings, { version: 1, lang: "en", players: 3, names: ["Lune", "", "Soleil"], play: "auto", screen: "right" });
  for (const key of ["savant-fou:players", "savant-fou:lang", "savant-fou:screen"]) assert.equal(store.getItem(key), null, key);
  assert.equal(store.getItem("savant-fou:record"), "6", "the game's own keys stay");
  // An old list without any name: its number of players only.
  const unnamed = memory({ "savant-fou:players": JSON.stringify(["", "", "", "", ""]) });
  assert.deepEqual(loadSettings(unnamed).settings, { ...DEFAULT_SETTINGS, players: 5 });
  // Only the language: one player.
  assert.deepEqual(loadSettings(memory({ "savant-fou:lang": "pt" })).settings, { ...DEFAULT_SETTINGS, lang: "pt" });
});

test("settings: anything odd is cleaned; a browser that cannot store is not asked at every visit", () => {
  assert.equal(normalizeSettings(null), null);
  assert.equal(normalizeSettings([1]), null);
  assert.deepEqual(normalizeSettings({ lang: "Klingon", players: 40, names: ["a"], play: "telepathy", screen: "up" }), {
    version: 1, lang: null, players: 12, names: ["a", "", "", "", "", "", "", "", "", "", "", ""], play: "auto", screen: null,
  });
  assert.equal(normalizeSettings({ players: 0 }).players, 1);
  assert.deepEqual(normalizeSettings({ players: 2, names: ["", "  "] }).names, [], "empty names are no names");
  assert.deepEqual(normalizeSettings({ players: 2, names: ["Lune", "Soleil", "Étoile"] }).names, ["Lune", "Soleil"]);
  const broken = memory({ [SETTINGS_KEY]: "not json" });
  assert.deepEqual(loadSettings(broken), { settings: { ...DEFAULT_SETTINGS }, firstVisit: true });
  const blocked = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); } };
  assert.deepEqual(loadSettings(blocked), { settings: { ...DEFAULT_SETTINGS }, firstVisit: false });
  assert.equal(saveSettings({ players: 2 }, blocked), null);
  assert.deepEqual(loadSettings(null).firstVisit, false);
});

test("settings: forgetting the players removes the names only", () => {
  const store = memory();
  saveSettings({ lang: "es", players: 2, names: ["Lune", "Soleil"], play: "voice" }, store);
  forgetNames(store);
  assert.deepEqual(loadSettings(store).settings, { version: 1, lang: "es", players: 2, names: [], play: "voice", screen: null });
});

test("settings: ?lang, ?enfants and ?screen override them for this address only", () => {
  const saved = { ...DEFAULT_SETTINGS, lang: "fr", players: 2, names: ["Lune", "Soleil"], screen: "left" };
  assert.deepEqual(sessionSettings(saved, "", ["fr", "de"]), saved);
  const session = sessionSettings(saved, "?lang=de&enfants=3&screen=right", ["fr", "de"]);
  assert.deepEqual(session, { ...saved, lang: "de", players: 3, names: ["Lune", "Soleil", ""], screen: "right" });
  assert.deepEqual(sessionSettings(saved, "?lang=xx&enfants=99&screen=up", ["fr", "de"]), saved);
});

test("settings: the language is the asked one, the chosen one, the server's, then the first", () => {
  const langs = ["de", "en", "fr"];
  assert.equal(pickLanguage({ asked: "en", chosen: "de", server: "fr", langs }), "en");
  assert.equal(pickLanguage({ chosen: "de", server: "fr", langs }), "de");
  assert.equal(pickLanguage({ chosen: "pt", server: "fr", langs }), "fr");
  assert.equal(pickLanguage({ langs }), "de");
  assert.equal(pickLanguage({ server: "fr", langs: [] }), "fr");
});

test("playMode: voice only when the robot can listen; auto is voice for one or two players", () => {
  assert.equal(playMode({ play: "auto", players: 1, canListen: true }), "voice");
  assert.equal(playMode({ play: "auto", players: 2, canListen: true }), "voice");
  assert.equal(playMode({ play: "auto", players: 3, canListen: true }), "keys");
  assert.equal(playMode({ play: "voice", players: 8, canListen: true }), "voice");
  assert.equal(playMode({ play: "keys", players: 1, canListen: true }), "keys");
  for (const play of ["auto", "voice", "keys"]) assert.equal(playMode({ play, players: 1, canListen: false }), "keys", play);
  assert.equal(playMode(), "keys");
});
