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
  return texts.filter((t) => typeof t === 'string' && t && !t.includes('{'));
}

// Keyboard → engine inputs. A key pressed while nobody is waiting is dropped,
// not queued: children mash keys during speech and animations. Escape is the
// exception: it is kept and it cuts the current speech.
function createInputs(potions) {
  const byKey = new Map(potions.map((p) => [p.key, p.id]));
  let waiter = null;
  let pendingMenu = false;

  function toInput(event) {
    if (event.key === 'Escape') return { type: 'menu' };
    if (event.key === 'Enter') return { type: 'next' };
    if (event.key === ' ' || event.code === 'Space') return { type: 'shake' };
    if (/^[1-4]$/.test(event.key)) return { type: 'mode', key: event.key };
    const potionId = byKey.get(event.key.toLowerCase());
    return potionId ? { type: 'potion', potionId } : null;
  }

  window.addEventListener('keydown', (event) => {
    if (event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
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

function firstKey() {
  return new Promise((resolve) => {
    window.addEventListener('keydown', () => resolve(), { once: true });
  });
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
  robot.prewarm(knownTexts(content)).catch(() => {});

  // Browsers refuse to play sound before a key is pressed (needed when the
  // page itself plays the voice, without the robot).
  await firstKey();

  const abort = new AbortController();
  window.addEventListener('pagehide', () => abort.abort());

  const io = {
    lab,
    async say(text) {
      lab.setSubtitle(text);
      try {
        await robot.say(text);
      } catch (error) {
        console.warn('say failed', error);
      } finally {
        lab.setSubtitle(null);
      }
    },
    async emote(move) {
      robot.emote(move).catch((error) => console.warn('emote failed', error));
    },
    nextInput: createInputs(content.potions),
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
