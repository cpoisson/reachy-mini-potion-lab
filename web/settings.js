// The settings of this browser: the language, the players (how many, and a name for each if wanted),
// the way of playing and the side of the screen. One object in localStorage, `savant-fou:settings`,
// with a version number; never in the repository. No DOM here: web/settings-screen.js is the screen.
// With the Docteur voice the names are sent to the robot and, through it, to its cloud voice service.

import { normalizePlayers, resizePlayers, MAX_PLAYERS } from './players.js';

export const SETTINGS_KEY = 'savant-fou:settings';
export const SETTINGS_VERSION = 1;
// Before the settings screen: one key each (players: a JSON list of names; lang and screen: plain text).
const OLD_KEYS = { players: 'savant-fou:players', lang: 'savant-fou:lang', screen: 'savant-fou:screen' };

export const PLAYS = ['auto', 'voice', 'keys'];
export const SIDES = ['left', 'right'];

/**
 * `play`: "auto" (voice for one or two players, keys for more), "voice" or "keys". `screen`: the
 * robot's "left" or "right", or null when never chosen (then the server's SCREEN_SIDE, else left).
 * `lang`: null when never chosen (then the server's or the app's). `names`: empty, or one per player.
 */
export const DEFAULT_SETTINGS = Object.freeze({ version: SETTINGS_VERSION, lang: null, players: 1, names: [], play: 'auto', screen: null });

const clampPlayers = (n, fallback = 1) => {
  const v = Math.floor(Number(n));
  return Number.isFinite(v) && v >= 1 ? Math.min(MAX_PLAYERS, v) : fallback;
};

/** A clean settings object from anything (a stored one, the screen's answer); null when unusable. */
export function normalizeSettings(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const players = clampPlayers(raw.players, DEFAULT_SETTINGS.players);
  // Names are cleaned (web/players.js); a list of empty names is no names at all.
  const clean = normalizePlayers(raw.names) ?? [];
  const names = clean.some(Boolean) ? resizePlayers(clean, players) : [];
  return {
    version: SETTINGS_VERSION,
    lang: typeof raw.lang === 'string' && /^[a-z]{2}$/.test(raw.lang) ? raw.lang : null,
    players,
    names,
    play: PLAYS.includes(raw.play) ? raw.play : 'auto',
    screen: SIDES.includes(raw.screen) ? raw.screen : null,
  };
}

// The keys of before, read once into one object; null when there are none.
function readOldKeys(storage) {
  const found = Object.fromEntries(Object.entries(OLD_KEYS).map(([name, key]) => [name, storage.getItem(key)]));
  if (Object.values(found).every((value) => value == null)) return null;
  let list = null;
  try {
    list = normalizePlayers(JSON.parse(found.players));
  } catch {
    // An unreadable list: no players.
  }
  return normalizeSettings({
    lang: found.lang,
    players: list?.length ?? DEFAULT_SETTINGS.players,
    names: list ?? [],
    screen: found.screen,
  });
}

/**
 * The stored settings. `firstVisit` is true when nothing at all is stored (the settings screen then
 * opens by itself once). The keys of before (`savant-fou:players`, `:lang`, `:screen`) are moved into
 * the new object the first time, then removed. A browser that cannot store is never a first visit.
 */
export function loadSettings(storage = globalThis.localStorage) {
  try {
    const raw = storage.getItem(SETTINGS_KEY);
    if (raw != null) {
      let parsed = null;
      try {
        parsed = JSON.parse(raw);
      } catch {
        // Unreadable: as if nothing was stored.
      }
      const settings = normalizeSettings(parsed);
      if (settings) return { settings, firstVisit: false };
    }
    const migrated = readOldKeys(storage);
    if (migrated) {
      storage.setItem(SETTINGS_KEY, JSON.stringify(migrated));
      for (const key of Object.values(OLD_KEYS)) storage.removeItem(key);
      return { settings: migrated, firstVisit: false };
    }
    return { settings: { ...DEFAULT_SETTINGS, names: [] }, firstVisit: true };
  } catch {
    // Private browsing or no storage: the defaults, without asking at every visit.
    return { settings: { ...DEFAULT_SETTINGS, names: [] }, firstVisit: false };
  }
}

/** Saves the settings (cleaned first). Returns the saved object, or null when nothing could be saved. */
export function saveSettings(settings, storage = globalThis.localStorage) {
  const clean = normalizeSettings(settings);
  if (!clean) return null;
  try {
    storage.setItem(SETTINGS_KEY, JSON.stringify(clean));
    return clean;
  } catch {
    return null; // private browsing or a full store
  }
}

/** Forgets the names kept in this browser; the rest of the settings stays. */
export function forgetNames(storage = globalThis.localStorage) {
  const { settings } = loadSettings(storage);
  return saveSettings({ ...settings, names: [] }, storage);
}

/**
 * The settings of this page: the stored ones, overridden for this address only by `?lang=xx` (one of
 * `langs`), `?enfants=N` (1 to 12) and `?screen=left|right`. Nothing of the address is stored.
 */
export function sessionSettings(settings, search = '', langs = []) {
  const params = new URLSearchParams(search);
  const lang = params.get('lang');
  const enfants = Number(params.get('enfants'));
  const screen = params.get('screen');
  const players = enfants >= 1 && enfants <= MAX_PLAYERS ? Math.floor(enfants) : settings.players;
  return {
    ...settings,
    lang: lang && langs.includes(lang) ? lang : settings.lang,
    players,
    names: settings.names.length ? resizePlayers(settings.names, players) : [],
    screen: SIDES.includes(screen) ? screen : settings.screen,
  };
}

/** The language of the page: the asked one, else the chosen one, else the server's, else the first. */
export function pickLanguage({ asked = null, chosen = null, server = null, langs = [] }) {
  const list = langs.length ? langs : [server ?? 'fr'];
  return [asked, chosen, server].find((lang) => lang && list.includes(lang)) ?? list[0];
}

/**
 * How the children play: "voice" (the child speaks to the Docteur, who chooses the game and pours
 * for him; the child shakes with the space bar) or "keys" (the children press the keys; the Docteur
 * listens only in Invention, or while `p` is held). `play` is the setting ("auto":
 * voice for one or two players, keys for three or more); `canListen`: the robot can hear a child
 * (the Docteur voice, `io.listen`). Without it, always keys.
 */
export function playMode({ play = 'auto', players = 1, canListen = false } = {}) {
  if (!canListen) return 'keys';
  if (play === 'voice' || play === 'keys') return play;
  return players <= 2 ? 'voice' : 'keys';
}
