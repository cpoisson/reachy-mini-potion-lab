// Game engine of the potion lab. No DOM, no network, no timers: everything
// goes through `io` (see docs/specs/contract.md, route C).
//
// What the engine needs from `io` beyond the contract wording:
//  - inputs that arrive while nobody waits (during a speech or an animation)
//    are kept by `io` in a buffer, and `io.nextInput({ timeoutMs: 0 })`
//    returns the oldest buffered input at once, or null when there is none,
//    without ever waiting. The engine drains that buffer before every real
//    wait, which is how "inputs during speech are dropped, not queued" is done.
//    (An io that simply discards such inputs works too.)
//  - `io.nextInput({ timeoutMs: n, verdict })` with n > 0 returns the next input, or
//    null after n ms of silence. An io may also buffer `{ type: "stir" }` (someone played but
//    nothing was handed over: a refused voice action, a key during a line); it only resets the
//    count of idle reminders below. `verdict(input)` says, without side effects, what this wait
//    would do with an input: "ok" (taken), or a refusal: "not_now" (not wanted now),
//    "already_poured" (Libre: that potion is already in the flask), "unknown" (a game the menu
//    does not offer). An io may use it to test an input before handing it over (voice play,
//    web/voice-play.js); keys are handed over whatever it says, as before.

import { validateContent, normalizeContent, MODE_IDS } from "./validate.js";
import { numberWords } from "./words.js";

/** Keys of `io.store`. */
export const STORE_KEYS = {
  grimoire: "reachy.grimoire",        // array of reaction ids found in Libre
  memoryRecord: "reachy.memoryRecord", // number: longest sequence replayed
};

// recette, piege, memoire, libre, invention on keys 1 to 5. Their label and hint come from the
// language pack (content.modes). Invention is offered only when the io can listen to a child
// (io.listen, the Docteur voice).
export const MODES = MODE_IDS.map((id, i) => ({ key: String(i + 1), id }));

const PRAISE_PROBABILITY = 0.4; // good_pour is not systematic (with keys; by voice every pour gets a line)
const MAX_DRAIN = 200;
const MEMORY_START = 2;
const LIBRE_MIN = 2; // potions needed before the shake
const LIBRE_MAX = 3;
const LISTEN_MS = 10000; // how long the microphone waits for a child to start speaking
const LISTEN_TRIES = 2;
const ROUND_PAUSE_MS = 2500; // time to look at the result before the next child is called
const AUTO_POUR_PAUSE_MS = 600; // Piège: between two potions the Docteur pours himself
const INVENT_INGREDIENTS = 2;
// Nobody plays: after this many idle reminders in a row with no input of any kind (a silent
// wait of idleMs, or a silent answer in Invention), the Docteur says `back_to_title` and the game
// goes back to the title screen (io.title), where the microphone is never open. In both ways of
// playing; without io.title, the reminders go on as before.
export const IDLE_REMINDERS_BEFORE_TITLE = 3;

class Quit extends Error {}   // io.signal aborted
class ToMenu extends Error {} // {type:"menu"} received
class ToTitle extends Error {} // nobody plays: back to the title screen

