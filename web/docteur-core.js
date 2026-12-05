// The Docteur's voice, shared by the Node server (server/docteur.js) and the page when it runs inside
// the Reachy Mini app (web/robot-rpc.js). Nothing here knows Node or the DOM: it talks JSON-RPC to
// Pollen's conversation app over a WebSocket (`globalThis.WebSocket`, Node 22 and every browser).
//
// The game never sends words to be read aloud; it tells the app what just happened in the lab
// (`conversation.say`), and the persona answers in its own voice. The microphone is muted while the
// game runs.
//
// Verified on the real robot (conversation app 1.3.0, 2026-12-05):
//  - JSON-RPC over WebSocket at ws://<robot>:7860/rpc.
//  - `conversation.say {text}` interrupts the current speech, then the model
//    answers the text as a turn: first sound about 0.7 s later.
//  - While he speaks the app broadcasts `conversation.level {role:"assistant"}`
//    about every 80 ms, and `conversation.transcript {final:true}` once the
//    sentence is generated (sound may still be playing).
//  - Asking for a gesture in the same message makes him call the tool and say
//    nothing. So, with Pollen's app, a gesture is its own message (« gesture only,
//    say nothing »), sent just before the line: the tool runs about 0.5 s later,
//    then he speaks.
//  - A move started through the daemon while the app runs is almost cancelled
//    by the app (a dance moved the head by about 5 degrees): gestures go
//    through the app, never through the daemon.
//
// Two ways to move him (`motion`):
//  - "messages" (the Node server with Pollen's app): silent messages, his own tools make the move;
//  - "game" (inside the Reachy Mini app, a fork of Pollen's): `game.emote` and `game.look` move him
//    at once, without a model turn.

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// What each kind of line means is told to the persona in the language pack
// (content/<lang>/docteur.json, `situations`). These categories carry something the children
// must hear exactly (colours, order, numbers, keys): they are announced, the others are ideas.
const INFO = new Set([
  "menu", "mode_recette", "mode_piege", "mode_memoire", "mode_invention", "invent_nothing", "mode_libre",
  "intro", "piege_doubt", "turn", "ask_shake", "memory_watch", "memory_your_turn", "memory_record",
  "libre_invite", "next_team", "back_to_title",
]);

/** Every category the pack must describe in `situations`: the lines of the game (but colour names), plus these two. */
export const EXTRA_SITUATIONS = ["intro", "reaction"];

/** Replaces `{name}` placeholders; an unknown one stays as it is. */
export const fillText = (template, vars) =>
  String(template).replace(/\{(\w+)\}/g, (m, key) => (vars[key] != null ? String(vars[key]) : m));

// The moments worth a gesture. Frequent lines (a pour, a turn) get none: with Pollen's app each
// gesture costs a model turn, and the app already moves him while he talks.
const GESTURE_CATEGORIES = new Set([
  "reaction", "forbidden_hit", "memory_fail", "memory_record", "libre_new", "welcome", "goodbye",
]);

/** The move to play with a line, or null: a strong moment only, unless the gesture is asked `alone`. */
export const gestureMove = ({ move, category, alone = false }) =>
  move && (alone || GESTURE_CATEGORIES.has(category)) ? String(move) : null;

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

/**
 * The gesture-only message for a move of the game, or null when there is no fitting tool.
 * `texts`: the docteur.json of the language pack, here and below.
 */
export function composeGesture({ move, category, alone = false }, texts) {
  if (!gestureMove({ move, category, alone })) return null;
  const base = String(move).replace(/[0-9]+$/, "");
  const order = base === "dance"
    ? texts.gestureDance
    : EMOTION_INTENTS[base] && fillText(texts.gestureEmotion, { emotion: EMOTION_INTENTS[base] });
  return order ? `[LABO] ${fillText(texts.gesture, { ordre: order })}` : null;
}

const LOOKS = ["screen", "away", "front"];

