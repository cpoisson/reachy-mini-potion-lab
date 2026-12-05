// Test helpers: a fake Reachy daemon, a fake synthesizer, a silent logger.
import { createServer } from "node:http";

export function makeWav(ms, rate = 16000) {
  const data = Buffer.alloc(Math.round((rate * 2 * ms) / 1000));
  const h = Buffer.alloc(44);
  h.write("RIFF", 0);
  h.writeUInt32LE(36 + data.length, 4);
  h.write("WAVEfmt ", 8);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write("data", 36);
  h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

import { writeFile } from "node:fs/promises";
export function fakeSynth(calls = []) {
  return async (text, out) => {
    calls.push(text);
    await writeFile(out, makeWav(500));
  };
}

export const silent = { info() {}, warn() {}, error() {} };

// A fake daemon that records every call as "METHOD path".
export async function startFakeRobot({ sounds = [], motors = "disabled", app = null, moveDelayMs = 0 } = {}) {
  const calls = [];
  const state = { sounds: new Set(sounds), motors, running: [] };
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const raw = Buffer.concat(chunks);
    const path = decodeURIComponent(req.url);
    calls.push(`${req.method} ${path}`);
    const send = (obj, status = 200) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(obj === undefined ? "" : JSON.stringify(obj));
    };
    if (path === "/api/daemon/status") return send({ state: "running" });
    if (path === "/api/apps/current-app-status") return send(app);
    if (path === "/api/motors/status") return send({ mode: state.motors });
    if (path.startsWith("/api/motors/set_mode/")) {
      state.motors = path.split("/").pop();
      return send({ status: "ok" });
    }
    if (path === "/api/move/running") return send(state.running);
    if (path === "/api/move/stop") {
      const { uuid } = JSON.parse(raw);
      state.running = state.running.filter((m) => m.uuid !== uuid);
      return send({ message: "stopped" });
    }
    if (path.startsWith("/api/move/play/")) {
      await new Promise((r) => setTimeout(r, moveDelayMs));
      const uuid = `uuid-${calls.length}`;
      if (!path.includes("wake_up") && !path.includes("goto_sleep")) state.running.push({ uuid });
      return send({ uuid });
    }
    if (path === "/api/media/sounds") return send({ files: [...state.sounds] });
    if (path === "/api/media/sounds/upload") {
      const name = /filename="([^"]+)"/.exec(raw.toString("latin1"))?.[1];
      state.sounds.add(name);
      return send({ status: "ok" });
    }
    if (path === "/api/media/play_sound") {
      const { file } = JSON.parse(raw);
      return state.sounds.has(file) ? send({ status: "ok" }) : send({ detail: "not found" }, 404);
    }
    if (path === "/api/media/stop_sound" || path.startsWith("/api/media/wobbling/")) return send({ status: "ok" });
    send({ detail: "unknown" }, 404);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    calls,
    state,
    close: () => new Promise((r) => (server.closeAllConnections(), server.close(r))),
  };
}