export async function runGame(io, content) {
  const problems = validateContent(content, content?.emotions);
  if (problems.length > 0) {
    throw new Error(`Invalid game content (${problems.length} problem${problems.length > 1 ? "s" : ""}):\n- ${problems.join("\n- ")}`);
  }
  const c = normalizeContent(content);
  const { lab } = io;
  const signal = io.signal ?? new AbortController().signal;
  const players = Math.max(1, Math.floor(c.settings.players));
  const idleMs = c.settings.idleMs;
  // Voice play (settings.playMode "voice"): the child speaks, the Docteur chooses the game, pours
  // and shakes for him (the space bar still shakes), so every pour of Recette and Libre gets a
  // spoken line; nothing else changes.
  const voicePlay = c.settings.playMode === "voice";
  const potionIds = c.potions.map((p) => p.id);
  const spokenName = new Map(c.potions.map((p) => [p.id, p.spoken ?? p.label ?? p.id]));
  const reactionById = new Map(c.reactions.map((r) => [r.id, r]));
  const fallback = c.reactions.find((r) => r.combo == null);
  const byCombo = new Map(c.reactions.filter((r) => r.combo).map((r) => [comboKey(r.combo), r]));
  const grimoireTotal = byCombo.size;
  const modes = MODES.filter((m) => m.id !== "invention" || typeof io.listen === "function")
    .map((m) => ({ ...m, label: c.modes[m.id].label, hint: c.modes[m.id].hint }));

  const st = { turn: 1, record: 0, discovered: new Set() };
  const lastVariant = new Map();

  // ---- abort handling: every wait goes through guard() --------------------
  const QUIT = Symbol("quit");
  let onAbort;
  const abortP = new Promise((resolve) => {
    if (signal.aborted) resolve(QUIT);
    else {
      onAbort = () => resolve(QUIT);
      signal.addEventListener("abort", onAbort, { once: true });
    }
  });
  async function guard(promise) {
    if (signal.aborted) throw new Quit();
    const p = Promise.resolve(promise);
    p.catch(() => {}); // a late rejection of the loser must not go unhandled
    const v = await Promise.race([p, abortP]);
    if (v === QUIT || signal.aborted) throw new Quit();
    return v;
  }

  // ---- helpers ------------------------------------------------------------
  function comboKey(ids) {
    return [...ids].sort().join("+");
  }
  function randInt(n) {
    return Math.min(n - 1, Math.max(0, Math.floor(io.random() * n)));
  }
  const labNow = (name, ...args) => {
    const r = lab[name](...args);
    if (r && typeof r.catch === "function") r.catch(() => {});
  };
  const labWait = (name, ...args) => guard(lab[name](...args));

  function fill(text, vars = {}) {
    return text.replace(/\{(\w+)\}/g, (m, key) => {
      if (key === "numero") return numberWords(vars.numero ?? st.turn, c.numbers);
      if (key === "record") return numberWords(vars.record ?? st.record, c.numbers);
      if (vars[key] != null) return String(vars[key]);
      return m;
    });
  }
  // Random variant, never the same twice in a row for a given key.
  function pickVariant(key, variants) {
    let i = randInt(variants.length);
    if (variants.length > 1 && lastVariant.get(key) === i) i = (i + 1) % variants.length;
    lastVariant.set(key, i);
    return variants[i];
  }

  /** Say a text, the emotion starting just before. Never two at once (always awaited). */
  async function sayText(text, emotion) {
    if (signal.aborted) throw new Quit();
    if (emotion) {
      try {
        Promise.resolve(io.emote(emotion)).catch(() => {});
      } catch { /* a failing gesture never blocks the game */ }
    }
    try {
      await guard(io.say(text));
    } catch (e) {
      if (e instanceof Quit || signal.aborted) throw new Quit();
      // a failing voice never blocks the game
    }
  }
  async function speak(category, vars) {
    const line = c.lines[category];
    await sayText(fill(pickVariant(category, line.variants), vars), line.emotion ?? null);
  }

  let lastPraised = false;
  async function maybePraise() {
    if (!lastPraised && io.random() < PRAISE_PROBABILITY) {
      lastPraised = true;
      await speak("good_pour");
    } else {
      lastPraised = false;
    }
  }

  // ---- turn-taking ----------------------------------------------------------
  // The screen shows the child whose turn it is before every pour (setTurn).
  // In every game one child plays a whole round, so the turn moves once, at its end,
  // and carries on from one round to the next. A round is one recipe (Recette, Piège),
  // one mix with its shake (Libre), one question with its answer and shake (Invention),
  // or one whole memory game, from the first sequence to the mistake (Mémoire).
  // The Docteur calls the child out loud once per round, at its start; the pours
  // rely on the screen. With a single player nobody needs calling.
  async function startRoundTurn() {
    labNow("setTurn", st.turn);
    if (players > 1) await speak("turn", { numero: st.turn });
  }
  const showTurn = () => labNow("setTurn", st.turn);
  const nextTurn = () => { st.turn = (st.turn % players) + 1; };

  // ---- input ---------------------------------------------------------------
  // Idle reminders in a row with no input of any kind (see IDLE_REMINDERS_BEFORE_TITLE).
  const canLeave = typeof io.title === "function";
  let quiet = 0;
  // Nothing came for a while: after enough of these, he says so and the game leaves for the title.
  async function silence() {
    quiet++;
    if (canLeave && quiet >= IDLE_REMINDERS_BEFORE_TITLE) {
      quiet = 0;
      await speak("back_to_title");
      throw new ToTitle();
    }
  }

  // Drop whatever arrived while we were speaking or animating. A menu request
  // is the one thing that is never dropped.
  async function drain({ menu = true } = {}) {
    let sawMenu = false;
    for (let i = 0; i < MAX_DRAIN; i++) {
      const x = await guard(io.nextInput({ timeoutMs: 0 }));
      if (!x) break;
      quiet = 0; // someone played meanwhile
      if (x.type === "menu") sawMenu = true;
    }
    if (sawMenu && menu === true) throw new ToMenu();
    return sawMenu;
  }

  // Wait for an accepted input. Others are ignored. After idleMs of silence,
  // one reminder line, then wait again (so at most one per idleMs); after the
  // IDLE_REMINDERS_BEFORE_TITLE-th in a row, back to the title screen (silence()).
  // `menu`: true leaves for the menu, false ignores the request, "return" hands it to the caller.
  // `verdict`: what is accepted now, told to the io (see the top); by default `accept`, which must
  // then have no side effect.
  async function awaitInput(accept, { idle = "idle", menu = true, prompt = null, verdict = null } = {}) {
    const own = verdict ?? ((x) => (accept(x) ? "ok" : "not_now"));
    // « Something else »: a menu request is taken wherever it leaves for the menu (not on the menu).
    const judge = (x) => (x?.type === "menu" ? (menu === true ? "ok" : "not_now") : own(x));
    if (prompt) labNow("setPrompt", prompt);
    try {
      for (;;) {
        if ((await drain({ menu })) && menu === "return") return { type: "menu" };
        const x = await guard(io.nextInput({ timeoutMs: idleMs, verdict: judge }));
        if (!x) {
          // An input refused during the wait was kept by the io: it is no silence.
          if ((await drain({ menu })) && menu === "return") return { type: "menu" };
          await speak(idle);
          await silence();
          continue;
        }
        quiet = 0;
        if (x.type === "menu") {
          if (menu === "return") return x;
          if (menu) throw new ToMenu();
          continue;
        }
        if (accept(x)) return x;
      }
    } finally {
      if (prompt) labNow("setPrompt", null); // input received, or wait abandoned (menu, abort)
    }
  }
  // The end of a round asks for no key: a short pause to look at the result, then the game goes
  // on with the next child. Échap during the pause still leaves for the menu.
  async function endOfRound() {
    await guard(io.sleep(ROUND_PAUSE_MS));
    await drain();
  }
  const isPotion = (x) => x.type === "potion" && potionIds.includes(x.potionId);
  const isShake = (x) => x.type === "shake";

  // ---- store ---------------------------------------------------------------
  async function loadState() {
    try {
      const rec = Number(await guard(io.store.get(STORE_KEYS.memoryRecord)));
      st.record = Number.isFinite(rec) && rec > 0 ? Math.floor(rec) : 0;
    } catch (e) { if (e instanceof Quit) throw e; }
    try {
      const g = await guard(io.store.get(STORE_KEYS.grimoire));
      if (Array.isArray(g)) {
        for (const id of g) {
          const r = reactionById.get(id);
          if (r && r.combo) st.discovered.add(id);
        }
      }
    } catch (e) { if (e instanceof Quit) throw e; }
  }
  async function save(key, value) {
    try { await guard(io.store.set(key, value)); } catch (e) { if (e instanceof Quit) throw e; }
  }

  // ---- reactions -------------------------------------------------------------
  // Effect, emotion and line start together; resolves when both are over.
  async function playReaction({ effect, emotion, text }) {
    const anim = guard(lab.react(effect));
    const speech = sayText(text, emotion);
    anim.catch(() => {});
    speech.catch(() => {});
    await Promise.all([anim, speech]);
  }
  async function playReactionOf(reaction, text) {
    await playReaction({
      effect: reaction.effect,
      emotion: reaction.emotion ?? null,
      text: text ?? fill(pickVariant(`reaction:${reaction.id}`, reaction.lines)),
    });
  }
  async function explode(category, vars) {
    const line = c.lines[category];
    await playReaction({
      effect: "explosion",
      emotion: line.emotion ?? null,
      text: fill(pickVariant(category, line.variants), vars),
    });
  }

  // ---- menu ----------------------------------------------------------------
  async function cleanScene() {
    labNow("setObjective", null);
    labNow("setTurn", null);
    labNow("setMode", null);
    await labWait("reset");
  }

  async function chooseMode() {
    labNow("setMode", null);
    labNow("setObjective", null);
    labNow("setTurn", null);
    // On the menu, Échap goes back to the title screen when the io has one (io.title resolves
    // when the children are back); then the menu is shown and announced again.
    const back = typeof io.title === "function";
    for (;;) {
      lab.showMenu(modes);
      await speak("menu");
      const offered = (i) => i.type === "mode" && modes.some((m) => m.key === String(i.key));
      let x;
      try {
        x = await awaitInput(offered, {
          menu: back ? "return" : false,
          verdict: (i) => (offered(i) ? "ok" : i.type === "mode" ? "unknown" : "not_now"),
        });
      } catch (e) {
        if (!(e instanceof ToTitle)) throw e;
        x = { type: "menu" }; // nobody chose a game: back to the title screen too
      }
      lab.showMenu(null);
      if (x.type !== "menu") return modes.find((m) => m.key === String(x.key));
      await guard(io.title());
    }
  }

  // ---- Recette and Piège ---------------------------------------------------
  function pickRecipe(trap, level, lastId) {
    const pool = c.recipes.filter((r) => (r.forbidden?.length > 0) === trap);
    let cands = [];
    for (let l = level; l >= 1 && cands.length === 0; l--) cands = pool.filter((r) => r.level === l);
    if (cands.length === 0) cands = pool;
    const fresh = cands.filter((r) => r.id !== lastId);
    const list = fresh.length > 0 ? fresh : cands;
    return list[randInt(list.length)];
  }

  async function recipeMode(trap) {
    let level = 1;
    let rounds = 0;
    let lastId = null;
    for (;;) {
      const recipe = pickRecipe(trap, level, lastId);
      lastId = recipe.id;
      const steps = recipe.steps;
      const forbidden = recipe.forbidden ?? [];
      // In Piège the Docteur is sure of every potion but the last: the screen shows a « ? » in its
      // place and no forbidden potion, and the last one is a gamble (see doubt()).
      const sure = trap ? steps.slice(0, -1) : steps;
      const objective = (done) => trap
        ? { steps: sure, done, forbidden: [], hidden: false, doubt: true }
        : { steps, done, forbidden, hidden: false };
      labNow("setObjective", objective(0));
      let done = 0;
      let warned = false;
      let boom = false;
      lastPraised = false;
      // Piège: the Docteur pours the potions he is sure of himself, while he reads the recipe out;
      // only the doubt is the child's.
      const autoPour = async () => {
        for (const potionId of sure) {
          await guard(io.sleep(AUTO_POUR_PAUSE_MS));
          await labWait("pour", potionId);
          lab.flashPotion(potionId, "ok");
          done++;
          labNow("setObjective", objective(done));
        }
      };
      if (trap) showTurn(); // the screen already shows whose round he pours for
      await Promise.all([sayText(fill(recipe.intro), null), trap ? autoPour() : null]);
      await startRoundTurn();
      while (done < sure.length) {
        showTurn();
        const { potionId } = await awaitInput(isPotion);
        if (potionId === sure[done]) {
          await labWait("pour", potionId);
          lab.flashPotion(potionId, "ok");
          done++;
          warned = false;
          labNow("setObjective", objective(done));
          if (done < sure.length) await (voicePlay ? speak("good_pour") : maybePraise());
        } else {
          // One gentle line per expected potion at most, then the hint (by voice, one per pour:
          // the child must hear that it did not work).
          lab.flashPotion(potionId, "bad");
          if (!warned || voicePlay) {
            warned = true;
            await speak("wrong_pour");
          }
          lab.flashPotion(sure[done], "hint");
        }
      }
      if (trap) boom = await doubt(sure, [steps[steps.length - 1], forbidden[0]]);

      if (!boom) {
        // Piège: the result comes at once, the Docteur shakes the flask himself.
        if (!trap) {
          await speak("ask_shake");
          await awaitInput(isShake, { prompt: "shake" });
        }
        await labWait("shake");
        const reaction = reactionById.get(recipe.reaction);
        await playReactionOf(reaction);
        if (reaction.effect !== "pschitt") await labWait("celebrate");
      }
      // One child plays the whole recipe, shake included; the next recipe is for the next child.
      // The level rises once everyone has played one, so nobody is alone with the easy recipes.
      nextTurn();
      rounds++;
      level = Math.min(3, 1 + Math.floor(rounds / players));
      await endOfRound();
      labNow("setObjective", null);
      await labWait("reset");
    }
  }

  // Piège: the Docteur has poured the potions he is sure of, and forgotten the last one and hesitates between two, the recipe's
  // last step and its forbidden potion. Which one explodes is drawn now, 50/50: neither the
  // recipe nor the screen tells. Both bottles stay marked until the child picks one; any other
  // potion is refused. Resolves true when the flask exploded.
  async function doubt(sure, candidates) {
    const bad = candidates[randInt(2)];
    labNow("setChoice", candidates);
    let potionId;
    try {
      await speak("piege_doubt", { premiere: spokenName.get(candidates[0]), seconde: spokenName.get(candidates[1]) });
      showTurn();
      ({ potionId } = await awaitInput((x) => {
        if (!isPotion(x)) return false;
        if (candidates.includes(x.potionId)) return true;
        lab.flashPotion(x.potionId, "bad");
        return false;
      }, { verdict: (x) => (isPotion(x) && candidates.includes(x.potionId) ? "ok" : "not_now") }));
    } finally {
      if (!signal.aborted) labNow("setChoice", null); // chosen, or left for the menu
    }
    await labWait("pour", potionId);
    if (potionId === bad) {
      await explode("forbidden_hit"); // « so it was the other one »
      return true;
    }
    lab.flashPotion(potionId, "ok");
    labNow("setObjective", { steps: [...sure, potionId], done: sure.length + 1, forbidden: [], hidden: false });
    await speak("piege_relief");
    return false;
  }

  // ---- Mémoire -------------------------------------------------------------
  async function memoryMode() {
    labNow("setRecord", st.record > 0 ? st.record : null);
    try {
      await memoryGames();
    } finally {
      labNow("setRecord", null);
    }
  }
  async function memoryGames() {
    const randomPotion = (not) => {
      const pool = potionIds.filter((id) => id !== not);
      return pool[randInt(pool.length)];
    };
    for (;;) { // one game
      const seq = [randomPotion(null)];
      while (seq.length < MEMORY_START) seq.push(randomPotion(seq[seq.length - 1]));
      let completed = 0;
      let first = true;
      lastPraised = false;
      for (;;) { // one round, the sequence grows after each success
        labNow("setObjective", { steps: [...seq], done: 0, forbidden: [], hidden: true });
        // The child is called before the sequence is shown: it is his to watch.
        if (first) await startRoundTurn();
        if (first) await speak("memory_watch");
        for (const id of seq) {
          lab.flashPotion(id, "hint");
          await speak(`color_${id}`);
          await guard(io.sleep(250));
        }
        if (first) await speak("memory_your_turn");
        first = false;

        let failed = false;
        for (let i = 0; i < seq.length; i++) {
          showTurn();
          const { potionId } = await awaitInput(isPotion);
          if (potionId !== seq[i]) {
            lab.flashPotion(potionId, "bad");
            failed = true;
            break;
          }
          await labWait("pour", potionId);
          lab.flashPotion(potionId, "ok");
          labNow("setObjective", { steps: [...seq], done: i + 1, forbidden: [], hidden: true });
        }

        if (failed) {
          const beaten = completed > st.record;
          if (beaten) {
            st.record = completed;
            await save(STORE_KEYS.memoryRecord, completed);
            labNow("setRecord", completed);
          }
          await explode(beaten ? "memory_record" : "memory_fail", { record: st.record });
          if (beaten) await labWait("celebrate");
          nextTurn(); // the next game is for the next child
          break;
        }
        completed = seq.length;
        await maybePraise();
        await labWait("reset");
        seq.push(randomPotion(seq[seq.length - 1]));
      }
      await endOfRound();
      labNow("setObjective", null);
      await labWait("reset");
    }
  }

  // ---- Libre ---------------------------------------------------------------
  function publishGrimoire() {
    labNow("setGrimoire", { discovered: [...st.discovered], total: grimoireTotal });
  }

  async function libreMode() {
    publishGrimoire();
    try {
      await libreRounds();
    } finally {
      // The grimoire is only shown in Libre. After an abort the engine touches nothing.
      if (!io.signal?.aborted) labNow("setGrimoire", null);
    }
  }
  async function libreRounds() {
    // The screen shows the places to fill: two are needed, the third is optional.
    const places = (poured) => labNow("setObjective", {
      steps: [...poured], done: poured.length, forbidden: [], hidden: false, slots: LIBRE_MAX, needed: LIBRE_MIN,
    });
    for (;;) {
      const poured = [];
      let asked = false;
      places(poured);
      showTurn();
      // One line calls the child and tells him what to do (the mode line only gave the aim).
      await speak("libre_invite", { numero: st.turn });
      for (;;) {
        showTurn();
        const x = await awaitInput((i) => isPotion(i) || isShake(i), {
          prompt: poured.length >= LIBRE_MIN ? "shake" : null,
          verdict: (i) => {
            if (isShake(i)) return poured.length >= LIBRE_MIN ? "ok" : "not_now";
            if (!isPotion(i)) return "not_now";
            if (poured.includes(i.potionId)) return "already_poured";
            return poured.length < LIBRE_MAX ? "ok" : "not_now";
          },
        });
        if (isShake(x)) {
          if (poured.length >= LIBRE_MIN) break;
          continue; // nothing to shake yet
        }
        if (poured.length >= LIBRE_MAX) {
          // a fourth pour: the fiole is full, ask for the shake (once)
          if (!asked) {
            asked = true;
            await speak("ask_shake");
          }
          continue;
        }
        if (poured.includes(x.potionId)) {
          lab.flashPotion(x.potionId, "bad");
          continue;
        }
        await labWait("pour", x.potionId);
        poured.push(x.potionId);
        places(poured);
        if (voicePlay) await speak("good_pour");
      }

      await labWait("shake");
      const found = byCombo.get(comboKey(poured));
      if (!found) {
        await playReactionOf(fallback);
      } else if (st.discovered.has(found.id)) {
        await playReactionOf(found, fill(pickVariant("libre_known", c.lines.libre_known.variants)));
      } else {
        st.discovered.add(found.id);
        await save(STORE_KEYS.grimoire, [...st.discovered]);
        publishGrimoire();
        await playReactionOf(found);
        await speak("libre_new");
        await labWait("celebrate");
      }
      nextTurn(); // one child pours and shakes; the next mix is for the next child
      await endOfRound();
      labNow("setObjective", null);
      await labWait("reset");
    }
  }

  // ---- Invention ------------------------------------------------------------
  // The children speak. One child per round: the Docteur asks which ingredient goes into an
  // absurd potion, the child presses the space bar and answers aloud (io.listen opens the
  // microphone, and resolves once the Docteur has replied), then shakes. The screen cannot know
  // what was said: the flask takes a potion and a reaction drawn at random.
  async function inventionMode() {
    try {
      await inventionRounds();
    } finally {
      if (!signal.aborted) labNow("setListening", false);
    }
  }
  async function inventionRounds() {
    const found = c.reactions.filter((r) => r.combo);
    const pool = found.length > 0 ? found : [fallback];
    let lastReaction = null;
    for (;;) {
      labNow("setObjective", null);
      showTurn();
      await speak("invent_ask"); // he calls the child himself, in the question
      // Two ingredients, one spoken answer each. After the first the Docteur asks for the second
      // himself; after the second he asks for the shake. Each one drops a potion into the flask.
      // No key to speak: the microphone opens by itself as soon as he has finished his question.
      const dropped = [];
      const pours = [];
      for (let ingredient = 1; ingredient <= INVENT_INGREDIENTS; ingredient++) {
        let heard = false;
        for (let attempt = 1; attempt <= LISTEN_TRIES && !heard; attempt++) {
          await drain();
          labNow("setListening", true);
          try {
            heard = Boolean((await guard(io.listen({ timeoutMs: LISTEN_MS })))?.heard);
          } catch (e) {
            if (e instanceof Quit || signal.aborted) throw new Quit();
            // a failing microphone never blocks the game
          }
          labNow("setListening", false);
          if (heard) quiet = 0;
          else await silence();
          if (!heard && attempt < LISTEN_TRIES) await speak("invent_nothing");
        }
        // Heard or not, something goes into the flask (never the same colour twice).
        const colours = potionIds.filter((id) => !dropped.includes(id));
        const colour = colours[randInt(colours.length)];
        dropped.push(colour);
        // The pour is not waited for: the child may already be giving the next ingredient.
        const pour = labWait("pour", colour);
        pour.catch(() => {});
        pours.push(pour);
      }
      await Promise.all(pours);
      await awaitInput(isShake, { prompt: "shake" });
      await labWait("shake");
      const fresh = pool.filter((r) => r.id !== lastReaction);
      const candidates = fresh.length > 0 ? fresh : pool;
      const reaction = candidates[randInt(candidates.length)];
      lastReaction = reaction.id;
      // The effect is drawn at random, but the result is the Docteur's: he makes up what the
      // potion does from the two ingredients he heard (invent_result).
      await playReaction({
        effect: reaction.effect,
        emotion: reaction.emotion ?? null,
        text: fill(pickVariant("invent_result", c.lines.invent_result.variants)),
      });
      if (reaction.effect !== "pschitt") await labWait("celebrate");
      nextTurn(); // the next question is for the next child
      await endOfRound();
      await labWait("reset");
    }
  }

  // ---- main ------------------------------------------------------------------
  try {
    await loadState();
    // A title screen already welcomed the children (settings.skipWelcome).
    if (!c.settings.skipWelcome) await speak("welcome");
    for (;;) {
      const mode = await chooseMode();
      labNow("setMode", { id: mode.id, label: mode.label });
      try {
        await speak(`mode_${mode.id}`);
        if (mode.id === "recette") await recipeMode(false);
        else if (mode.id === "piege") await recipeMode(true);
        else if (mode.id === "memoire") await memoryMode();
        else if (mode.id === "invention") await inventionMode();
        else await libreMode();
      } catch (e) {
        if (!(e instanceof ToMenu) && !(e instanceof ToTitle)) throw e;
        if (e instanceof ToTitle) {
          await cleanScene();
          await guard(io.title());
          continue;
        }
      }
      await cleanScene();
    }
  } catch (e) {
    if (e instanceof Quit || signal.aborted) return;
    throw e;
  } finally {
    if (onAbort) signal.removeEventListener("abort", onAbort);
  }
}
