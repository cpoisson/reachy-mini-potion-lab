// Assembles the lab (web/ui), the game engine (web/engine) and the robot
// client. See docs/specs/contract.md.
import { createLab } from './ui/lab.js';
import { runGame } from './engine/game.js';
import { numberWords } from './engine/words.js';
import { loadContent } from './content.js';
import { nextTitleEvent, pickExperiment, playExperiment } from './title.js';
import { loadPlayers, savePlayers, forgetPlayers, openPlayersPanel, playersPanelOpen } from './players.js';
import * as apiRobot from './robot-client.js';
import { chooseRobot } from './robot-mode.js';

// The robot client: web/robot-client.js with the Node server, web/robot-rpc.js inside the Reachy
// Mini app (web/robot-mode.js decides, at page start).
let robot = apiRobot;

const STORE_PREFIX = 'savant-fou:';
const LANG_KEY = `${STORE_PREFIX}lang`;

// The language of the game: `?lang=xx` in the address (then remembered in this browser), else the
// one remembered, else the server's (GAME_LANG). Only a language the server has a pack for.
function chooseLanguage(config) {
  const langs = Array.isArray(config.langs) && config.langs.length ? config.langs : [config.lang ?? 'fr'];
  const asked = new URLSearchParams(location.search).get('lang');
  let remembered = null;
  try {
    if (asked && langs.includes(asked)) localStorage.setItem(LANG_KEY, asked);
    remembered = localStorage.getItem(LANG_KEY);
  } catch {
    // Private browsing: the language is simply not remembered.
  }
  return [asked, remembered, config.lang].find((lang) => lang && langs.includes(lang)) ?? langs[0];
}

// Fills `{name}` placeholders of a pack text.
const fillText = (template, vars) => String(template ?? '').replace(/\{(\w+)\}/g, (m, key) => (vars[key] != null ? String(vars[key]) : m));

// Every sentence the game can say without a placeholder, so the server can
// synthesise them before the children arrive.
function knownTexts(content) {
  const texts = [];
  for (const category of Object.values(content.lines)) texts.push(...(category.variants ?? []));
  for (const reaction of content.reactions) texts.push(...(reaction.lines ?? []));
  for (const recipe of content.recipes) texts.push(recipe.intro);
  const fill = (category, key, numbers) =>
    (content.lines[category]?.variants ?? []).flatMap((variant) =>
      numbers.map((n) => variant.replaceAll(`{${key}}`, numberWords(n, content.numbers))),
    );
  const upTo = (first, last) => Array.from({ length: last - first + 1 }, (_, i) => first + i);
  texts.push(...fill('turn', 'numero', upTo(1, content.settings.players)));
  texts.push(...fill('memory_record', 'record', upTo(2, 10)));
  // The doubt of each Piège recipe: its last step or its forbidden potion.
  const spoken = new Map(content.potions.map((p) => [p.id, p.spoken]));
  for (const recipe of content.recipes.filter((r) => r.forbidden?.length)) {
    const [premiere, seconde] = [recipe.steps.at(-1), recipe.forbidden[0]].map((id) => spoken.get(id) ?? id);
    for (const variant of content.lines.piege_doubt?.variants ?? []) {
      texts.push(variant.replaceAll('{premiere}', premiere).replaceAll('{seconde}', seconde));
    }
  }
  return texts.filter((t) => typeof t === 'string' && t && !t.includes('{'));
}

