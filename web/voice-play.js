// Voice play (docs/specs/contract.md, « Jeu à la voix »): the child speaks to the Docteur, whose four
// tools (game_choose, game_pour, game_shake, game_menu, in the Reachy Mini app) reach the page as
// `game.action` notifications; the space bar and Escape still work. No DOM here, so all of it is tested with a fake RPC:
//  - createInputQueue: the one path of every input to the engine, keys and voice actions alike;
//  - actionToInput: a game.action as an engine input;
//  - createMicPolicy: when the robot's microphone is open.

import { MODES } from './engine/game.js';

/** How long the app may leave the microphone open in voice play (game.voice max_open_seconds). */
export const VOICE_MIC_OPEN_SECONDS = 120;
/** The app does not extend the limit when the microphone is unmuted again: before it, mute then unmute. */
export const MIC_REARM_MS = (VOICE_MIC_OPEN_SECONDS - 20) * 1000;
/** The `p` key opens the microphone for this long at most, in both ways of playing; then release and press again. */
export const HOLD_MAX_MS = 30000;

/**
 * The inputs of the engine (its `io.nextInput`). A key is handed to the wait in progress, whatever it
 * is, and dropped when nobody waits (children mash keys during speech and animations); Escape is
 * kept for the next wait. A voice action is first judged by the wait's `verdict` (web/engine/game.js)
 * and handed over only when it is "ok". The first input ends the wait, so a key and a voice action
 * never both act on the same wait. `onWaiting(on)`: the engine starts or stops waiting for a child.
 *
 * Someone is playing, even when nothing is handed over (a refused voice action, a key dropped during
 * a line, `stir()`): the wait in progress starts its silence again, and the engine's next drain gets
 * one `{ type: "stir" }`, so that it counts no idle reminder for that time (it goes back to the
 * title screen after three reminders in a row with no input of any kind).
 */
export function createInputQueue({ onWaiting = () => {} } = {}) {
  let waiter = null; // { verdict, deliver, restart }
  let pendingMenu = false;
  let stirred = false;

  const setWaiter = (next) => {
    const was = Boolean(waiter);
    waiter = next;
    if (was !== Boolean(next)) onWaiting(Boolean(next));
  };
  const take = (input) => {
    const { deliver } = waiter;
    setWaiter(null);
    deliver(input);
  };
  const stir = () => {
    stirred = true;
    waiter?.restart();
  };

  return {
    get waiting() {
      return Boolean(waiter);
    },

    /** A key. Returns true when a wait took it; false when dropped (a menu request is kept). */
    press(input) {
      if (waiter) {
        take(input);
        return true;
      }
      if (input?.type === 'menu') pendingMenu = true;
      else stir();
      return false;
    },

    /** Someone did something that is no input of the game (another key, `p`, a click beside): see above. */
    stir,

    /** A voice action: "ok" when the wait in progress took it, else the refusal, and nothing happens. */
    offer(input) {
      if (!input || !waiter) {
        stir();
        return input ? 'not_now' : 'unknown';
      }
      let verdict = 'ok';
      if (typeof waiter.verdict === 'function') {
        try {
          verdict = waiter.verdict(input);
        } catch {
          verdict = 'not_now';
        }
      }
      if (verdict !== 'ok') {
        stir();
        return typeof verdict === 'string' && verdict ? verdict : 'not_now';
      }
      take(input);
      return 'ok';
    },

    nextInput({ timeoutMs, verdict } = {}) {
      if (pendingMenu) {
        pendingMenu = false;
        return Promise.resolve({ type: 'menu' });
      }
      // The engine drains with timeoutMs 0 before each real wait: no input is ever buffered here,
      // only the fact that someone played meanwhile.
      if (timeoutMs === 0) {
        const was = stirred;
        stirred = false;
        return Promise.resolve(was ? { type: 'stir' } : null);
      }
      return new Promise((resolve) => {
        let timer = null;
        const arm = () => {
          if (timeoutMs == null) return;
          clearTimeout(timer);
          timer = setTimeout(() => {
            if (waiter === mine) setWaiter(null);
            resolve(null);
          }, timeoutMs);
        };
        const mine = {
          verdict,
          deliver: (input) => {
            clearTimeout(timer);
            resolve(input);
          },
          restart: arm,
        };
        arm();
        setWaiter(mine);
      });
    },
  };
}

/**
 * A game.action ({type: "choose", game} | {type: "pour", potion} | {type: "shake"} | {type: "menu"})
 * as an engine input, exactly the one its key gives (space bar, Escape); null when it names no game
 * or potion of the game.
 */
