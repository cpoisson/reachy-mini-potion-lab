// A small but complete content set following the shapes of the contract
// (route D), plus a scripted fake `io` that runs on virtual time.

import { readFileSync } from "node:fs";
import { REQUIRED_CATEGORIES } from "../../web/engine/validate.js";

// Number words and game names come from the French language pack.
const FR = JSON.parse(readFileSync(new URL("../../content/fr/pack.json", import.meta.url), "utf8"));

const POTIONS = [
  ["bleu", "b", "Bleu"], ["jaune", "j", "Jaune"], ["vert", "v", "Vert"],
  ["rouge", "r", "Rouge"], ["orange", "o", "Orange"], ["mauve", "m", "Mauve"],
].map(([id, key, label]) => ({ id, key, label, spoken: `la potion ${label}`, color: "#888888" }));

export function makeContent() {
  const reaction = (id, effect, combo, emotion = "amazed1") => ({
    id, name: id, effect, emotion, combo, lines: [`reaction ${id} A`, `reaction ${id} B`],
  });
  const reactions = [
    reaction("mousse_fiole", "mousse", ["bleu", "jaune"]),
    reaction("arc_en_ciel", "arcenciel", ["bleu", "jaune", "rouge"]),
    reaction("feu", "feu_artifice", ["jaune", "rouge"]),
    reaction("slime_vert", "slime", ["bleu", "mauve", "vert"]),
    reaction("dodo_doux", "dodo", ["mauve", "vert"], "sleep1"),
    reaction("pschitt_raté", "pschitt", null, "oops1"),
  ];
  const recipe = (id, level, steps, forbidden, reactionId) => ({
    id, level, steps, forbidden, intro: `intro ${id}`, reaction: reactionId,
  });
  const recipes = [
    recipe("r01", 1, ["bleu", "jaune"], [], "mousse_fiole"),
    recipe("r02", 2, ["bleu", "jaune", "rouge"], [], "arc_en_ciel"),
    recipe("r03", 3, ["rouge", "bleu", "jaune", "vert"], [], "slime_vert"),
    recipe("t01", 1, ["bleu", "jaune"], ["rouge"], "mousse_fiole"),
    recipe("t02", 2, ["bleu", "jaune", "rouge"], ["mauve"], "arc_en_ciel"),
    recipe("t03", 3, ["rouge", "bleu", "jaune", "vert"], ["orange"], "slime_vert"),
  ];
  const lines = {};
  for (const cat of [...REQUIRED_CATEGORIES, ...POTIONS.map((p) => `color_${p.id}`)]) {
    const placeholder = cat === "turn" || cat === "libre_invite" ? " {numero}" : cat.startsWith("memory_") ? " {record}"
      : cat === "piege_doubt" ? " {premiere} / {seconde}" : "";
    lines[cat] = { emotion: cat === "idle" ? "waiting" : null, variants: [`${cat} A${placeholder}`, `${cat} B${placeholder}`] };
  }
  lines.forbidden_hit.emotion = "scared1";
  lines.memory_fail.emotion = "oops1";
  return {
    potions: POTIONS,
    mixes: {},
    reactions,
    recipes,
    lines,
    settings: { players: 5, idleMs: 20000 },
    numbers: FR.numbers,
    modes: FR.modes,
  };
}

export const EMOTIONS = ["amazed1", "sleep1", "oops1", "waiting", "scared1", "cheerful1"];

// ---- input shorthands --------------------------------------------------------
export const P = (potionId) => ({ type: "potion", potionId });
export const SHAKE = { type: "shake" };
export const NEXT = { type: "next" };
export const MENU = { type: "menu" };
export const MODE = (key) => ({ type: "mode", key });
export const WAIT = (ms) => ({ wait: ms });
export const ABORT = { abort: true };
/** A voice action (voice play): tested against the wait's verdict, delivered only when "ok". */
export const VOICE = (input) => ({ voice: input });

/**
 * Scripted fake io on virtual time. Every call is recorded in `log`.
 *
 * `script` is delivered to real waits (nextInput with timeoutMs > 0), in order:
 *   - an input object               : delivered at once
 *   - WAIT(ms)                      : silence; a wait shorter than that gets null
 *   - ABORT                         : aborts the signal, then the wait never resolves
 *   - VOICE(input)                  : a voice action, judged by the wait's `verdict`
 *                                     (recorded as "voice"); delivered only when "ok"
 * When the script runs out, the signal is aborted and the wait never resolves
 * (the engine must still exit).
 * `noise` fires once when a call matches: `{ on: "say" | "lab.react" | ..., match,
 * inputs, abort }`; the inputs land in the buffer (as keys pressed during a
 * speech or an animation) and are only returned by nextInput({timeoutMs: 0}) or
 * before the next real input.
 */
