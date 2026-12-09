// Assembles the lab (web/ui), the game engine (web/engine) and the robot
// client. See docs/specs/contract.md.
import { createLab } from './ui/lab.js';
import { runGame } from './engine/game.js';
import { numberWords } from './engine/words.js';
import { loadContent, loadLanguageNames } from './content.js';
import { nextTitleEvent, pickExperiment, playExperiment } from './title.js';
import { loadSettings, saveSettings, forgetNames, sessionSettings, pickLanguage, playMode } from './settings.js';
import { openSettings, settingsOpen, gearIcon, SETTINGS_KEY_NAME } from './settings-screen.js';
import * as apiRobot from './robot-client.js';
import { chooseRobot } from './robot-mode.js';
import { createInputQueue, actionToInput, createMicPolicy, voiceRoundMeta } from './voice-play.js';

// The robot client: web/robot-client.js with the Node server, web/robot-rpc.js inside the Reachy
// Mini app (web/robot-mode.js decides, at page start).
let robot = apiRobot;

const STORE_PREFIX = 'savant-fou:';

// The page starts again with the saved settings: what the address asked for this session goes away.
function reloadWithSettings() {
  const url = new URL(location.href);
  for (const name of ['lang', 'enfants', 'screen']) url.searchParams.delete(name);
  if (url.href === location.href) location.reload();
  else location.assign(url);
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

// « Assistant numéro un. Choisis deux potions… » → « Choisis deux potions… » (a child playing alone).
export function withoutAssistantNumber(text, prefix) {
  if (!prefix) return text;
  const rest = text.replace(new RegExp(`^${escapeRe(prefix)} [\\p{L}-]+[.,]?\\s*`, 'u'), '');
  return rest === text ? text : rest.charAt(0).toUpperCase() + rest.slice(1);
}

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
      // In Piège he pours the potions he is sure of himself, while he speaks: the children pour nothing.
      detail: `${fillText(trap && page.recipePour ? page.recipePour : page.recipe, { potions: steps })}${trap ? `. ${page.recipeTrap}` : ''}`,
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

// Keyboard → engine inputs, through the queue that voice actions also use (web/voice-play.js). A
// key pressed while nobody is waiting is dropped, not queued: children mash keys during speech and
// animations. Escape is the exception: it is kept and it cuts the current speech. Any other key or
// click still tells the queue that someone plays (queue.stir: the engine then counts no idle
// reminder). On the title screen (`onTitle()`) the game takes no key: the title has its own.
function createInputs(potions, { talkKey = null, queue, mic, onTitle = () => false }) {
  const byKey = new Map(potions.map((p) => [p.key, p.id]));

  function toInput(event) {
    if (event.key === 'Escape') return { type: 'menu' };
    if (event.key === 'Enter') return { type: 'next' };
    if (event.key === ' ' || event.code === 'Space') return { type: 'shake' };
    if (/^[1-9]$/.test(event.key)) return { type: 'mode', key: event.key };
    const potionId = byKey.get(event.key.toLowerCase());
    return potionId ? { type: 'potion', potionId } : null;
  }

  // Push-to-talk: the robot's microphone is open while the key is held (and, by voice, whenever the
  // engine waits for a child: web/voice-play.js createMicPolicy).
  if (talkKey) {
    window.addEventListener('keydown', (event) => {
      // A held key repeats: only the first press opens (mic.hold closes it after HOLD_MAX_MS).
      if (event.repeat || event.key.toLowerCase() !== talkKey) return;
      mic.hold(true);
      queue.stir();
    });
    window.addEventListener('keyup', (event) => {
      if (event.key.toLowerCase() === talkKey) mic.hold(false);
    });
    window.addEventListener('blur', () => mic.hold(false));
  }

  window.addEventListener('keydown', (event) => {
    if (event.repeat || event.metaKey || event.ctrlKey || event.altKey || settingsOpen() || onTitle()) return;
    if (talkKey && event.key.toLowerCase() === talkKey) return event.preventDefault();
    const input = toInput(event);
    if (!input) return queue.stir();
    event.preventDefault();
    if (!queue.press(input) && input.type === 'menu') robot.stop().catch(() => {});
  });

  // The mouse does what the keys do: a bottle pours, the flask or the « Espace » prompt shakes, a
  // menu card chooses its game. (The title's « Espace » is clickable too: see titleScreen.)
  document.addEventListener('click', (event) => {
    if (settingsOpen() || onTitle() || !(event.target instanceof Element)) return;
    const hit = (selector) => event.target.closest(selector);
    let input = null;
    const card = hit('.menu-card');
    const bottle = hit('.bottle[data-potion]');
    if (card) input = { type: 'mode', key: card.querySelector('.keycap')?.textContent?.trim() };
    else if (bottle) input = { type: 'potion', potionId: bottle.dataset.potion };
    else if (hit('.hud-prompt') || hit('.flask-slot')) input = { type: 'shake' };
    if (input) queue.press(input);
    else queue.stir();
  });

  return queue.nextInput;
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
// The settings open from the gear button or SETTINGS_KEY; on the very first visit, by themselves,
// before he says anything.
async function titleScreen({ lab, lines, reactions, potionIds, spoken, describe, docteur, look, screen, page, languages, settings, firstVisit = false }) {
  lab.showTitle?.(true);
  // The gear, bottom right, with its key: the same in every language, never a potion key.
  const gear = document.createElement('button');
  gear.type = 'button';
  gear.className = 'title-settings';
  const keycap = document.createElement('span');
  keycap.className = 'keycap';
  keycap.textContent = SETTINGS_KEY_NAME;
  gear.append(gearIcon(), ` ${screen.settings ?? ''} `, keycap);
  document.body.append(gear);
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
        saveSettings({ ...loadSettings().settings, lang: code });
        reloadWithSettings();
      });
      langBar.append(button);
    }
    document.body.append(langBar);
  }
  // Validated: everything is saved and the page starts again, on this title screen. Cancelled on the
  // very first visit: the defaults are saved, so that it does not open by itself again.
  const showSettings = async ({ first = false } = {}) => {
    robot.stop().catch(() => {});
    const next = await openSettings(settings.current, {
      texts: screen,
      langs: await languages.names,
      canListen: settings.canListen,
      showScreen: docteur,
      screenSide: settings.screenSide,
    });
    if (!next) {
      if (first) saveSettings(loadSettings().settings);
      return;
    }
    if (next.forget) forgetNames();
    else saveSettings(next.settings);
    reloadWithSettings();
    await new Promise(() => {}); // the page is going away
  };
  gear.addEventListener('click', () => {
    if (!settingsOpen()) showSettings();
  });
  if (firstVisit) await showSettings({ first: true });
  let started = false;
  let stopped = Promise.resolve();
  const pressed = new Promise((resolve) => {
    const onKey = (event) => {
      if (event.repeat || settingsOpen()) return;
      if (event.key === SETTINGS_KEY_NAME && !event.metaKey && !event.ctrlKey && !event.altKey) {
        event.preventDefault();
        showSettings();
        return;
      }
      if (event.code !== 'Space') return;
      event.preventDefault();
      window.removeEventListener('keydown', onKey);
      gear.remove();
      langBar.remove();
      started = true;
      stopped = robot.stop().catch(() => {});
      resolve();
    };
    window.addEventListener('keydown', onKey);
    // A click on the title's « Espace » is the space bar.
    const onClick = (event) => {
      if (settingsOpen() || !(event.target instanceof Element) || !event.target.closest('.title-key')) return;
      document.removeEventListener('click', onClick);
      onKey(new KeyboardEvent('keydown', { key: ' ', code: 'Space' }));
    };
    document.addEventListener('click', onClick);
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
      // Quiet while the settings are open.
      if (settingsOpen()) {
        await wait(500);
        continue;
      }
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
  // The settings of this browser (web/settings.js); the address may override them for this session.
  const { settings: saved, firstVisit } = loadSettings();
  const langs = Array.isArray(config.langs) && config.langs.length ? config.langs : [config.lang ?? 'fr'];
  const session = sessionSettings(saved, location.search, langs);
  const lang = pickLanguage({ asked: session.lang, server: config.lang, langs });
  // The server follows the page: the Docteur's situations and persona, the Mac voice.
  if (config.lang && lang !== config.lang) await robot.setLang(lang).catch(() => {});
  const content = await loadContent(lang);
  const languageNames = loadLanguageNames(langs);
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
  // With the Docteur voice nothing is synthesised ahead, and he chooses his own words. Only he can
  // hear a child (io.listen).
  const docteur = config.voice === 'docteur';
  const canListen = docteur;
  // The players: the number chosen in the settings (1 by default); the names given there, else those
  // of a local file on the server, whose number then counts. An empty name is « Assistant n ».
  const fileNames = !session.names.length && Array.isArray(config.players) ? config.players : [];
  const names = session.names.length ? session.names : fileNames;
  const players = names.length || session.players;
  // `playMode`: "voice" (the child speaks to the Docteur, whose tools choose the game and pour; the
  // child shakes with the space bar: inside the Reachy Mini app only, robot.canPlayByVoice) or "keys".
  // With the Node server it is always keys.
  const canPlayByVoice = canListen && Boolean(robot.canPlayByVoice);
  const voicePlay = playMode({ play: session.play, players, canListen: canPlayByVoice }) === 'voice';
  content.settings = { ...content.settings, players, play: session.play, playMode: voicePlay ? 'voice' : 'keys' };
  // The robot's side the screen is on, when chosen here or in the address (else the server's or the app's).
  const screenSide = session.screen ?? undefined;
  // Inside the Reachy Mini app the page sets up the Docteur itself: his persona in this language,
  // with these names, voice play on or off, the app's language, the microphone off. Not waited for:
  // he joins when ready.
  const alone = content.settings.players === 1 && !names[0];
  robot.start?.({ lang, players: names, texts: content.docteur, solo: alone, voicePlay });
  let currentTurn = null;
  const labForEngine = Object.create(lab);
  labForEngine.setTurn = (n) => {
    currentTurn = n;
    // A child playing alone, without a name, is not « Assistant 1 »: nothing is shown.
    lab.setTurn(alone ? null : n, names[n - 1]);
  };
  // The space bar both shakes and continues: the screen always shows « Espace ».
  labForEngine.setPrompt = (kind) => lab.setPrompt(kind === 'next' ? 'shake' : kind);
  // The game being played, for what the Docteur is told at the start of a round by voice.
  let currentMode = null;
  labForEngine.setMode = (mode) => {
    currentMode = mode?.id ?? null;
    return lab.setMode(mode);
  };
  // Voice play: the microphone opens while the engine waits for a child and he is not speaking
  // (web/voice-play.js); the Docteur's game tools reach the engine as inputs, like keys, through the
  // same queue. `p` held opens it in both ways of playing.
  const mic = createMicPolicy({ mic: (on) => robot.mic(on), setListening: (on) => lab.setListening(on, 'voice'), voice: voicePlay });
  const queue = createInputQueue({ onWaiting: (on) => mic.setWaiting(on) });
  const potionIds = content.potions.map((p) => p.id);
  // Only while the engine waits for a child does this page answer a game tool: an idle page stays
  // silent (null), so another page being played answers instead.
  if (voicePlay) {
    robot.onAction?.((action) => {
      if (queue.waiting) return queue.offer(actionToInput(action, potionIds));
      queue.stir();
      return null;
    });
  }
  // A hidden page (another tab, a minimised window) never leaves the microphone open.
  const onVisibility = () => mic.setHidden(document.visibilityState === 'hidden');
  document.addEventListener('visibilitychange', onVisibility);
  onVisibility();
  // With the Docteur, a gesture travels with the line that follows it.
  let pendingGesture = null;
  // He faces the children, except at key moments: he watches the screen when the flask is
  // shaken (now and then he turns away instead), and turns away from an explosion.
  let turned = false;
  const turn = (where) => {
    if (!docteur) return;
    turned = where !== 'front';
    robot.look(where, screenSide);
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

  const showTitle = ({ firstVisit: first = false } = {}) => titleScreen({
    firstVisit: first,
    lab,
    lines: content.lines,
    reactions: content.reactions,
    potionIds: content.potions.map((p) => p.id),
    spoken: new Map(content.potions.map((p) => [p.id, p.spoken ?? p.label ?? p.id])),
    describe,
    docteur,
    look: turn,
    screen: content.screen,
    page,
    languages: { lang, langs, names: languageNames },
    settings: {
      current: { ...session, lang, players, names },
      // The way of playing by voice needs the app's game tools: with the Node server, the screen says
      // the Docteur cannot listen and offers the keys.
      canListen: canPlayByVoice,
      screenSide: session.screen ?? config.screenSide ?? 'left',
    },
  });
  await showTitle({ firstVisit });
  content.settings = { ...content.settings, skipWelcome: true };
  // Back on the title screen (Échap on the menu, or nobody played for a while): the game takes no key
  // and never opens the microphone there; the space bar goes back to the menu.
  let onTitle = false;
  const backToTitle = async () => {
    onTitle = true;
    try {
      await showTitle();
    } finally {
      onTitle = false;
    }
  };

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
      // Alone and without a name: the instruction starts at the instruction, with no number.
      if (meta.category === 'libre_invite' && alone) text = withoutAssistantNumber(text, page.assistantNumber);
      // In Invention he calls the child himself, inside his question.
      if (meta.category === 'invent_ask' && currentTurn && !alone) {
        const detail = name
          ? fillText(page.inventByName, { prenom: name })
          : fillText(page.inventByNumber, { numero: numberWords(currentTurn, content.numbers) });
        meta = { ...meta, detail };
      }
      // By voice, at the start of a round of Recette and Libre: the child will say the colours aloud,
      // then shake with the space bar (the line itself speaks of keys).
      if (voicePlay) meta = voiceRoundMeta(meta, currentMode, page);
      if (pendingGesture && Date.now() - pendingGesture.at < 2000) meta = { ...meta, gesture: pendingGesture.move };
      pendingGesture = null;
      if (!docteur) lab.setSubtitle(text);
      try {
        await mic.speaking(() => robot.say(text, meta));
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
    nextInput: createInputs(content.potions, { talkKey: docteur ? 'p' : null, queue, mic, onTitle: () => onTitle }),
    // Échap on the menu, or nobody played for a while: back to the title screen, until the space bar.
    title: backToTitle,
    // Only the Docteur can hear a child: without him the engine does not offer the Invention game.
    // A hidden page does not listen.
    ...(canListen ? { listen: (options) => (document.hidden ? Promise.resolve({ heard: false }) : robot.listen(options)) } : {}),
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
