// Client for the Reachy Mini daemon REST API (http://reachy-mini.local:8000).
// Every call has a short timeout so an absent robot never blocks the game.

export const EMOTION_DATASET = "pollen-robotics/reachy-mini-emotions-library";

export class RobotError extends Error {
  constructor(message, status) {
    super(message);
    this.name = "RobotError";
    this.status = status;
  }
}

export function createRobot({
  baseUrl = "http://reachy-mini.local:8000",
  fetchImpl = globalThis.fetch,
  timeoutMs = 1500,
  slowTimeoutMs = 8000,
} = {}) {
  const base = baseUrl.replace(/\/+$/, "");

  async function call(method, path, { json, form, timeout = timeoutMs, raw = false } = {}) {
    const init = { method, signal: AbortSignal.timeout(timeout), headers: {} };
    if (json !== undefined) {
      init.body = JSON.stringify(json);
      init.headers["content-type"] = "application/json";
    }
    if (form) init.body = form;
    let res;
    try {
      res = await fetchImpl(base + path, init);
    } catch (err) {
      throw new RobotError(`robot unreachable (${method} ${path}): ${err.message}`);
    }
    if (!res.ok) throw new RobotError(`robot answered ${res.status} (${method} ${path})`, res.status);
    if (raw) return res;
    const text = await res.text();
    if (!text) return null;
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  }

  return {
    baseUrl: base,
    daemonStatus: () => call("GET", "/api/daemon/status"),
    // Read-only: null when no app runs on the robot.
    currentApp: () => call("GET", "/api/apps/current-app-status"),
    startApp: (name) => call("POST", `/api/apps/start-app/${encodeURIComponent(name)}`, { timeout: slowTimeoutMs }),
    motorsStatus: () => call("GET", "/api/motors/status"),
    setMotors: (mode) => call("POST", `/api/motors/set_mode/${encodeURIComponent(mode)}`),
    runningMoves: () => call("GET", "/api/move/running"),
    wakeUp: () => call("POST", "/api/move/play/wake_up", { timeout: slowTimeoutMs }),
    gotoSleep: () => call("POST", "/api/move/play/goto_sleep", { timeout: slowTimeoutMs }),
    playEmotion: (move) =>
      call(
        "POST",
        `/api/move/play/recorded-move-dataset/${encodeURIComponent(EMOTION_DATASET)}/${encodeURIComponent(move)}`,
        // The daemon takes over a second to accept a move, longer while sounds upload.
        { timeout: slowTimeoutMs },
      ),
    stopMove: (uuid) => call("POST", "/api/move/stop", { json: { uuid } }),
    listSounds: async () => (await call("GET", "/api/media/sounds"))?.files ?? [],
    uploadSound(name, bytes) {
      const form = new FormData();
      form.append("file", new Blob([bytes], { type: "audio/wav" }), name);
      return call("POST", "/api/media/sounds/upload", { form, timeout: slowTimeoutMs });
    },
    playSound: (file) => call("POST", "/api/media/play_sound", { json: { file } }),
    stopSound: () => call("POST", "/api/media/stop_sound"),
    setWobbling: (on) => call("POST", `/api/media/wobbling/${on ? "enable" : "disable"}`),
  };
}
