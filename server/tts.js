import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { promisify } from "node:util";

const run = promisify(execFile);

export const hashText = (text) => createHash("sha1").update(text.trim()).digest("hex");

// Duration of a PCM WAV from its header: walks the chunks to find fmt and data.
export function wavDurationMs(buf) {
  if (buf.length < 12 || buf.toString("ascii", 0, 4) !== "RIFF" || buf.toString("ascii", 8, 12) !== "WAVE") {
    throw new Error("not a WAV file");
  }
  let pos = 12;
  let byteRate = 0;
  while (pos + 8 <= buf.length) {
    const id = buf.toString("ascii", pos, pos + 4);
    let size = buf.readUInt32LE(pos + 4);
    if (id === "fmt ") byteRate = buf.readUInt32LE(pos + 16);
    if (id === "data") {
      if (!byteRate) throw new Error("WAV data before fmt");
      // Streamed WAVs may carry a bogus size: clamp to what is there.
      size = Math.min(size, buf.length - pos - 8);
      return Math.round((size / byteRate) * 1000);
    }
    pos += 8 + size + (size % 2);
  }
  throw new Error("WAV has no data chunk");
}

// Default synthesis: macOS `say` then `afconvert` to mono 16 kHz 16-bit WAV.
// `voice`: a voice name, or a function giving it (it follows the language of the game).
export function macSynth({ voice = "Thomas", rate } = {}) {
  return async (text, outWav) => {
    const aiff = join(tmpdir(), `savant-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.aiff`);
    try {
      const args = ["-v", typeof voice === "function" ? voice() : voice];
      if (rate) args.push("-r", String(rate));
      args.push("-o", aiff, "--", text);
      await run("say", args);
      await run("afconvert", ["-f", "WAVE", "-d", "LEI16@16000", "-c", "1", aiff, outWav]);
    } finally {
      await rm(aiff, { force: true });
    }
  };
}

// TTS with a disk cache keyed by SHA-1 of the trimmed text.
// voices/<hash>.wav (better voice recordings) wins over synthesis.
export function createTts({ cacheDir, voicesDir, synth = macSynth() }) {
  const inflight = new Map();

  async function exists(path) {
    try {
      return (await stat(path)).isFile();
    } catch {
      return false;
    }
  }

  async function prepare(text) {
    const hash = hashText(text);
    let path = voicesDir && join(voicesDir, `${hash}.wav`);
    if (!(path && (await exists(path)))) {
      path = join(cacheDir, `${hash}.wav`);
      if (!(await exists(path))) {
        await mkdir(cacheDir, { recursive: true });
        const tmp = `${path}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp.wav`;
        try {
          await synth(text.trim(), tmp);
          await rename(tmp, path);
        } catch (err) {
          await rm(tmp, { force: true });
          throw err;
        }
      }
    }
    const bytes = await readFile(path);
    return { hash, name: `${hash}.wav`, bytes, durationMs: wavDurationMs(bytes) };
  }

  // Concurrent requests for the same text share one synthesis.
  return {
    prepare(text) {
      const key = hashText(text);
      if (!inflight.has(key)) inflight.set(key, prepare(text).finally(() => inflight.delete(key)));
      return inflight.get(key);
    },
    // Serves /tts/<hash>.wav for the mock mode: voices/ first, then cache.
    async pathFor(hash) {
      if (!/^[0-9a-f]{40}$/.test(hash)) return null;
      for (const dir of [voicesDir, cacheDir]) {
        if (!dir) continue;
        const p = join(dir, `${hash}.wav`);
        if (await exists(p)) return p;
      }
      return null;
    },
  };
}
