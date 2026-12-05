import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { createReadStream } from "node:fs";
import { join } from "node:path";
import { serveFile } from "./static.js";

const MAX_BODY = 2 * 1024 * 1024;
const MAX_TEXT = 600;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function readJson(req) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw new HttpError(413, "body too large");
    chunks.push(chunk);
  }
  if (!size) return {};
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (body === null || typeof body !== "object" || Array.isArray(body)) throw new Error();
    return body;
  } catch {
    throw new HttpError(400, "invalid JSON body");
  }
}

function cleanText(value) {
  if (typeof value !== "string" || !value.trim()) throw new HttpError(400, "text must be a non-empty string");
  if (value.length > MAX_TEXT) throw new HttpError(400, `text is longer than ${MAX_TEXT} characters`);
  return value;
}

// `language` (optional): { current, available, set(lang) }, the language packs of server/lang.js.
export function createApp({ bridge, tts, webDir, contentDir, players = [], language = null, log = console }) {
  const emotionsFile = join(contentDir, "emotions.json");
  async function validMoves() {
    return new Set(JSON.parse(await readFile(emotionsFile, "utf8")).moves);
  }

  async function api(req, res, pathname) {
    if (req.method === "GET" && pathname === "/api/config") {
      return {
        robot: bridge.robotState,
        voice: bridge.voice ?? "tts",
        ...(bridge.screenSide ? { screenSide: bridge.screenSide } : {}),
        ...(language ? { lang: language.current, langs: language.available } : {}),
        ...(players.length ? { players } : {}),
      };
    }
    if (req.method !== "POST") throw new HttpError(404, "not found");
    const body = await readJson(req);
    switch (pathname) {
      case "/api/say":
        return bridge.say(cleanText(body.text), {
          category: typeof body.category === "string" ? body.category.slice(0, 40) : undefined,
          detail: typeof body.detail === "string" ? body.detail.slice(0, 300) : undefined,
          gesture: typeof body.gesture === "string" && (await validMoves()).has(body.gesture) ? body.gesture : undefined,
        });
      case "/api/lang":
        // The page plays in another language than the server started with: the whole game follows.
        if (!language || !language.available.includes(body.lang)) throw new HttpError(400, `unknown language: ${String(body.lang).slice(0, 10)}`);
        await language.set(body.lang);
        return { lang: language.current };
      case "/api/look":
        // Head turn towards the screen, away from it, or back to the children (Docteur voice only),
        // on the side the page chose (`screenSide`), else on SCREEN_SIDE.
        if (!bridge.look || !["screen", "away", "front"].includes(body.where)) return { ok: false };
        return bridge.look(body.where, ["left", "right"].includes(body.screenSide) ? body.screenSide : undefined);
      case "/api/mic":
        // Push-to-talk, only with the Docteur voice.
        return bridge.mic ? bridge.mic(body.on === true) : { ok: false, muted: true };
      case "/api/listen": {
        // One child's spoken answer: the microphone opens, then the Docteur replies (Docteur voice only).
        if (!bridge.listen) return { heard: false };
        const ms = Number(body.timeoutMs);
        return bridge.listen(Number.isFinite(ms) ? { timeoutMs: Math.min(20000, Math.max(2000, ms)) } : {});
      }
      case "/api/emote": {
        if (typeof body.move !== "string" || !(await validMoves()).has(body.move)) {
          throw new HttpError(400, `unknown move: ${String(body.move).slice(0, 40)}`);
        }
        const { ok } = bridge.emote(body.move);
        return { ok };
      }
      case "/api/stop":
        return bridge.stop();
      case "/api/prewarm": {
        if (!Array.isArray(body.texts) || body.texts.length > 2000) throw new HttpError(400, "texts must be an array");
        const texts = body.texts.map(cleanText);
        return bridge.prewarm(texts);
      }
      default:
        throw new HttpError(404, "not found");
    }
  }

  return createServer(async (req, res) => {
    const { pathname } = new URL(req.url, "http://localhost");
    try {
      if (pathname.startsWith("/api/")) {
        const out = await api(req, res, pathname);
        const json = JSON.stringify(out);
        res.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
        return res.end(json);
      }
      if (req.method !== "GET" && req.method !== "HEAD") throw new HttpError(405, "method not allowed");
      if (pathname.startsWith("/tts/")) {
        const file = await tts.pathFor(pathname.slice(5).replace(/\.wav$/, ""));
        if (!file) throw new HttpError(404, "not found");
        res.writeHead(200, { "content-type": "audio/wav", "cache-control": "no-store" });
        return req.method === "HEAD" ? res.end() : createReadStream(file).pipe(res);
      }
      if (pathname.startsWith("/content/")) {
        if (await serveFile(contentDir, pathname.slice("/content".length), req, res)) return;
        throw new HttpError(404, "not found");
      }
      if (await serveFile(webDir, pathname, req, res)) return;
      throw new HttpError(404, "not found");
    } catch (err) {
      const status = err.status ?? 500;
      if (status === 500) log.error?.(`[http] ${req.method} ${pathname}: ${err.stack ?? err}`);
      if (res.headersSent) return res.destroy();
      res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
      res.end(JSON.stringify({ error: status === 500 ? "internal error" : err.message }));
    }
  });
}