const escapeRe = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Finds what a line of the game is about, so the Docteur voice can be told the
// situation instead of being handed words to read (see server/docteur.js).
function createDescriber(content) {
  const page = content.docteur.page ?? {};
  const exact = new Map();
  const patterns = [];
  const spoken = new Map(content.potions.map((p) => [p.id, p.spoken]));
  for (const [category, entry] of Object.entries(content.lines)) {
    for (const variant of entry.variants ?? []) {
      if (!variant.includes('{')) exact.set(variant, { category });
      else patterns.push([new RegExp(`^${variant.split(/\{\w+\}/).map(escapeRe).join('(.+)')}$`), { category }]);
    }
  }
  for (const recipe of content.recipes) {
    // A Piège recipe: he is sure of every potion but the last, which he will ask about later.
    const trap = (recipe.forbidden ?? []).length > 0;
    const steps = (trap ? recipe.steps.slice(0, -1) : recipe.steps).map((id) => spoken.get(id) ?? id).join(page.then);
    exact.set(recipe.intro, {
      category: 'intro',
      detail: `${fillText(page.recipe, { potions: steps })}${trap ? `. ${page.recipeTrap}` : ''}`,
    });
  }
  for (const reaction of content.reactions) {
    for (const line of reaction.lines ?? []) {
      exact.set(line, { category: 'reaction', detail: fillText(page.result, { nom: reaction.name }) });
    }
  }
  return (text) => {
    if (exact.has(text)) return exact.get(text);
    for (const [re, meta] of patterns) {
      const found = re.exec(text);
      if (!found) continue;
      // The two colours he hesitates between, to be said exactly.
      if (meta.category === 'piege_doubt') return { ...meta, detail: fillText(page.doubt, { premiere: found[1], seconde: found[2] }) };
      return meta;
    }
    return {};
  };
}

// Keyboard → engine inputs. A key pressed while nobody is waiting is dropped,
// not queued: children mash keys during speech and animations. Escape is the
// exception: it is kept and it cuts the current speech.
function createInputs(potions, { talkKey = null } = {}) {
  const byKey = new Map(potions.map((p) => [p.key, p.id]));
  let waiter = null;
  let pendingMenu = false;

  function toInput(event) {
    if (event.key === 'Escape') return { type: 'menu' };
    if (event.key === 'Enter') return { type: 'next' };
    if (event.key === ' ' || event.code === 'Space') return { type: 'shake' };
    if (/^[1-9]$/.test(event.key)) return { type: 'mode', key: event.key };
    const potionId = byKey.get(event.key.toLowerCase());
    return potionId ? { type: 'potion', potionId } : null;
  }

  // Push-to-talk: the robot's microphone is open only while the key is held.
  if (talkKey) {
    let talking = false;
    const setTalking = (on) => {
      if (talking === on) return;
      talking = on;
      robot.mic(on);
    };
    window.addEventListener('keydown', (event) => {
      if (event.key.toLowerCase() === talkKey) setTalking(true);
    });
    window.addEventListener('keyup', (event) => {
      if (event.key.toLowerCase() === talkKey) setTalking(false);
    });
    window.addEventListener('blur', () => setTalking(false));
  }

  window.addEventListener('keydown', (event) => {
    if (event.repeat || event.metaKey || event.ctrlKey || event.altKey || playersPanelOpen()) return;
    if (talkKey && event.key.toLowerCase() === talkKey) return event.preventDefault();
    const input = toInput(event);
    if (!input) return;
    event.preventDefault();
    if (waiter) {
      const resolve = waiter;
      waiter = null;
      resolve(input);
    } else if (input.type === 'menu') {
      pendingMenu = true;
      robot.stop().catch(() => {});
    }
  });

  return function nextInput({ timeoutMs } = {}) {
    if (pendingMenu) {
      pendingMenu = false;
      return Promise.resolve({ type: 'menu' });
    }
    // The engine drains with timeoutMs 0 before each real wait: nothing is
    // ever buffered here, so there is nothing to hand over.
    if (timeoutMs === 0) return Promise.resolve(null);
    return new Promise((resolve) => {
      let timer = null;
      waiter = (input) => {
        clearTimeout(timer);
        resolve(input);
      };
      if (timeoutMs != null) {
        timer = setTimeout(() => {
          waiter = null;
          resolve(null);
        }, timeoutMs);
      }
    });
  };
}