export function createFakeIo({ script = [], noise = [], random = () => 0.5, store: initial = {}, speechMs = 2000, players, listens = null } = {}) {
  const controller = new AbortController();
  const queue = script.map((s) => ({ ...s }));
  const buffer = [];
  const log = [];
  const data = new Map(Object.entries(initial).map(([k, v]) => [k, JSON.stringify(v)]));
  let now = 0;
  const pendingNoise = noise.map((n) => ({ ...n }));
  const hang = () => new Promise(() => {});

  const record = (name, ...args) => log.push({ t: now, name, args });
  const fireNoise = (on, arg) => {
    for (const n of pendingNoise) {
      if (n.done || n.on !== on) continue;
      const ok = n.match === undefined || (n.match instanceof RegExp ? n.match.test(String(arg)) : n.match(arg));
      if (!ok) continue;
      n.done = true;
      buffer.push(...(n.inputs ?? []));
      if (n.abort) controller.abort();
    }
  };

  const ANIMATION_MS = { pour: 500, shake: 500, react: 3000, reset: 200, celebrate: 1000 };
  const lab = new Proxy({}, {
    get: (_, name) => (...args) => {
      record(`lab.${name}`, ...args);
      fireNoise(`lab.${name}`, args[0]);
      if (name in ANIMATION_MS) {
        now += ANIMATION_MS[name];
        return controller.signal.aborted ? hang() : Promise.resolve();
      }
      return undefined;
    },
  });

  const io = {
    lab,
    signal: controller.signal,
    async say(text) {
      record("say", text);
      fireNoise("say", text);
      if (controller.signal.aborted) return hang();
      now += speechMs;
      return undefined;
    },
    async emote(move) { record("emote", move); },
    async sleep(ms) { record("sleep", ms); now += ms; },
    random,
    store: {
      async get(key) { record("store.get", key); return data.has(key) ? JSON.parse(data.get(key)) : null; },
      async set(key, value) { record("store.set", key, value); data.set(key, JSON.stringify(value)); },
    },
    nextInput({ timeoutMs, verdict }) {
      record("nextInput", timeoutMs);
      if (buffer.length > 0) return Promise.resolve(buffer.shift());
      if (timeoutMs === 0) return Promise.resolve(null);
      let left = timeoutMs;
      for (;;) {
        const item = queue[0];
        if (!item) { controller.abort(); return hang(); }
        if (item.abort) { queue.shift(); controller.abort(); return hang(); }
        if (item.voice) {
          queue.shift();
          const said = verdict ? verdict(item.voice) : "ok";
          record("voice", item.voice, said);
          if (said !== "ok") continue;
          record("input", item.voice);
          return Promise.resolve(item.voice);
        }
        if (item.wait !== undefined) {
          if (left <= item.wait) { item.wait -= left; now += left; return Promise.resolve(null); }
          left -= item.wait; now += item.wait; queue.shift();
          continue;
        }
        queue.shift();
        record("input", item);
        return Promise.resolve(item);
      }
    },
  };

  // `listens`: what each io.listen call hears, in order (true/false, or "throw"); then true.
  // Without it the io cannot listen, like the game without the Docteur voice.
  if (listens) {
    const answers = [...listens];
    io.listen = async (options) => {
      record("listen", options);
      fireNoise("listen");
      if (controller.signal.aborted) return hang();
      now += 4000;
      const heard = answers.length > 0 ? answers.shift() : true;
      if (heard === "throw") throw new Error("microphone failed");
      return { heard };
    };
  }

  const calls = (name) => log.filter((e) => e.name === name);
  return {
    io,
    controller,
    log,
    get now() { return now; },
    /** Texts said, in order. */
    says: () => calls("say").map((e) => e.args[0]),
    /** Category tag of the said texts (first word, or "reaction"/"intro"). */
    cats: () => calls("say").map((e) => e.args[0].split(" ")[0]),
    /** Compact trace: "say:cat", "lab.pour:bleu", "emote:x"... */
    trace: () => log
      .filter((e) => e.name !== "nextInput" && e.name !== "sleep" && e.name !== "input" && e.name !== "voice" && !e.name.startsWith("store."))
      .map((e) => e.name === "say" ? `say:${e.args[0].split(" ")[0]}`
        : e.args.length && typeof e.args[0] === "string" ? `${e.name}:${e.args[0]}`
        : e.name),
    labCalls: (name) => calls(`lab.${name}`).map((e) => e.args),
    /** Verdicts given to the voice actions, in order: [input, verdict]. */
    voices: () => calls("voice").map((e) => e.args),
    storeValue: (key) => (data.has(key) ? JSON.parse(data.get(key)) : null),
    players,
  };
}

import { runGame } from "../../web/engine/game.js";

/** Runs the engine against a fake io until the script ends (abort); fails if the engine does not exit. */
export async function play(options = {}, content = makeContent()) {
  const fake = createFakeIo({ ...options, players: content.settings.players });
  let timer;
  const stuck = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error("runGame did not return after the signal aborted")), 3000);
  });
  try {
    await Promise.race([runGame(fake.io, content), stuck]);
  } finally {
    clearTimeout(timer);
  }
  return fake;
}