export function actionToInput(action, potionIds = []) {
  if (!action || typeof action !== 'object') return null;
  if (action.type === 'choose') {
    const mode = MODES.find((m) => m.id === action.game);
    return mode ? { type: 'mode', key: mode.key } : null;
  }
  if (action.type === 'pour') return potionIds.includes(action.potion) ? { type: 'potion', potionId: action.potion } : null;
  if (action.type === 'shake') return { type: 'shake' };
  if (action.type === 'menu') return { type: 'menu' };
  return null;
}

/**
 * When the robot's microphone is open. `mic(on)`: robot.mic. `setListening(on)`: the « microphone
 * open » sign (lab.setListening), shown in voice play only.
 *  - `held`: push-to-talk (the `p` key), in both ways of playing, for `holdMaxMs` at most;
 *  - `voice` only: open while the engine waits for a child (`waiting`) and the Docteur is not
 *    saying a line of the game (`speaking`); closed otherwise: during his [LABO] lines, the
 *    animations, after Escape, at the end of a round, on the title screen. Every `rearmMs` while
 *    open for a wait, muted and opened again, because the app mutes it at its limit
 *    (VOICE_MIC_OPEN_SECONDS) and unmuting does not extend it.
 *  - `hidden`: the page is hidden (another tab, a minimised window): closed, whatever else, and
 *    never re-armed; opened again by the rules above once the page is visible.
 * The calls to `mic` are sent one after the other, in order.
 */
export function createMicPolicy({
  mic,
  setListening = () => {},
  voice = false,
  rearmMs = MIC_REARM_MS,
  holdMaxMs = HOLD_MAX_MS,
  timers = globalThis,
  log = console,
}) {
  let waiting = false;
  let speaking = 0;
  let held = false;
  let hidden = false;
  let open = false;
  let rearm = null;
  let holdTimer = null;
  let chain = Promise.resolve();

  const send = (on) => {
    chain = chain.then(() => mic(on)).catch((err) => log.warn?.(`[voice] mic failed: ${err?.message ?? err}`));
    return chain;
  };
  const stopRearm = () => {
    if (rearm != null) timers.clearTimeout(rearm);
    rearm = null;
  };
  const startRearm = () => {
    stopRearm();
    rearm = timers.setTimeout(() => {
      rearm = null;
      if (!open) return;
      send(false);
      send(true);
      startRearm();
    }, rearmMs);
  };

  const forWait = () => voice && waiting && speaking === 0;

  function apply() {
    const want = !hidden && (held || forWait());
    // Only a wait is re-armed: `p` gets the app's own limit, and holdMaxMs.
    if (want && forWait()) {
      if (rearm == null) startRearm();
    } else stopRearm();
    if (want === open) return;
    open = want;
    send(want);
    if (voice) setListening(want);
  }

  return {
    get open() {
      return open;
    },
    /** The engine starts (true) or stops (false) waiting for a child's input. */
    setWaiting(on) {
      waiting = Boolean(on);
      apply();
    },
    /** Push-to-talk: the key is held (true) or released (false). Held longer than holdMaxMs, it closes. */
    hold(on) {
      if (Boolean(on) === held) return;
      held = Boolean(on);
      if (holdTimer != null) timers.clearTimeout(holdTimer);
      holdTimer = null;
      if (held) {
        holdTimer = timers.setTimeout(() => {
          holdTimer = null;
          held = false;
          apply();
        }, holdMaxMs);
      }
      apply();
    },
    /** The page is hidden (true) or visible again (false). Hiding closes the microphone at once. */
    setHidden(on) {
      hidden = Boolean(on);
      if (hidden) {
        // Closed even when the policy thinks it is (Invention's own listening opens it outside the policy).
        stopRearm();
        open = false;
        send(false);
        if (voice) setListening(false);
        return;
      }
      apply();
    },
    /** Runs `say` (a line of the game) with the microphone closed; resolves with its result. */
    async speaking(say) {
      speaking++;
      apply();
      try {
        return await say();
      } finally {
        speaking--;
        apply();
      }
    },
    /** Resolves once every call to `mic` asked so far has been answered. */
    settled() {
      return chain;
    },
  };
}

/**
 * What the Docteur is told at the start of a round of Recette (`intro`) and Libre (`libre_invite`)
 * by voice: the line's own detail, then the pack's `page.voiceRound` (docteur.json): the child will
 * say the colours aloud, then shake with the space bar. Other lines and games are left as they are.
 */
export function voiceRoundMeta(meta, mode, page = {}) {
  const roundStart = (meta?.category === 'intro' && mode === 'recette') || (meta?.category === 'libre_invite' && mode === 'libre');
  if (!roundStart || !page.voiceRound) return meta;
  const parts = [meta.detail, page.voiceRound].filter(Boolean).map((part) => String(part).trim().replace(/[.\s]+$/, ''));
  return { ...meta, detail: parts.join('. ') };
}
