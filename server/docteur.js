// The Docteur: the game's voice through Pollen's conversation app running on
// the robot. The game never sends words to be read aloud; it tells the app what
// just happened in the lab (`conversation.say`), and the persona answers in its
// own voice. The microphone is muted while the game runs.
//
// Verified on the real robot (conversation app 1.3.0, 2026-12-05):
//  - JSON-RPC over WebSocket at ws://<robot>:7860/rpc.
//  - `conversation.say {text}` interrupts the current speech, then the model
//    answers the text as a turn: first sound about 0.7 s later.
//  - While he speaks the app broadcasts `conversation.level {role:"assistant"}`
//    about every 80 ms, and `conversation.transcript {final:true}` once the
//    sentence is generated (sound may still be playing).
//  - Asking for a gesture in the same message makes him call the tool and say
//    nothing. So a gesture is its own message (« gesture only, say nothing »),
//    sent just before the line: the tool runs about 0.5 s later, then he speaks.
//  - A move started through the daemon while the app runs is almost cancelled
//    by the app (a dance moved the head by about 5 degrees): gestures go
//    through the persona's own tools.

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// What each kind of line means, told to the persona. `info: true` lines carry
// something the children must hear exactly (colours, order, numbers, keys).
const SITUATIONS = {
  title: {
    what:
      "L'écran d'accueil est affiché, le jeu n'a pas commencé : les enfants s'installent. " +
      "Dis une seule phrase courte : présente-toi, ou raconte une bêtise de ton laboratoire, " +
      "différente à chaque fois. Parfois, rappelle qu'il faut appuyer sur la grande barre pour commencer.",
  },
  title_mix: {
    what:
      "L'écran d'accueil est affiché, le jeu n'a pas commencé. Tout seul, tu commences une expérience : " +
      "dis en une phrase courte quelles potions tu verses dans la fiole, comme si tu le faisais toi-même, sûr de toi.",
  },
  title_experiment: {
    what:
      "L'écran d'accueil est affiché, le jeu n'a pas commencé. Tout seul, tu viens de faire une expérience : " +
      "des potions dans la fiole, une secousse, et voici le résultat. Commente-le en une phrase très courte, " +
      "de mauvaise foi : c'était prévu, ce n'est jamais ta faute.",
  },
  welcome: { what: "Les assistants viennent d'arriver dans ton laboratoire." },
  menu: { what: "Le menu du jeu est affiché : chaque jeu a un numéro, à choisir au clavier.", info: true },
  mode_recette: { what: "Les enfants ont choisi le jeu de la recette.", info: true },
  mode_piege: {
    what: "Les enfants ont choisi le jeu du piège : tu as oublié la dernière potion de chaque recette, ils t'aideront à choisir.",
    info: true,
  },
  mode_memoire: { what: "Les enfants ont choisi le jeu de mémoire.", info: true },
  mode_invention: { what: "Les enfants ont choisi le jeu de la potion inventée : ils vont te parler, un à la fois.", info: true },
  invent_ask: {
    what: "Jeu de la potion inventée, avec deux ingrédients. Demande à cet assistant son premier ingrédient pour ta potion. Le micro s'ouvre tout seul juste après ta question et tu entends sa réponse. Quand tu entends le premier ingrédient : commente-le en une phrase, puis demande-lui un deuxième ingrédient. Quand tu entends le deuxième : commente-le en une phrase, sans autre question, puis dis-lui de secouer avec la grande barre. N'annonce pas encore le résultat.",
  },
  invent_result: {
    what: "La fiole de la potion inventée vient d'être secouée. Invente toi-même le résultat, bizarre et drôle, à partir des deux ingrédients que l'assistant t'a dits : dis ce que la potion fait maintenant, en deux phrases courtes au plus, avec ton sérieux habituel. Cite les deux ingrédients.",
  },
  invent_nothing: { what: "Le micro était ouvert mais tu n'as rien entendu. Le micro s'ouvre de nouveau juste après ta phrase : demande-lui de répéter, plus fort.", info: true },
  mode_libre: { what: "Les enfants ont choisi le jeu libre : chacun invente un mélange, et les réactions nouvelles entrent dans ton grimoire.", info: true },
  intro: { what: "Nouvelle recette à dicter.", info: true },
  piege_doubt: {
    what:
      "Jeu du piège : il reste la dernière potion, et tu l'as oubliée. Tu hésites entre deux potions ; " +
      "l'une des deux fait exploser la fiole, sans danger. Nomme les deux couleurs, puis demande à l'assistant " +
      "de choisir pour toi en appuyant sur la touche de l'une des deux.",
    info: true,
  },
  piege_relief: {
    what: "L'assistant a choisi pour toi la bonne potion : rien n'a explosé. Tu es soulagé, mais de mauvaise foi : tu le savais depuis le début.",
  },
  turn: { what: "C'est au tour d'un autre assistant de jouer.", info: true },
  good_pour: { what: "Un assistant vient de verser la bonne potion." },
  wrong_pour: { what: "Un assistant a versé une potion qui n'est pas dans la recette. Ce n'est pas grave, il va réessayer." },
  ask_shake: { what: "Toutes les potions sont dans la fiole. Il faut la secouer avec la grande barre du clavier.", info: true },
  forbidden_hit: {
    what:
      "Jeu du piège : l'assistant a choisi pour toi une des deux potions, c'était la mauvaise. " +
      "La fiole vient d'exploser, sans danger. C'était donc l'autre ; ce n'est pas sa faute, c'est toi qui avais oublié.",
  },
  memory_watch: { what: "Jeu de mémoire : tu vas montrer une suite de potions à l'écran.", info: true },
  memory_your_turn: { what: "La suite a été montrée. À l'assistant de la refaire dans le même ordre.", info: true },
  memory_fail: { what: "Les enfants se sont trompés dans la suite : petite explosion, sans danger." },
  memory_record: { what: "Les enfants viennent de battre leur record de mémoire.", info: true },
  libre_invite: { what: "Jeu libre : c'est au tour d'un assistant. Appelle-le, dis-lui de choisir deux potions, celles qu'il veut, puis de secouer avec la grande barre.", info: true },
  libre_new: { what: "Cette réaction est nouvelle : elle entre dans ton grimoire." },
  libre_known: { what: "Cette réaction est déjà dans ton grimoire." },
  idle: { what: "Personne n'a touché au clavier depuis un moment." },
  next_team: { what: "La manche est finie. Pour continuer, il faut appuyer sur la grande barre du clavier.", info: true },
  goodbye: { what: "Le jeu est fini, les enfants s'en vont." },
  reaction: { what: "La fiole a été secouée." },
};

