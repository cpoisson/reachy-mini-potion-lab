// Sound effects synthesised with WebAudio. No files, no network.
// Kept quiet on purpose: Reachy's voice must always stay on top.

/** Master volume of every lab sound, 0 to 1. */
export const SFX_VOLUME = 0.2;

let ctx = null;
let master = null;
let noiseBuf = null;
const live = new Set();

function audio() {
  if (!ctx) {
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AC) return null;
    try {
      ctx = new AC();
    } catch {
      return null;
    }
    master = ctx.createGain();
    master.gain.value = SFX_VOLUME;
    const comp = ctx.createDynamicsCompressor();
    master.connect(comp);
    comp.connect(ctx.destination);
  }
  if (ctx.state === "suspended") ctx.resume().catch(() => {});
  return ctx.state === "running" ? ctx : null;
}

/** Call from a key or pointer event: browsers only start audio after a gesture. */
export function unlockAudio() {
  audio();
}

/** Stops every sound still playing (used by reset). */
export function stopAllSounds() {
  for (const n of live) {
    try { n.stop(); } catch { /* already stopped */ }
  }
  live.clear();
}

function track(src) {
  live.add(src);
  src.onended = () => live.delete(src);
}

function tone(freq, dur, { type = "sine", gain = 0.3, at = 0, attack = 0.01, to = null } = {}) {
  const a = audio();
  if (!a) return;
  const t0 = a.currentTime + at;
  const o = a.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  if (to) o.frequency.exponentialRampToValueAtTime(to, t0 + dur);
  const g = a.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + Math.min(attack, dur * 0.5));
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g);
  g.connect(master);
  o.start(t0);
  o.stop(t0 + dur + 0.05);
  track(o);
}