/** The head-turn message. `where`: "screen", "away" or "front"; `screenSide`: the robot's "left" or "right". */
export function composeLook({ where, screenSide = "left" }, texts) {
  const other = screenSide === "right" ? "left" : "right";
  const direction = { screen: screenSide === "right" ? "right" : "left", away: other, front: "front" }[where];
  if (!direction) return null;
  return `[LABO] ${fillText(texts.look, { direction })}`;
}

/** Categories the Docteur stays silent on: the screen shows them better and faster. */
export const isSilent = (category) => typeof category === "string" && category.startsWith("color_");

/** The message sent to the persona for one line of the game. */
export function composeEvent({ text, category, detail }, texts) {
  const situation = Object.hasOwn(texts.situations ?? {}, category) ? texts.situations[category] : null;
  const parts = ["[LABO]"];
  if (situation) parts.push(situation);
  if (detail) parts.push(`${String(detail).trim().replace(/[.\s]+$/, "")}.`);
  parts.push(fillText(!situation || INFO.has(category) ? texts.announce : texts.idea, { texte: text.trim() }));
  return parts.join(" ");
}

/**
 * JSON-RPC over WebSocket with reconnection. Never throws from `on`; `call` rejects on failure.
 * Listeners of `rpc.open` hear every (re)connection.
 */
