// The players: how many, and a name or nickname for each. Kept in this browser (localStorage), never
// in the repository. With the Docteur voice the names are sent to the robot and, through it, to its
// cloud voice service: in the persona (inside the Reachy Mini app) and in the lines that call a child.

const KEY = 'savant-fou:players';
export const MAX_PLAYERS = 12;
const MAX_NAME = 20;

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

export function loadPlayers(storage = globalThis.localStorage) {
  try {
    return normalizePlayers(JSON.parse(storage.getItem(KEY)));
  } catch {
    return null;
  }
}

export function savePlayers(list, storage = globalThis.localStorage) {
  const clean = normalizePlayers(list);
  try {
    if (clean) storage.setItem(KEY, JSON.stringify(clean));
    else storage.removeItem(KEY);
  } catch {
    // Private browsing or a full store: the players are simply not kept.
  }
  return clean;
}

/** Forgets the players kept in this browser. */
export function forgetPlayers(storage = globalThis.localStorage) {
  try {
    storage.removeItem(KEY);
  } catch {
    // Nothing kept, nothing to forget.
  }
}

export const playersPanelOpen = () => Boolean(document.querySelector('.players-panel'));

/**
 * Opens the panel over the page. Resolves with `{ players, lang }` when validated (Entrée or the
 * button), `{ forget: true }` when the players are to be forgotten (the button), or null when
 * cancelled (Échap or the button). `texts`: the pack's screen texts;
 * with more than one language in `langs`, the panel also offers the language (`lang`: the current one).
 */
export function openPlayersPanel(current, { texts = {}, langs = [], lang = null } = {}) {
  let names = resizePlayers(normalizePlayers(current) ?? [], current?.length || 5);
  const el = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  };
  const panel = el('div', 'players-panel');
  const box = el('form', 'players-box');
  const count = el('output', 'players-count');
  const list = el('div', 'players-list');
  const minus = el('button', 'players-step', '−');
  const plus = el('button', 'players-step', '+');
  minus.type = plus.type = 'button';
  const row = el('div', 'players-row');
  row.append(el('span', 'players-label', texts.playersCount), minus, count, plus);
  // The language, only when there is a choice: the page starts again in it.
  const language = el('select', 'players-lang');
  for (const code of langs) {
    const option = el('option', null, code.toUpperCase());
    option.value = code;
    option.selected = code === lang;
    language.append(option);
  }
  const languageRow = el('label', 'players-row');
  languageRow.append(el('span', 'players-label', texts.language), language);
  const actions = el('div', 'players-actions');
  const forget = el('button', 'players-btn players-btn--forget', texts.playersForget);
  forget.type = 'button';
  const cancel = el('button', 'players-btn', texts.cancel);
  cancel.type = 'button';
  const ok = el('button', 'players-btn players-btn--ok', texts.ok);
  ok.type = 'submit';
  actions.append(forget, cancel, ok);
  box.append(
    el('h2', 'players-title', texts.playersTitle),
    row,
    list,
    el('p', 'players-note', texts.playersNote),
    ...(langs.length > 1 ? [languageRow] : []),
    actions,
  );
  panel.append(box);

  const read = () => [...list.querySelectorAll('input')].map((input) => input.value);
  function render() {
    count.textContent = String(names.length);
    list.replaceChildren(...names.map((name, i) => {
      const input = el('input', 'players-name');
      input.type = 'text';
      input.maxLength = MAX_NAME;
      input.value = name;
      input.placeholder = `${texts.assistant ?? ''} ${i + 1}`.trim();
      input.autocomplete = 'off';
      input.spellcheck = false;
      return input;
    }));
  }
  const resize = (delta) => {
    names = resizePlayers(read(), names.length + delta);
    render();
  };
  minus.addEventListener('click', () => resize(-1));
  plus.addEventListener('click', () => resize(1));
  render();

  return new Promise((resolve) => {
    const close = (result) => {
      panel.remove();
      resolve(result);
    };
    box.addEventListener('submit', (event) => {
      event.preventDefault();
      close({ players: normalizePlayers(read()), lang: language.value || lang });
    });
    cancel.addEventListener('click', () => close(null));
    forget.addEventListener('click', () => close({ forget: true }));
    panel.addEventListener('keydown', (event) => {
      event.stopPropagation(); // typing a name must not pour a potion or start the game
      if (event.key === 'Escape') {
        event.preventDefault();
        close(null);
      }
    });
    document.body.append(panel);
    list.querySelector('input')?.focus();
  });
}