// The moments worth a gesture. Frequent lines (a pour, a turn) get none: each
// gesture costs a model turn, and the app already moves him while he talks.
const GESTURE_CATEGORIES = new Set([
  "reaction", "forbidden_hit", "memory_fail", "memory_record", "libre_new", "welcome", "goodbye",
]);

// Recorded move of the game (content/emotions.json, without its number) → intent of the
// app's play_emotion tool. Dances use the dance tool.
const EMOTION_INTENTS = {
  scared: "scared", fear: "scared", surprised: "surprised", amazed: "amazed", sleep: "sleepy", tired: "tired",
  electric: "electric", proud: "success", success: "success", cheerful: "happy", laughing: "happy",
  enthusiastic: "excited", confused: "confused", oops: "embarrassed", welcoming: "welcoming",
  loving: "loving", grateful: "grateful", thoughtful: "thinking", curious: "attentive", attentive: "attentive",
  impatient: "impatient", waiting: "bored", boredom: "bored", understanding: "yes_understanding",
  helpful: "helpful", yes: "yes", no: "no", sad: "sad", relief: "relief",
};

/** The gesture-only message for a move of the game, or null when there is no fitting tool. */
export function composeGesture({ move, category, alone = false }) {
  if (!move || (!alone && !GESTURE_CATEGORIES.has(category))) return null;
  const base = String(move).replace(/[0-9]+$/, "");
  const order = base === "dance"
    ? "appelle l'outil dance"
    : EMOTION_INTENTS[base] && `appelle l'outil play_emotion avec l'émotion « ${EMOTION_INTENTS[base]} »`;
  return order ? `[LABO] Silence. Ne dis rien. Fais seulement un geste : ${order}.` : null;
}

/** The head-turn message. `where`: "screen", "away" or "front"; `screenSide`: the robot's "left" or "right". */
export function composeLook({ where, screenSide = "left" }) {
  const other = screenSide === "right" ? "left" : "right";
  const direction = { screen: screenSide === "right" ? "right" : "left", away: other, front: "front" }[where];
  if (!direction) return null;
  return `[LABO] Silence. Ne dis rien. Tourne seulement la tête : appelle l'outil move_head avec la direction « ${direction} ».`;
}