export function createRpc({ url, log = console, WebSocketImpl = globalThis.WebSocket, retryMs = 1500 }) {
  let ws = null;
  let opening = null;
  let closed = false;
  let counter = 0;
  const pending = new Map();
  const listeners = new Map();

  function dispatch(method, params) {
    for (const cb of listeners.get(method) ?? []) {
      try {
        cb(params);
      } catch (err) {
        log.warn?.(`[docteur] listener for ${method} failed: ${err.message}`);
      }
    }
  }

  function open() {
    if (ws && ws.readyState === 1) return Promise.resolve();
    if (closed) return Promise.reject(new Error("rpc closed"));
    if (opening) return opening;
    opening = new Promise((resolve, reject) => {
      const socket = new WebSocketImpl(url);
      let opened = false;
      socket.onopen = () => {
        opened = true;
        ws = socket;
        opening = null;
        resolve();
        dispatch("rpc.open", {});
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
          dispatch(msg.method, msg.params ?? {});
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
        // Notifications must keep flowing: come back on our own, unless closed meanwhile.
        if (!closed) setTimeout(() => closed || open().catch(() => {}), retryMs).unref?.();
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
 * What the game asks of the Docteur once the app runs with his persona: say, listen, look, emote,
 * stop, mic. Starting the app and applying the persona is the caller's work (server/docteur.js, or
 * web/robot-rpc.js inside the app), which sets `ready` once done.
 *
 * `texts()`: the docteur.json of the current language. `screenSide`: the side of the robot the
 * screen is on, from the robot's point of view. `motion`: "messages" or "game" (see the top).
 */
export function createDocteurVoice({
  rpc,
  texts,
  motion = "messages",
  screenSide = "left",
  log = console,
  now = () => Date.now(),
  timings = {},
}) {
  const t = {
    startWithinMs: 7000, silenceMs: 500, maxMs: 25000, tickMs: 80, silentLineMs: 450, gestureMs: 2000,
    listenMs: 10000, listenMoreMs: 6000, listenMaxMs: 25000, statusEveryMs: 1500, ...timings,
  };
  const game = motion === "game";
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

  const robotState = () => (ready ? "live" : "mock");
  const guess = (text) => Math.min(6000, 400 + text.length * 55); // how long a line takes, when he cannot say it

  // Resolves once the app's conversation backend is connected; throws after `deadlineMs`.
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
      await sleep(t.statusEveryMs);
    }
  }

  // A move inside the app: the call returns at once, the robot moves on its own.
  function gameMove(method, params) {
    rpc.call(method, params, 3000).catch((err) => log.warn?.(`[docteur] ${method} failed: ${err.message}`));
  }

  // Says one line: an optional gesture first, then the line, then waits for the end of his speech.
  async function sayNow(text, meta, mine, answer) {
    if (game) {
      const move = gestureMove({ move: meta.gesture, category: meta.category });
      if (move) gameMove("game.emote", { move });
    } else {
      // A gesture first, as its own message, then the line once the tool has run.
      const gesture = composeGesture({ move: meta.gesture, category: meta.category }, texts());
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
    }
    speaking = false;
    transcript = null;
    const startedAt = now();
    try {
      await rpc.call("conversation.say", { text: composeEvent({ text, ...meta }, texts()) });
    } catch (err) {
      log.warn?.(`[docteur] say failed: ${err.message}`);
      return { ...answer, robot: "mock", durationMs: guess(text) };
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

  // With Pollen's app, a head turn or a gesture alone is a silent message, once the line in
  // progress (if any) is over; then a little time for his tool to start.
  function afterLines(message, what) {
    looking = looking.then(async () => {
      const before = toolRuns;
      const askedAt = now();
      try {
        await rpc.call("conversation.say", { text: message });
        while (toolRuns === before && now() - askedAt < t.gestureMs) await sleep(t.tickMs);
      } catch (err) {
        log.warn?.(`[docteur] ${what} failed: ${err.message}`);
      }
    });
  }

  return {
    get ready() {
      return ready;
    },
    set ready(on) {
      ready = Boolean(on);
    },
    get robotState() {
      return robotState();
    },
    waitForApp,

    // Tells the Docteur what happened and resolves once he has finished speaking.
    async say(text, meta = {}) {
      const mine = ++generation;
      const answer = { durationMs: 0, audioUrl: null, robot: robotState(), voice: "docteur" };
      if (isSilent(meta.category)) {
        await sleep(t.silentLineMs);
        return answer;
      }
      if (!ready) return { ...answer, durationMs: guess(text) };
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
    // when nobody spoke within `timeoutMs`. What the child says is sent, by the robot's app, to its
    // cloud voice service, which answers; the game writes none of it anywhere.
    async listen({ timeoutMs = t.listenMs } = {}) {
      const answer = { heard: false, robot: robotState(), voice: "docteur" };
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

    // A head turn: "screen", "away" or "front". Inside the app it moves him at once, even while he
    // speaks. With Pollen's app it is a message that never interrupts a line: asked while he
    // speaks, it is dropped. `side`: the screen's side for this turn, else `screenSide`.
    look(where, side) {
      const screen = side === "left" || side === "right" ? side : screenSide;
      if (game) {
        if (!LOOKS.includes(where)) return { ok: false };
        gameMove("game.look", { where, screen_side: screen });
        return { ok: true };
      }
      const message = composeLook({ where, screenSide: screen }, texts());
      if (!ready || !message || saying > 0) return { ok: false };
      afterLines(message, "look");
      return { ok: true };
    },

    // A gesture on its own (the title screen uses it between two lines). During the game a gesture
    // travels with its line (`meta.gesture` of `say`). With Pollen's app it is dropped while he speaks.
    emote(move) {
      if (game) {
        if (typeof move !== "string" || !move) return { ok: false, robot: robotState() };
        gameMove("game.emote", { move });
        return { ok: true, robot: robotState() };
      }
      const message = composeGesture({ move, alone: true }, texts());
      if (!ready || !message || saying > 0) return { ok: false, robot: robotState() };
      afterLines(message, "gesture");
      return { ok: true, robot: robotState() };
    },

    // Cuts his speech; inside the app, the moves in progress or waiting too (`game.stop`).
    async stop() {
      generation++;
      const stops = [];
      if (ready) stops.push(rpc.call("conversation.interrupt", {}, 3000));
      if (game) stops.push(rpc.call("game.stop", {}, 3000));
      await Promise.allSettled(stops); // nothing to stop, or an app without game.stop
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
}
