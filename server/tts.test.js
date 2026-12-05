import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createTts, hashText, wavDurationMs } from "./tts.js";
import { fakeSynth, makeWav } from "./fixtures.js";

test("hash is SHA-1 of the trimmed text", () => {
  assert.equal(hashText("  Bonjour "), "f30ecbf5b1cb85c631fdec0b39678550973cfcbc");
  assert.equal(hashText("Bonjour"), hashText(" Bonjour\n"));
});

test("wavDurationMs reads the header", () => {
  assert.equal(wavDurationMs(makeWav(1500)), 1500);
  assert.throws(() => wavDurationMs(Buffer.from("nope")));
});

test("synthesises once, then serves from the cache", async () => {
  const dir = await mkdtemp(join(tmpdir(), "tts-"));
  const calls = [];
  const tts = createTts({ cacheDir: join(dir, "cache"), synth: fakeSynth(calls) });
  const a = await tts.prepare("Salut");
  const b = await tts.prepare(" Salut ");
  assert.equal(calls.length, 1);
  assert.equal(a.name, b.name);
  assert.equal(a.durationMs, 500);
  assert.ok(await tts.pathFor(a.hash));
});

test("concurrent requests share one synthesis", async () => {
  const dir = await mkdtemp(join(tmpdir(), "tts-"));
  const calls = [];
  const tts = createTts({ cacheDir: dir, synth: fakeSynth(calls) });
  await Promise.all([tts.prepare("Hop"), tts.prepare("Hop"), tts.prepare("Hop")]);
  assert.equal(calls.length, 1);
});

test("voices/<hash>.wav replaces synthesis", async () => {
  const dir = await mkdtemp(join(tmpdir(), "tts-"));
  const voices = join(dir, "voices");
  await mkdir(voices);
  await writeFile(join(voices, `${hashText("Coucou")}.wav`), makeWav(2000));
  const calls = [];
  const tts = createTts({ cacheDir: join(dir, "cache"), voicesDir: voices, synth: fakeSynth(calls) });
  const clip = await tts.prepare("Coucou");
  assert.equal(clip.durationMs, 2000);
  assert.equal(calls.length, 0);
});

test("pathFor refuses anything but a hash", async () => {
  const tts = createTts({ cacheDir: tmpdir(), synth: fakeSynth() });
  assert.equal(await tts.pathFor("../../etc/passwd"), null);
});