/** Categories the Docteur stays silent on: the screen shows them better and faster. */
export const isSilent = (category) => typeof category === "string" && category.startsWith("color_");

/** The message sent to the persona for one line of the game. */
export function composeEvent({ text, category, detail }) {
  const situation = SITUATIONS[category];
  const parts = ["[LABO]"];
  if (situation) parts.push(situation.what);
  if (detail) parts.push(`${String(detail).trim().replace(/[.\s]+$/, "")}.`);
  parts.push(`${!situation || situation.info ? "À annoncer" : "Idée"} : ${text.trim()}`);
  return parts.join(" ");
}

/** JSON-RPC over WebSocket with reconnection. Never throws from `on`; `call` rejects on failure. */
export function createRpc({ url, log = console, WebSocketImpl = globalThis.WebSocket, retryMs = 1500 }) {
  let ws = null;
  let opening = null;
  let closed = false;
  let counter = 0;
  const pending = new Map();
  const listeners = new Map();

  function open() {
    if (ws && ws.readyState === 1) return Promise.resolve();
    if (opening) return opening;
    opening = new Promise((resolve, reject) => {
      const socket = new WebSocketImpl(url);
      let opened = false;
      socket.onopen = () => {
        opened = true;
        ws = socket;
        opening = null;
        resolve();
      };
      socket.onmessage = (ev) => {
        let msg;
        try {
          msg = JSON.parse(ev.data);
        } catch {
          return;
        }
        if (msg.id != null && pending.has(msg.id)) {
          const p = pending.get(msg.id);
          pending.delete(msg.id);
          clearTimeout(p.timer);
          if (msg.error) p.reject(Object.assign(new Error(msg.error.message ?? "rpc error"), { reason: msg.error.data?.reason }));
          else p.resolve(msg.result);
        } else if (typeof msg.method === "string") {
          for (const cb of listeners.get(msg.method) ?? []) {
            try {
              cb(msg.params ?? {});
            } catch (err) {
              log.warn?.(`[docteur] listener for ${msg.method} failed: ${err.message}`);
            }
          }
        }
      };
      socket.onerror = () => {};
      socket.onclose = () => {
        if (ws === socket) ws = null;
        opening = null;
        for (const p of pending.values()) {
          clearTimeout(p.timer);
          p.reject(new Error("rpc connection closed"));
        }
        pending.clear();
        if (!opened) reject(new Error(`cannot reach ${url}`));
        // Notifications must keep flowing: come back on our own.
        if (!closed) setTimeout(() => open().catch(() => {}), retryMs).unref?.();
      };
    });
    return opening;
  }

  return {
    get connected() {
      return Boolean(ws && ws.readyState === 1);
    },
    open,
    async call(method, params = {}, timeoutMs = 8000) {
      await open();
      const id = `game-${++counter}`;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(id);
          reject(new Error(`rpc timeout: ${method}`));
        }, timeoutMs);
        pending.set(id, { resolve, reject, timer });
        ws.send(JSON.stringify({ jsonrpc: "2.0", id, method, params }));
      });
    },
    on(method, cb) {
      if (!listeners.has(method)) listeners.set(method, new Set());
      listeners.get(method).add(cb);
      return () => listeners.get(method)?.delete(cb);
    },
    close() {
      closed = true;
      ws?.close();
    },
  };
}

/**
 * Same interface as the TTS bridge (bridge.js), plus `mic`.
 * `persona`: { name, instructions, tools, voice, greeting }.
 */
