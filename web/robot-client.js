// Browser side of the robot bridge (see docs/specs/contract.md, route A).
// Nothing here ever throws or blocks the game: if the server is unreachable,
// `say` still resolves after a plausible duration.

let pending = null; // { finish() } of the speech being waited on

async function post(path, body) {
  const res = await fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body ?? {}),
  });
  if (!res.ok) throw new Error(`${path}: ${res.status}`);
  return res.json();
}

export async function getConfig() {
  try {
    const res = await fetch("/api/config", { cache: "no-store" });
    return await res.json();
  } catch {
    return { robot: "mock" };
  }
}

// The page plays in another language than the server started with: the server follows.
export async function setLang(lang) {
  return post("/api/lang", { lang });
}

function cancelPending() {
  const p = pending;
  pending = null;
  p?.finish();
}

// `meta` ({ category, detail }) tells the Docteur voice what the line is about.
export async function say(text, meta = {}) {
  cancelPending(); // a new line replaces the one being said (the server does the same)
  let answer;
  try {
    answer = await post("/api/say", { text, ...meta });
  } catch {
    answer = { durationMs: Math.min(8000, 500 + text.length * 65), robot: "mock", audioUrl: null };
  }
  return new Promise((resolve) => {
    let timer = null;
    let audio = null;
    const me = {
      finish() {
        clearTimeout(timer);
        if (audio) audio.pause();
        if (pending === me) pending = null;
        resolve();
      },
    };
    pending = me;
    const timeout = () => {
      timer = setTimeout(me.finish, answer.durationMs);
    };
    if (answer.robot === "mock" && answer.audioUrl) {
      audio = new Audio(answer.audioUrl);
      audio.addEventListener("ended", me.finish);
      audio.addEventListener("error", timeout);
      audio.play().catch(timeout); // autoplay blocked: just wait the duration
    } else {
      timeout();
    }
  });
}

export async function emote(move) {
  try {
    await post("/api/emote", { move });
  } catch {
    /* the game goes on without the gesture */
  }
}

export async function stop() {
  cancelPending();
  try {
    await post("/api/stop");
  } catch {
    /* nothing to stop */
  }
}

export async function prewarm(texts) {
  try {
    return await post("/api/prewarm", { texts });
  } catch {
    return { ok: false, count: 0 };
  }
}

// Push-to-talk: opens the robot's microphone while `on` is true (Docteur voice only).
export async function mic(on) {
  try {
    return await post("/api/mic", { on: Boolean(on) });
  } catch {
    return { ok: false, muted: true };
  }
}

// The page is going away (pagehide): closes the robot's microphone with a request that outlives
// the page. Never throws.
export function muteOnLeave({ nav = globalThis.navigator, fetchImpl = globalThis.fetch } = {}) {
  const body = JSON.stringify({ on: false });
  try {
    if (nav?.sendBeacon?.("/api/mic", new Blob([body], { type: "application/json" }))) return true;
  } catch {
    // fall back to a keepalive request
  }
  try {
    fetchImpl?.("/api/mic", { method: "POST", headers: { "content-type": "application/json" }, body, keepalive: true }).catch(() => {});
    return true;
  } catch {
    return false;
  }
}

// Head turn: "screen", "away" or "front" (Docteur voice only). Never waited for. `screenSide`: the
// robot's "left" or "right" when chosen on the page, else the server's SCREEN_SIDE.
export async function look(where, screenSide) {
  try {
    return await post("/api/look", { where, ...(screenSide === "left" || screenSide === "right" ? { screenSide } : {}) });
  } catch {
    return { ok: false };
  }
}

// One child's spoken answer (Docteur voice only): the robot's microphone opens, closes when the
// child has finished, and this resolves once the Docteur has replied. `heard` is false when
// nobody spoke.
export async function listen({ timeoutMs } = {}) {
  try {
    return await post("/api/listen", { timeoutMs });
  } catch {
    return { heard: false };
  }
}
