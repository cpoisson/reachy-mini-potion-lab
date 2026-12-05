// The settings screen, over the title screen: language, players, way of playing, side of the screen.
// Opened by the gear button of the title screen or by SETTINGS_KEY. The mouse and the keyboard both
// work: Tab moves, the arrows move inside a row of choices, Entrée validates, Échap cancels.
// It only answers what was chosen; web/main.js saves it (web/settings.js) and reloads the page.

import { MAX_PLAYERS, MAX_NAME, normalizePlayers, resizePlayers } from './players.js';
import { playMode } from './settings.js';

/** The key that opens the settings on the title screen: the same in every language, never a potion key. */
export const SETTINGS_KEY_NAME = 'Tab';

export const settingsOpen = () => Boolean(document.querySelector('.settings-panel'));

/** A gear, drawn in the current text colour. */
export function gearIcon() {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('gear');
  svg.innerHTML =
    '<circle cx="12" cy="12" r="7.2" fill="none" stroke="currentColor" stroke-width="3.6" stroke-dasharray="2.83 2.83"/>' +
    '<circle cx="12" cy="12" r="6" fill="none" stroke="currentColor" stroke-width="2.4"/>' +
    '<circle cx="12" cy="12" r="2" fill="currentColor"/>';
  return svg;
}

const el = (tag, cls, text) => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  return node;
};

let uid = 0;

/**
 * Opens the screen. `current`: the settings in use ({ lang, players, names, play, screen }).
 * `texts`: the pack's screen texts. `langs`: [{ code, name }]. `canListen`: the robot can hear a child
 * (else « À la voix » is greyed). `showScreen`: the Docteur voice is in use (else no screen row).
 * `screenSide`: the side in use when `current.screen` is null.
 * Resolves with `{ settings }` (Valider), `{ forget: true }` (Oublier les joueurs) or null (Annuler, Échap).
 */