const store = {
  get(key) {
    try {
      const raw = localStorage.getItem(STORE_PREFIX + key);
      return raw == null ? undefined : JSON.parse(raw);
    } catch {
      return undefined;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(STORE_PREFIX + key, JSON.stringify(value));
    } catch {
      // Private browsing or a full store: the game goes on without saving.
    }
  },
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Title screen: the Docteur introduces himself and rambles until the space bar
// is pressed. One event at a time, with a long silence after each: a short line,
// a small gesture or glance, or now and then an experiment of his own in the lab
// (web/title.js), which he may comment on. The key cuts everything at once.
async function titleScreen({ lab, lines, reactions, potionIds, spoken, describe, docteur, look, players, screen, page, languages }) {
  lab.showTitle?.(true);
  // The only other key of the title screen opens the players panel (number and names, and the
  // language): J in French, the pack's `playersKey`. Potion keys do nothing here, so it may be one.
  const panelKey = String(screen.playersKey ?? '').toLowerCase();
  const hint = document.createElement('div');
  hint.className = 'title-hint';
  const keycap = document.createElement('span');
  keycap.className = 'keycap';
  keycap.textContent = panelKey.toUpperCase();
  hint.append(keycap, ` ${screen.players ?? ''}`);
  document.body.append(hint);
  // The languages, always visible and clickable: the page starts again in the chosen one.
  const langBar = document.createElement('div');
  langBar.className = 'title-langs';
  if (languages.langs.length > 1) {
    for (const code of languages.langs) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = code.toUpperCase();
      if (code === languages.lang) button.setAttribute('aria-current', 'true');
      button.addEventListener('click', () => {
        if (code === languages.lang) return;
        const url = new URL(location.href);
        url.searchParams.set('lang', code);
        location.assign(url);
      });
      langBar.append(button);
    }
    document.body.append(langBar);
  }
  let started = false;
  let stopped = Promise.resolve();
  const pressed = new Promise((resolve) => {
    const onKey = async (event) => {
      if (event.repeat || playersPanelOpen()) return;
      if (panelKey && event.key.toLowerCase() === panelKey && !event.metaKey && !event.ctrlKey && !event.altKey) {
        event.preventDefault();
        robot.stop().catch(() => {});
        const next = await openPlayersPanel(players(), { texts: screen, ...languages });
        if (!next) return;
        // Forgotten: the page starts again without them, on this title screen.
        if (next.forget) {
          forgetPlayers();
          location.reload();
          return;
        }
        // Another language: the page starts again in it (?lang=, remembered in this browser).
        if (next.lang && next.lang !== languages.lang) {
          savePlayers(next.players);
          const url = new URL(location.href);
          url.searchParams.set('lang', next.lang);
          location.assign(url);
          return;
        }
        // New players: the page starts again with them, on this title screen.
        if (savePlayers(next.players)) location.reload();
        return;
      }
      if (event.code !== 'Space') return;
      event.preventDefault();
      window.removeEventListener('keydown', onKey);
      hint.remove();
      langBar.remove();
      started = true;
      stopped = robot.stop().catch(() => {});
      resolve();
    };
    window.addEventListener('keydown', onKey);
  });
  const until = (promise) => Promise.race([pressed, promise]);
  const wait = (ms) => until(sleep(ms));
  // His head faces the children, except for a glance at the screen or a turn away from an explosion.
  let facing = 'front';
  const turn = (where) => {
    if (started || where === facing) return;
    facing = where;
    look(where);
  };
  const picker = (variants) => {
    let last = -1;
    return () => {
      if (!variants.length) return null;
      let pick = Math.floor(Math.random() * variants.length);
      if (pick === last) pick = (pick + 1) % variants.length;
      last = pick;
      return variants[pick];
    };
  };
  const nextLine = picker(lines.title?.variants ?? lines.welcome?.variants ?? []);
  const nextComment = picker(lines.title_experiment?.variants ?? []);
  const nextMix = picker(lines.title_mix?.variants ?? []);
  const say = async (text, meta) => {
    if (!docteur) lab.setSubtitle(text);
    await robot.say(text, meta).catch(() => {});
    if (!docteur) lab.setSubtitle(null);
  };
  const QUIET_MOVES = ['thoughtful1', 'curious1', 'boredom1', 'impatient1', 'screen'];
  const events = {
    async line() {
      const text = nextLine();
      if (text) await say(text, describe(text));
    },
    async gesture() {
      const move = QUIET_MOVES[Math.floor(Math.random() * QUIET_MOVES.length)];
      if (move !== 'screen') {
        robot.emote(move);
        return;
      }
      turn('screen');
      await wait(3000);
      turn('front');
    },
    async experiment() {
      const experiment = pickExperiment(reactions, potionIds);
      if (!experiment) return;
      // He says what he is mixing while the first bottle rises, as if he poured it himself.
      const mix = nextMix();
      const poured = experiment.pour.map((id) => spoken.get(id) ?? id).join(page.then);
      const announced = mix ? say(mix, { ...describe(mix), detail: fillText(page.pouring, { potions: poured }) }) : Promise.resolve();
      await wait(1200);
      if (started) return;
      await playExperiment(lab, experiment, {
        alive: () => !started,
        until,
        beforeShake: () => Math.random() < 0.5 && turn('screen'),
        beforeReact: (effect) => effect === 'explosion' && turn('away'),
      });
      if (started) return;
      await until(announced);
      if (started) return;
      // Then, always, one line of bad faith about the result.
      const text = nextComment();
      if (text) await say(text, { ...describe(text), detail: fillText(page.result, { nom: experiment.reaction.name }) });
      turn('front');
      await wait(800);
      if (!started) lab.reset();
    },
  };
  (async () => {
    const past = [];
    await wait(700);
    while (!started) {
      const kind = nextTitleEvent(past);
      past.push(kind);
      past.splice(0, past.length - 4);
      await events[kind]();
      await wait(10000 + Math.random() * 6000);
    }
  })();
  await pressed;
  lab.reset(); // an experiment cut short leaves no liquid, effect or smoke behind
  lab.setSubtitle(null);
  lab.showTitle?.(false);
  if (facing !== 'front') stopped.then(() => look('front'));
}

