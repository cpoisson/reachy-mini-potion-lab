import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";

const realFetch = globalThis.fetch;
let answer;
let audios;

beforeEach(() => {
  audios = [];
  globalThis.fetch = async (url) => {
    if (answer === "down") throw new Error("offline");
    return { ok: true, json: async () => (url === "/api/config" ? { robot: "live" } : answer) };
  };
  globalThis.Audio = class {
    constructor(url) {
      this.url = url;
      this.handlers = {};
      audios.push(this);
    }
    addEventListener(name, fn) {
      this.handlers[name] = fn;
    }
    play() {
      return Promise.resolve();
    }
    pause() {
      this.paused = true;
    }
  };
});
afterEach(() => {
  globalThis.fetch = realFetch;
  delete globalThis.Audio;
});

const load = () => import("../web/robot-client.js");

test("live: say resolves after durationMs", async () => {
  const { say } = await load();
  answer = { durationMs: 80, robot: "live", audioUrl: "/tts/x.wav" };
  const t = Date.now();
  await say("Bonjour");
  assert.ok(Date.now() - t >= 70);
  assert.equal(audios.length, 0);
});

test("mock: say plays audioUrl and resolves when it ends", async () => {
  const { say } = await load();
  answer = { durationMs: 60_000, robot: "mock", audioUrl: "/tts/x.wav" };
  const p = say("Bonjour");
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(audios[0].url, "/tts/x.wav");
  audios[0].handlers.ended();
  await p;
});

test("stop resolves a pending say", async () => {
  const { say, stop } = await load();
  answer = { durationMs: 60_000, robot: "live" };
  const p = say("Bonjour");
  await new Promise((r) => setTimeout(r, 20));
  await stop();
  await p;
});

test("server down: say still resolves, config says mock", async () => {
  const { say, getConfig, emote, prewarm } = await load();
  answer = "down";
  await say("Un"); // ~565 ms
  assert.deepEqual(await getConfig(), { robot: "mock" });
  await emote("laughing1");
  assert.equal((await prewarm(["a"])).ok, false);
});