export function openSettings(current, { texts = {}, langs = [], canListen = false, showScreen = false, screenSide = 'left' } = {}) {
  const id = `settings-${++uid}`;
  let players = Math.min(MAX_PLAYERS, Math.max(1, current.players || 1));
  let names = resizePlayers(current.names ?? [], players);

  const panel = el('div', 'settings-panel');
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  panel.setAttribute('aria-labelledby', `${id}-title`);
  const box = el('form', 'settings-box');
  box.noValidate = true;
  const title = el('h2', 'settings-title');
  title.id = `${id}-title`;
  title.append(gearIcon(), texts.settings ?? '');

  // A row: its name on the left, its controls on the right.
  const row = (label, ...content) => {
    const section = el('section', 'settings-row');
    const name = el('h3', 'settings-label', label);
    name.id = `${id}-${++uid}`;
    const body = el('div', 'settings-body');
    body.setAttribute('role', 'group');
    body.setAttribute('aria-labelledby', name.id);
    body.append(...content);
    section.append(name, body);
    return section;
  };
  // A row of big choices: radio buttons drawn as tiles.
  const choices = (name, options, selected, cls = '') => {
    const group = el('div', `settings-choices ${cls}`.trim());
    for (const option of options) {
      const tile = el('label', 'settings-choice');
      const input = el('input');
      input.type = 'radio';
      input.name = `${id}-${name}`;
      input.value = option.value;
      input.checked = option.value === selected;
      input.disabled = Boolean(option.disabled);
      const words = el('span', 'settings-choice-text');
      words.append(el('b', 'settings-choice-name', option.label));
      if (option.hint != null) {
        const hint = el('span', 'settings-choice-hint', option.hint);
        words.append(hint);
        option.hintEl = hint;
      }
      tile.append(input, words);
      group.append(tile);
    }
    return group;
  };
  const chosen = (name) => box.querySelector(`input[name="${id}-${name}"]:checked`)?.value ?? null;

  // 1. Language: each one named in its own language.
  const langChoices = choices('lang', langs.map((l) => ({ value: l.code, label: l.name })), current.lang, 'settings-choices--lang');

  // 2. Players: how many, then the names, folded away.
  const count = el('output', 'settings-count');
  const minus = el('button', 'settings-step', '−');
  const plus = el('button', 'settings-step', '+');
  minus.type = plus.type = 'button';
  minus.setAttribute('aria-label', '−');
  plus.setAttribute('aria-label', '+');
  const stepper = el('div', 'settings-stepper');
  stepper.append(minus, count, plus);
  const toggle = el('label', 'settings-switch');
  const toggleBox = el('input');
  toggleBox.type = 'checkbox';
  toggleBox.checked = names.some(Boolean);
  toggle.append(toggleBox, el('span', 'settings-switch-track'), el('span', null, texts.playersNames ?? ''));
  const top = el('div', 'settings-players');
  top.append(stepper, toggle);
  const list = el('div', 'settings-names');
  const forget = el('button', 'settings-btn settings-btn--forget', texts.playersForget);
  forget.type = 'button';
  const namesBox = el('div', 'settings-names-box');
  namesBox.append(list, el('p', 'settings-note', texts.playersNote), forget);

  // 3. Way of playing: automatic, by voice, by keys. By voice only when the robot can hear.
  const modeLabel = (mode) => (mode === 'voice' ? texts.playVoice : texts.playKeys);
  const play = canListen ? current.play : current.play === 'voice' ? 'auto' : current.play;
  const playOptions = [
    { value: 'auto', label: texts.playAuto, hint: '' },
    { value: 'voice', label: texts.playVoice, hint: texts.playVoiceHint, disabled: !canListen },
    { value: 'keys', label: texts.playKeys, hint: texts.playKeysHint },
  ];
  const playChoices = choices('play', playOptions, play, 'settings-choices--play');
  // A « voice » chosen elsewhere stays chosen until another choice is made here.
  let playTouched = false;
  playChoices.addEventListener('change', () => { playTouched = true; });
  const autoHint = playOptions[0].hintEl;
  const playNote = canListen ? null : el('p', 'settings-note', texts.playNoVoice);

  // 4. Side of the screen, only with the Docteur voice (he turns his head towards it).
  const screenChoices = showScreen
    ? choices('screen', [
        { value: 'left', label: texts.screenLeft },
        { value: 'right', label: texts.screenRight },
      ], current.screen ?? screenSide)
    : null;

  const actions = el('div', 'settings-actions');
  const cancel = el('button', 'settings-btn', texts.cancel);
  cancel.type = 'button';
  const ok = el('button', 'settings-btn settings-btn--ok', texts.ok);
  ok.type = 'submit';
  actions.append(cancel, ok);

  box.append(
    title,
    ...(langs.length > 1 ? [row(texts.language, langChoices)] : []),
    row(texts.players, top, namesBox),
    row(texts.play, playChoices, ...(playNote ? [playNote] : [])),
    ...(screenChoices ? [row(texts.screenSide, screenChoices)] : []),
    actions,
  );
  panel.append(box);

  const read = () => [...list.querySelectorAll('input')].map((input) => input.value);
  function render() {
    count.value = String(players);
    count.textContent = String(players);
    minus.disabled = players <= 1;
    plus.disabled = players >= MAX_PLAYERS;
    namesBox.hidden = !toggleBox.checked;
    list.replaceChildren(...names.map((name, i) => {
      const input = el('input', 'settings-name');
      input.type = 'text';
      input.maxLength = MAX_NAME;
      input.value = name;
      input.placeholder = `${texts.assistant ?? ''} ${i + 1}`.trim();
      input.setAttribute('aria-label', input.placeholder);
      input.autocomplete = 'off';
      input.spellcheck = false;
      return input;
    }));
    autoHint.textContent = `${texts.playAutoHint ?? ''} ${modeLabel(playMode({ play: 'auto', players, canListen }))}`.trim();
  }
  const resize = (delta) => {
    names = resizePlayers(read(), players + delta);
    players = names.length;
    render();
  };
  minus.addEventListener('click', () => resize(-1));
  plus.addEventListener('click', () => resize(1));
  toggleBox.addEventListener('change', () => {
    names = resizePlayers(read(), players);
    render();
    if (toggleBox.checked) list.querySelector('input')?.focus();
  });
  render();

  return new Promise((resolve) => {
    const before = document.activeElement;
    const close = (result) => {
      panel.remove();
      before?.focus?.();
      resolve(result);
    };
    box.addEventListener('submit', (event) => {
      event.preventDefault();
      const typed = toggleBox.checked ? normalizePlayers(read()) ?? [] : [];
      close({
        settings: {
          lang: chosen('lang') ?? current.lang,
          players,
          names: typed,
          play: playTouched ? chosen('play') ?? current.play : current.play,
          screen: screenChoices ? chosen('screen') : current.screen,
        },
      });
    });
    cancel.addEventListener('click', () => close(null));
    forget.addEventListener('click', () => close({ forget: true }));
    panel.addEventListener('keydown', (event) => {
      event.stopPropagation(); // typing a name must not pour a potion or start the game
      if (event.key === 'Escape') {
        event.preventDefault();
        close(null);
      } else if (event.key === 'Enter' && event.target instanceof HTMLInputElement) {
        // On a choice, the switch or a name: Entrée validates. On a button, it presses that button.
        event.preventDefault();
        box.requestSubmit();
      } else if (event.key === 'Tab') {
        // Tab stays inside the screen.
        const focusable = [...box.querySelectorAll('button, input')].filter(
          (node) => !node.disabled && node.offsetParent !== null && (node.type !== 'radio' || node.checked || !box.querySelector(`input[name="${node.name}"]:checked`)),
        );
        const first = focusable[0];
        const last = focusable.at(-1);
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    });
    document.body.append(panel);
    (box.querySelector('input:checked') ?? ok).focus();
  });
}