function noise(dur, { at = 0, gain = 0.3, type = "lowpass", freq = 1000, to = null, q = 1, attack = 0.005 } = {}) {
  const a = audio();
  if (!a) return;
  if (!noiseBuf) {
    noiseBuf = a.createBuffer(1, a.sampleRate * 1.5, a.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const t0 = a.currentTime + at;
  const src = a.createBufferSource();
  src.buffer = noiseBuf;
  src.loop = true;
  const f = a.createBiquadFilter();
  f.type = type;
  f.Q.value = q;
  f.frequency.setValueAtTime(freq, t0);
  if (to) f.frequency.exponentialRampToValueAtTime(to, t0 + dur);
  const g = a.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + Math.min(attack, dur * 0.5));
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(f);
  f.connect(g);
  g.connect(master);
  src.start(t0, Math.random());
  src.stop(t0 + dur + 0.05);
  track(src);
}

const rnd = (a, b) => a + Math.random() * (b - a);
// One note per potion, like a Simon game: helps the Mémoire mode.
const NOTES = [523.25, 587.33, 659.25, 783.99, 880, 1046.5];
const PENTA = [523.25, 587.33, 659.25, 783.99, 880];

let lastPop = 0;
let lastZap = 0;

export const sfx = {
  pour() {
    for (let i = 0; i < 4; i++) tone(300 + i * 80, 0.09, { at: 0.35 + i * 0.1, to: 520 + i * 90, gain: 0.22 });
    noise(0.55, { at: 0.38, type: "bandpass", freq: 1800, q: 2, gain: 0.06 });
  },
  cork() {
    tone(520, 0.07, { to: 180, gain: 0.12 });
    noise(0.05, { type: "bandpass", freq: 1600, q: 2, gain: 0.05 });
  },
  splash() {
    tone(900, 0.12, { to: 380, gain: 0.16 });
    noise(0.14, { type: "highpass", freq: 3000, gain: 0.05 });
  },
  shake() {
    for (let i = 0; i < 13; i++) {
      noise(0.05, { at: i * 0.08, type: "bandpass", freq: rnd(2000, 3800), q: 3, gain: 0.2 });
      if (i % 3 === 0) tone(rnd(2200, 2800), 0.07, { at: i * 0.08 + 0.02, gain: 0.04 });
    }
  },
  hint(index) {
    const f = NOTES[((index % NOTES.length) + NOTES.length) % NOTES.length];
    tone(f, 0.6, { type: "triangle", gain: 0.3 });
    tone(f * 2, 0.4, { gain: 0.06 });
  },
  ok() {
    tone(660, 0.12, { type: "triangle", gain: 0.24 });
    tone(990, 0.25, { type: "triangle", gain: 0.24, at: 0.1 });
  },
  bad() {
    tone(220, 0.18, { type: "triangle", gain: 0.3, to: 185 });
    tone(175, 0.3, { type: "triangle", gain: 0.26, at: 0.16, to: 140 });
  },
  pop() {
    const now = performance.now();
    if (now - lastPop < 60) return;
    lastPop = now;
    const f = rnd(700, 1400);
    tone(f, 0.06, { to: f * 0.5, gain: 0.1 });
  },
  explosion() {
    tone(300, 0.4, { to: 900, gain: 0.08 });
    tone(110, 0.9, { at: 0.42, to: 35, gain: 0.6 });
    noise(1.4, { at: 0.42, freq: 3000, to: 120, gain: 0.5 });
    tone(420, 0.5, { at: 1.3, to: 180, type: "triangle", gain: 0.1 });
  },
  mousse() {
    for (let i = 0; i < 18; i++) {
      const f = rnd(300, 900);
      tone(f, 0.07, { at: i * 0.09 + rnd(0, 0.04), to: f * 1.8, gain: 0.1 });
    }
  },
  arcenciel() {
    [523.25, 659.25, 783.99, 987.77, 1174.66, 1318.5, 1567.98].forEach((f, i) =>
      tone(f, 0.55, { type: "triangle", at: i * 0.15, gain: 0.14 }),
    );
    tone(2093, 1.3, { at: 1.1, gain: 0.04, attack: 0.3 });
  },
  neige() {
    noise(4, { type: "bandpass", freq: 500, to: 900, q: 0.7, gain: 0.04, attack: 0.8 });
    for (let i = 0; i < 10; i++) tone(PENTA[(Math.random() * 5) | 0] * 2, 0.5, { at: i * 0.32 + rnd(0, 0.1), gain: 0.06 });
  },
  rocket() {
    tone(500, 0.55, { to: 1500, gain: 0.04 });
  },
  boom() {
    noise(0.4, { type: "lowpass", freq: 2500, to: 300, gain: 0.3 });
    for (let k = 0; k < 6; k++) noise(0.03, { at: 0.1 + k * 0.06 + rnd(0, 0.04), type: "highpass", freq: 4000, gain: 0.08 });
  },
  slime() {
    for (let i = 0; i < 5; i++) {
      const at = i * 0.45 + rnd(0, 0.1);
      tone(rnd(130, 200), 0.35, { at, to: rnd(55, 80), gain: 0.3 });
      noise(0.25, { at, freq: 500, gain: 0.08 });
    }
  },
  bulles() {
    for (let i = 0; i < 8; i++) {
      const f = rnd(400, 800);
      tone(f, 0.1, { at: i * 0.13, to: f * 1.6, gain: 0.08 });
    }
  },
  fumee() {
    noise(1.8, { type: "bandpass", freq: 400, to: 1800, q: 0.8, gain: 0.18, attack: 0.3 });
    noise(1.3, { at: 1.4, type: "bandpass", freq: 1200, to: 300, q: 0.8, gain: 0.1, attack: 0.3 });
  },
  etoiles() {
    for (let i = 0; i < 12; i++) tone(PENTA[(Math.random() * 5) | 0] * 2, 0.35, { at: i * 0.16, gain: 0.06 });
    tone(1567.98, 0.8, { at: 1.4, to: 3135.96, gain: 0.03 });
  },
  electrique() {
    tone(80, 2.8, { type: "sawtooth", gain: 0.05, attack: 0.05 });
    tone(120, 2.6, { type: "square", gain: 0.02, attack: 0.05 });
  },
  zap() {
    const now = performance.now();
    if (now - lastZap < 110) return;
    lastZap = now;
    noise(0.07, { type: "highpass", freq: 2500, gain: 0.1 });
  },
  danse() {
    const beat = 0.5;
    const bass = [130.81, 98, 110, 98, 87.31, 98, 130.81, 98, 130.81];
    bass.forEach((f, i) => tone(f, 0.3, { type: "triangle", at: i * beat, gain: 0.25 }));
    const mel = [523, 659, 784, 659, 587, 698, 880, 698, 523, 659, 784, 1047, 988, 784, 659, 523];
    mel.forEach((f, i) => tone(f, 0.18, { type: "square", at: i * beat * 0.5, gain: 0.035 }));
  },
  dodo() {
    [784, 659.25, 523.25, 659.25, 587.33, 493.88, 523.25].forEach((f, i) =>
      tone(f, 0.55, { at: i * 0.55, gain: 0.08, attack: 0.1 }),
    );
    noise(1.2, { at: 1.3, freq: 300, gain: 0.1, attack: 0.6 });
    noise(1.2, { at: 3.0, freq: 300, gain: 0.1, attack: 0.6 });
  },
  pschitt() {
    noise(0.7, { freq: 2000, to: 200, gain: 0.2 });
    tone(392, 0.35, { type: "triangle", at: 0.6, gain: 0.12 });
    tone(370, 0.6, { type: "triangle", at: 0.95, gain: 0.12, to: 330 });
  },
  celebrate() {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, 0.3, { type: "triangle", at: i * 0.12, gain: 0.18 }));
    [523.25, 659.25, 783.99].forEach((f) => tone(f, 0.9, { type: "triangle", at: 0.55, gain: 0.1 }));
  },
};
