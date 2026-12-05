// Assembles the lab (web/ui), the game engine (web/engine) and the robot
// client. See docs/specs/contract.md.
import { createLab } from './ui/lab.js';
import { runGame } from './engine/game.js';
import { numberWords } from './engine/words.js';
import * as robot from './robot-client.js';

const STORE_PREFIX = 'savant-fou:';

async function loadJson(name) {
  const res = await fetch(`/content/${name}.json`);
  if (!res.ok) throw new Error(`content/${name}.json: HTTP ${res.status}`);
  return res.json();
}

async function loadContent() {
  const [potions, reactions, recipes, lines, settings, emotions] = await Promise.all(
    ['potions', 'reactions', 'recipes', 'lines', 'settings', 'emotions'].map(loadJson),
  );
  const players = Number(new URLSearchParams(location.search).get('enfants'));
  return {
    potions: potions.potions,
    mixes: potions.mixes,
    reactions: reactions.reactions,
    recipes: recipes.recipes,
    lines,
    emotions: emotions.moves,
    settings: { ...settings, ...(players >= 1 && players <= 12 ? { players } : {}) },
  };
}

// Every sentence the game can say without a placeholder, so the server can
// synthesise them before the children arrive.
function knownTexts(content) {
  const texts = [];
  for (const category of Object.values(content.lines)) texts.push(...(category.variants ?? []));
  for (const reaction of content.reactions) texts.push(...(reaction.lines ?? []));
  for (const recipe of content.recipes) texts.push(recipe.intro);
  const fill = (category, key, numbers) =>
    (content.lines[category]?.variants ?? []).flatMap((variant) =>
      numbers.map((n) => variant.replaceAll(`{${key}}`, numberWords(n))),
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
    const steps = (trap ? recipe.steps.slice(0, -1) : recipe.steps).map((id) => spoken.get(id) ?? id).join(', puis ');
    exact.set(recipe.intro, {
      category: 'intro',
      detail: `Potions à verser, dans cet ordre : ${steps}${trap ? '. Tu as oublié la dernière : ne nomme aucune autre potion' : ''}`,
    });
  }
  for (const reaction of content.reactions) {
    for (const line of reaction.lines ?? []) {
      exact.set(line, { category: 'reaction', detail: `Résultat à l'écran : « ${reaction.name} »` });
    }
  }
  return (text) => {
    if (exact.has(text)) return exact.get(text);
    for (const [re, meta] of patterns) {
      const found = re.exec(text);
      if (!found) continue;
      // The two colours he hesitates between, to be said exactly.
      if (meta.category === 'piege_doubt') return { ...meta, detail: `Les deux potions : ${found[1]} et ${found[2]}` };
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
    if (event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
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
// is pressed. The key cuts him off at once.
async function titleScreen({ lab, lines, describe, docteur }) {
  lab.showTitle?.(true);
  let started = false;
  const pressed = new Promise((resolve) => {
    const onKey = (event) => {
      if (event.code !== 'Space' || event.repeat) return;
      event.preventDefault();
      window.removeEventListener('keydown', onKey);
      started = true;
      robot.stop().catch(() => {});
      resolve();
    };
    window.addEventListener('keydown', onKey);
  });
  const variants = lines.title?.variants ?? lines.welcome?.variants ?? [];
  // He speaks now and then; in between he waits in silence, with a small gesture halfway.
  const QUIET_MOVES = ['thoughtful1', 'curious1', 'boredom1', 'impatient1', 'screen'];
  const pause = () => Promise.race([pressed, sleep(10000 + Math.random() * 6000)]);
  (async () => {
    let last = -1;
    await Promise.race([pressed, sleep(700)]);
    while (!started && variants.length) {
      let pick = Math.floor(Math.random() * variants.length);
      if (pick === last) pick = (pick + 1) % variants.length;
      last = pick;
      const text = variants[pick];
      if (!docteur) lab.setSubtitle(text);
      await robot.say(text, describe(text)).catch(() => {});
      if (!docteur) lab.setSubtitle(null);
      await pause();
      if (started) break;
      const move = QUIET_MOVES[Math.floor(Math.random() * QUIET_MOVES.length)];
      if (move !== 'screen') robot.emote(move);
      else if (docteur) robot.look('screen');
      await pause();
    }
  })();
  await pressed;
  lab.setSubtitle(null);
  lab.showTitle?.(false);
}

async function main() {
  const [content, config] = await Promise.all([
    loadContent(),
    robot.getConfig().catch(() => ({ robot: 'mock' })),
  ]);
  const lab = createLab(document.getElementById('lab'), {
    potions: content.potions,
    mixes: content.mixes,
    reactions: content.reactions,
  });
  lab.setRobotStatus(config.robot);
  // With the Docteur voice nothing is synthesised ahead, and he chooses his own words.
  const docteur = config.voice === 'docteur';
  // First names come from a local file on the server; the number of players follows them.
  const names = Array.isArray(config.players) ? config.players : [];
  if (names.length) content.settings = { ...content.settings, players: names.length };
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

  await titleScreen({ lab, lines: content.lines, describe, docteur });
  content.settings = { ...content.settings, skipWelcome: true };

  const abort = new AbortController();
  window.addEventListener('pagehide', () => abort.abort());

  const io = {
    lab: labForEngine,
    async say(text) {
      let meta = describe(text);
      const name = names[currentTurn - 1];
      if (meta.category === 'turn' && name) {
        text = `${name}, à toi.`;
        meta = { category: 'turn', detail: `C'est au tour de ${name}` };
      }
      // In Libre the instruction itself calls the child.
      if (meta.category === 'libre_invite' && name) {
        text = text.replace(/Assistant numéro [\p{L}-]+/u, name);
        meta = { ...meta, detail: `C'est au tour de ${name}` };
      }
      // In Invention he calls the child himself, inside his question.
      if (meta.category === 'invent_ask' && currentTurn) {
        const who = name ? `${name} : appelle-le par son prénom` : `l'assistant numéro ${numberWords(currentTurn)}`;
        meta = { ...meta, detail: `C'est au tour de ${who}` };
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