async function main() {
  robot = await chooseRobot().catch(() => apiRobot);
  // The page is closed or left: the robot's microphone must not stay open behind it.
  window.addEventListener('pagehide', () => robot.muteOnLeave?.());
  const config = await robot.getConfig().catch(() => ({ robot: 'mock' }));
  const lang = chooseLanguage(config);
  // The server follows the page: the Docteur's situations and persona, the Mac voice.
  if (config.lang && lang !== config.lang) await robot.setLang(lang).catch(() => {});
  const content = await loadContent(lang);
  const enfants = Number(new URLSearchParams(location.search).get('enfants'));
  if (enfants >= 1 && enfants <= 12) content.settings = { ...content.settings, players: enfants };
  const page = content.docteur.page ?? {};
  document.documentElement.lang = lang;
  document.title = `${content.screen.titleSmall ?? ''} ${content.screen.titleBig ?? ''}`.trim() || document.title;
  const lab = createLab(document.getElementById('lab'), {
    potions: content.potions,
    mixes: content.mixes,
    reactions: content.reactions,
    texts: content.screen,
  });
  lab.setRobotStatus(config.robot);
  robot.onStatus?.((state) => lab.setRobotStatus(state));
  // With the Docteur voice nothing is synthesised ahead, and he chooses his own words.
  const docteur = config.voice === 'docteur';
  // Names come from the players panel of this browser (web/players.js), else from a local file
  // on the server; the number of players follows them. An empty name is « Assistant n ».
  const names = loadPlayers() ?? (Array.isArray(config.players) ? config.players : []);
  if (names.length) content.settings = { ...content.settings, players: names.length };
  // Inside the Reachy Mini app the page sets up the Docteur itself: his persona in this language,
  // with these names, the app's language, the microphone off. Not waited for: he joins when ready.
  robot.start?.({ lang, players: names, texts: content.docteur });
  let currentTurn = null;
  const labForEngine = Object.create(lab);
  labForEngine.setTurn = (n) => {
    currentTurn = n;
    lab.setTurn(n, names[n - 1]);
  };
  // The space bar both shakes and continues: the screen always shows « Espace ».
  labForEngine.setPrompt = (kind) => lab.setPrompt(kind === 'next' ? 'shake' : kind);
  // With the Docteur, a gesture travels with the line that follows it.
  let pendingGesture = null;
  // He faces the children, except at key moments: he watches the screen when the flask is
  // shaken (now and then he turns away instead), and turns away from an explosion.
  let turned = false;
  const turn = (where) => {
    if (!docteur) return;
    turned = where !== 'front';
    robot.look(where);
  };
  labForEngine.shake = () => {
    turn(Math.random() < 0.25 ? 'away' : 'screen');
    return lab.shake();
  };
  labForEngine.react = (effect) => {
    if (effect === 'explosion') turn('away');
    return lab.react(effect);
  };
  const FACE_AGAIN_AFTER = new Set(['reaction', 'forbidden_hit', 'memory_fail']);
  const describe = createDescriber(content);
  if (!docteur) robot.prewarm(knownTexts(content)).catch(() => {});

  const showTitle = () => titleScreen({
    lab,
    lines: content.lines,
    reactions: content.reactions,
    potionIds: content.potions.map((p) => p.id),
    spoken: new Map(content.potions.map((p) => [p.id, p.spoken ?? p.label ?? p.id])),
    describe,
    docteur,
    look: turn,
    players: () => (names.length ? names : Array.from({ length: content.settings.players }, () => '')),
    screen: content.screen,
    page,
    languages: { lang, langs: Array.isArray(config.langs) ? config.langs : [lang] },
  });
  await showTitle();
  content.settings = { ...content.settings, skipWelcome: true };

  const abort = new AbortController();
  window.addEventListener('pagehide', () => abort.abort());

  const io = {
    lab: labForEngine,
    async say(text) {
      let meta = describe(text);
      const name = names[currentTurn - 1];
      if (meta.category === 'turn' && name) {
        text = fillText(page.turnByName, { prenom: name });
        meta = { category: 'turn', detail: fillText(page.turnOf, { prenom: name }) };
      }
      // In Libre the instruction itself calls the child.
      if (meta.category === 'libre_invite' && name) {
        text = text.replace(new RegExp(`${escapeRe(page.assistantNumber ?? '')} [\\p{L}-]+`, 'u'), name);
        meta = { ...meta, detail: fillText(page.turnOf, { prenom: name }) };
      }
      // In Invention he calls the child himself, inside his question.
      if (meta.category === 'invent_ask' && currentTurn) {
        const detail = name
          ? fillText(page.inventByName, { prenom: name })
          : fillText(page.inventByNumber, { numero: numberWords(currentTurn, content.numbers) });
        meta = { ...meta, detail };
      }
      if (pendingGesture && Date.now() - pendingGesture.at < 2000) meta = { ...meta, gesture: pendingGesture.move };
      pendingGesture = null;
      if (!docteur) lab.setSubtitle(text);
      try {
        await robot.say(text, meta);
        if (turned && FACE_AGAIN_AFTER.has(meta.category)) turn('front');
      } catch (error) {
        console.warn('say failed', error);
      } finally {
        lab.setSubtitle(null);
      }
    },
    async emote(move) {
      if (docteur) pendingGesture = { move, at: Date.now() };
      else robot.emote(move).catch((error) => console.warn('emote failed', error));
    },
    nextInput: createInputs(content.potions, { talkKey: docteur ? 'p' : null }),
    // Échap on the menu: back to the title screen, until the space bar.
    title: showTitle,
    // Only the Docteur can hear a child: without him the engine does not offer the Invention game.
    ...(docteur ? { listen: (options) => robot.listen(options) } : {}),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    random: Math.random,
    signal: abort.signal,
    store,
  };

  await runGame(io, content);
}

main().catch((error) => {
  console.error(error);
  document.body.dataset.error = String(error?.message ?? error);
});