export function createDocteurBridge({
  rpc,
  robot,
  persona,
  appName = "reachy_mini_conversation_app",
  screenSide = "left",
  log = console,
  now = () => Date.now(),
  timings = {},
}) {
  const t = {
    startWithinMs: 7000, silenceMs: 500, maxMs: 25000, tickMs: 80, silentLineMs: 450, gestureMs: 2000,
    retryStartMs: 5000, listenMs: 10000, listenMoreMs: 6000, listenMaxMs: 25000, ...timings,
  };
  let closed = false;
  let ready = false;
  let lastLevelAt = 0;
  let speaking = false;
  let transcript = null; // last final assistant transcript since the current say
  let generation = 0; // each say bumps it; an older say stops waiting
  let toolRuns = 0; // tool results seen, to know a requested gesture has started
  let saying = 0; // lines being said right now
  let looking = Promise.resolve(); // head turns in flight; a line waits for them
  let childSpeaking = false; // the app hears someone right now (microphone open)
  let childSpoke = false; // someone has finished a sentence since the microphone opened

  rpc.on("conversation.level", (p) => {
    if (p.role !== "assistant") return;
    lastLevelAt = now();
    speaking = true;
  });
  rpc.on("conversation.activity", (p) => {
    if (p.reason === "tool_result_ready") toolRuns++;
    if (p.reason === "user_speech_started") childSpeaking = true;
    if (p.reason === "user_speech_stopped") {
      childSpeaking = false;
      childSpoke = true;
    }
  });
  rpc.on("conversation.transcript", (p) => {
    if (p.role === "assistant" && p.final) transcript = String(p.text ?? "");
  });

  async function waitForApp(deadlineMs) {
    const until = now() + deadlineMs;
    for (;;) {
      try {
        const status = await rpc.call("conversation.status", {}, 4000);
        if (status?.backend_connected) return status;
      } catch {
        /* the app is still starting */
      }
      if (now() > until) throw new Error("the conversation app did not become ready");
      await sleep(1500);
    }
  }

  // Says one line: an optional gesture message first, then the line, then waits for the end of his speech.
  async function sayNow(text, meta, mine, answer) {
    // A gesture first, as its own message, then the line once the tool has run.
    const gesture = composeGesture({ move: meta.gesture, category: meta.category });
    if (gesture) {
      const before = toolRuns;
      const askedAt = now();
      try {
        await rpc.call("conversation.say", { text: gesture });
        while (toolRuns === before && now() - askedAt < t.gestureMs && mine === generation) await sleep(t.tickMs);
      } catch (err) {
        log.warn?.(`[docteur] gesture failed: ${err.message}`);
      }
      if (mine !== generation) return answer;
    }
    speaking = false;
    transcript = null;
    const startedAt = now();
    try {
      await rpc.call("conversation.say", { text: composeEvent({ text, ...meta }) });
    } catch (err) {
      log.warn?.(`[docteur] say failed: ${err.message}`);
      return { ...answer, robot: "mock", durationMs: Math.min(6000, 400 + text.length * 55) };
    }
    await untilQuiet(mine, startedAt);
    return { ...answer, transcript };
  }

  // Waits until he has finished speaking (or chose to stay silent, or a newer line took over).
  async function untilQuiet(mine, startedAt) {
    for (;;) {
      await sleep(t.tickMs);
      if (mine !== generation) break; // a newer line took over
      const elapsed = now() - startedAt;
      if (elapsed > t.maxMs) break;
      if (!speaking) {
        if (elapsed > t.startWithinMs) break; // he chose to stay silent
        continue;
      }
      const quietFor = now() - lastLevelAt;
      if (quietFor > t.silenceMs && (transcript !== null || quietFor > 3 * t.silenceMs)) break;
    }
  }

  const bridge = {
    voice: "docteur",
    get robotState() {
      return ready ? "live" : "mock";
    },

    // Makes sure the conversation app runs on the robot with the game persona, mic muted. Never throws.
    async start() {
      try {
        const app = await robot.currentApp();
        const running = app?.info?.name === appName && app?.state === "running";
        if (!running) {
          if (app?.info?.name && app.info.name !== appName) {
            log.warn?.(`[docteur] replacing the app running on the robot: ${app.info.name}`);
          }
          await robot.startApp(appName);
          log.info?.("[docteur] starting the conversation app on the robot...");
        }
        await waitForApp(90000);
        await rpc.call("personalities.save", {
          name: persona.name,
          instructions: persona.instructions,
          tools_text: persona.tools,
          voice: persona.voice,
          greeting: persona.greeting,
        });
        await rpc.call("personalities.apply", { name: `user_personalities/${persona.name}`, persist: false }, 20000);
        await waitForApp(30000);
        await rpc.call("conversation.mic", { muted: true });
        ready = true;
        log.info?.(`[docteur] ready: persona ${persona.name}, microphone muted`);
      } catch (err) {
        ready = false;
        if (closed) return;
        // A slow or rebooting robot must not leave the whole session silent: try again.
        log.warn?.(`[docteur] not available yet, the game is silent meanwhile, retrying: ${err.message}`);
        setTimeout(() => bridge.start(), t.retryStartMs).unref?.();
      }
    },

    // Leaves the app running, with its microphone back on.
    async shutdown() {
      closed = true;
      try {
        if (rpc.connected) await rpc.call("conversation.mic", { muted: false }, 3000);
      } catch {
        /* nothing more to do */
      }
      rpc.close();
    },

    // Tells the Docteur what happened and resolves once he has finished speaking.
    async say(text, meta = {}) {
      const mine = ++generation;
      const answer = { durationMs: 0, audioUrl: null, robot: bridge.robotState, voice: "docteur" };
      if (isSilent(meta.category)) {
        await sleep(t.silentLineMs);
        return answer;
      }
      if (!ready) return { ...answer, durationMs: Math.min(6000, 400 + text.length * 55) };
      saying++;
      try {
        await looking; // never cut a head turn short
        return await sayNow(text, meta, mine, answer);
      } finally {
        saying--;
      }
    },

    // Opens the microphone for one child's answer, closes it as soon as the child has finished (so
    // nobody talks over the reply), and resolves once the Docteur has answered. `heard` is false
    // when nobody spoke within `timeoutMs`. What the child said never leaves the robot's app.
    async listen({ timeoutMs = t.listenMs } = {}) {
      const answer = { heard: false, robot: bridge.robotState, voice: "docteur" };
      if (!ready) return answer;
      const mine = ++generation;
      saying++;
      try {
        await looking;
        speaking = false;
        transcript = null;
        childSpeaking = false;
        childSpoke = false;
        try {
          await rpc.call("conversation.mic", { muted: false }, 3000);
        } catch (err) {
          log.warn?.(`[docteur] listen failed: ${err.message}`);
          return answer;
        }
        const openedAt = now();
        let deadline = openedAt + timeoutMs;
        try {
          for (;;) {
            await sleep(t.tickMs);
            if (mine !== generation) break; // stopped, or a line took over
            if (childSpoke || speaking) break; // the child has finished, or he is already answering
            // A child in the middle of a sentence is never cut, up to a hard limit.
            if (childSpeaking) deadline = Math.min(Math.max(deadline, now() + t.listenMoreMs), openedAt + t.listenMaxMs);
            if (now() > deadline) break;
          }
        } finally {
          await rpc.call("conversation.mic", { muted: true }, 3000).catch(() => {});
        }
        if (mine !== generation || !(childSpoke || speaking)) return answer;
        await untilQuiet(mine, now());
        return { ...answer, heard: true, transcript };
      } finally {
        saying--;
      }
    },

    // A head turn is its own message too. It never interrupts a line: asked while he speaks, it is dropped.
    look(where) {
      const message = composeLook({ where, screenSide });
      if (!ready || !message || saying > 0) return { ok: false };
      looking = looking.then(async () => {
        const before = toolRuns;
        const askedAt = now();
        try {
          await rpc.call("conversation.say", { text: message });
          while (toolRuns === before && now() - askedAt < t.gestureMs) await sleep(t.tickMs);
        } catch (err) {
          log.warn?.(`[docteur] look failed: ${err.message}`);
        }
      });
      return { ok: true };
    },

    // A silent gesture, on its own (the title screen uses it between two lines). During the game a
    // gesture travels with its line (`meta.gesture` of `say`). Asked while he speaks, it is dropped.
    emote(move) {
      const message = composeGesture({ move, alone: true });
      if (!ready || !message || saying > 0) return { ok: false, robot: bridge.robotState };
      looking = looking.then(async () => {
        const before = toolRuns;
        const askedAt = now();
        try {
          await rpc.call("conversation.say", { text: message });
          while (toolRuns === before && now() - askedAt < t.gestureMs) await sleep(t.tickMs);
        } catch (err) {
          log.warn?.(`[docteur] gesture failed: ${err.message}`);
        }
      });
      return { ok: true, robot: bridge.robotState };
    },

    async stop() {
      generation++;
      try {
        if (ready) await rpc.call("conversation.interrupt", {}, 3000);
      } catch {
        /* nothing to stop */
      }
      return { ok: true };
    },

    async prewarm() {
      return { ok: true, count: 0 };
    },

    // Push-to-talk: the microphone is open only while `on` is true.
    async mic(on) {
      try {
        const out = await rpc.call("conversation.mic", { muted: !on }, 3000);
        return { ok: true, muted: Boolean(out?.muted) };
      } catch (err) {
        log.warn?.(`[docteur] mic failed: ${err.message}`);
        return { ok: false, muted: true };
      }
    },
  };
  return bridge;
}
