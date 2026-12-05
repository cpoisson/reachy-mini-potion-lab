// The players: how many, and a name or nickname for each. Kept in this browser only
// (localStorage): nothing is sent to the server, nothing can end up in the repository.

const KEY = 'savant-fou:players';
export const MAX_PLAYERS = 12;
const MAX_NAME = 20;

/** A clean list of 1 to 12 names; an empty name means « Assistant n ». Null when the list is unusable. */
export function normalizePlayers(list) {
  if (!Array.isArray(list) || list.length < 1) return null;
  return list.slice(0, MAX_PLAYERS).map((name) => String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME).trim());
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

export const playersPanelOpen = () => Boolean(document.querySelector('.players-panel'));

/**
 * Opens the panel over the page. Resolves with the new list when validated (Entrée or the
 * button), or null when cancelled (Échap or the button).
 */
export function openPlayersPanel(current) {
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
  row.append(el('span', 'players-label', 'Combien de joueurs ?'), minus, count, plus);
  const actions = el('div', 'players-actions');
  const cancel = el('button', 'players-btn', 'Annuler (Échap)');
  cancel.type = 'button';
  const ok = el('button', 'players-btn players-btn--ok', 'Valider (Entrée)');
  ok.type = 'submit';
  actions.append(cancel, ok);
  box.append(
    el('h2', 'players-title', 'Les joueurs'),
    row,
    list,
    el('p', 'players-note', 'Un nom ou un pseudo par joueur, ou rien. Ils restent sur cet ordinateur.'),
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
      input.placeholder = `Assistant ${i + 1}`;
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
      close(normalizePlayers(read()));
    });
    cancel.addEventListener('click', () => close(null));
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
