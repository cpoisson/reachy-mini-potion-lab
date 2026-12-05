// One full-screen canvas for every particle and drawn effect. The animation
// loop only runs while something is alive, then stops and clears itself.

import { rgba } from "./color.js";

export const TAU = Math.PI * 2;
const MAX_PARTICLES = 2400;
const MAX_DPR = 1.5;

export const rand = (a, b) => a + Math.random() * (b - a);
export const pick = (arr) => arr[(Math.random() * arr.length) | 0];
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const easeOut = (k) => 1 - (1 - k) ** 3;
export const easeInOut = (k) => (k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2);

/** Default motion: acceleration, drag, velocity, spin. */
export function integrate(p, dt) {
  p.vx += p.ax * dt;
  p.vy += p.ay * dt;
  if (p.drag) {
    const f = Math.exp(-p.drag * dt);
    p.vx *= f;
    p.vy *= f;
  }
  p.x += p.vx * dt;
  p.y += p.vy * dt;
  p.rot += p.vr * dt;
}

export class FxCanvas {
  constructor(canvas) {
    this.canvas = canvas;
    this.g = canvas.getContext("2d");
    this.parts = [];
    this.layers = new Set();
    this.raf = 0;
    this.last = 0;
    this.W = 1;
    this.H = 1;
    this.dpr = 1;
    this.tick = this.tick.bind(this);
    this.resize();
  }

  resize() {
    const r = this.canvas.getBoundingClientRect();
    this.W = Math.max(1, r.width);
    this.H = Math.max(1, r.height);
    this.dpr = Math.min(MAX_DPR, globalThis.devicePixelRatio || 1);
    this.canvas.width = Math.round(this.W * this.dpr);
    this.canvas.height = Math.round(this.H * this.dpr);
  }

  add(p) {
    if (this.parts.length >= MAX_PARTICLES) return null;
    p.vx ??= 0; p.vy ??= 0; p.ax ??= 0; p.ay ??= 0;
    p.rot ??= 0; p.vr ??= 0; p.age = 0; p.life ??= 1;
    p.size ??= 4;
    this.parts.push(p);
    this.kick();
    return p;
  }

  /** Registers a per-frame draw callback; returns its remover. */
  layer(fn, { front = false, owner = null } = {}) {
    const L = { fn, front, owner };
    this.layers.add(L);
    this.kick();
    return () => this.layers.delete(L);
  }

  /** Quickly fades out the particles of one owner (an effect that ended). */
  fadeOwner(owner, sec = 0.35) {
    for (const p of this.parts) {
      if (p.owner !== owner) continue;
      if (p.life - p.age > sec) {
        p.life = p.age + sec;
        p.fadeOut = Math.min(1, sec / p.life);
      }
      p.update = null; // stop custom behaviour (spawning, popping)
    }
  }

  clear() {
    this.parts.length = 0;
    this.layers.clear();
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.ticking = false;
    this.g.setTransform(1, 0, 0, 1, 0, 0);
    this.g.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  get busy() {
    return this.parts.length > 0 || this.layers.size > 0;
  }

  kick() {
    if (!this.raf && !this.ticking) {
      this.last = performance.now();
      this.raf = requestAnimationFrame(this.tick);
    }
  }

  tick(now) {
    this.raf = 0;
    this.ticking = true;
    const dt = Math.min(0.05, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    try {
      this.frame(now, dt);
    } catch (e) {
      console.error("[lab] effect frame", e);
      this.parts.length = 0;
    }
    this.ticking = false;
    if (this.busy) this.raf = requestAnimationFrame(this.tick);
    else this.g.clearRect(0, 0, this.W, this.H);
  }

  frame(now, dt) {
    const g = this.g;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.clearRect(0, 0, this.W, this.H);

    for (const L of this.layers) if (!L.front) runLayer(L, g, dt, now);

    const parts = this.parts;
    let blend = "source-over";
    g.globalCompositeOperation = blend;
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      p.age += dt;
      let alive = p.age < p.life;
      if (alive) {
        if (p.update) alive = p.update(p, dt, now) !== false;
        else integrate(p, dt);
      }
      if (!alive) {
        parts[i] = parts[parts.length - 1];
        parts.pop();
        continue;
      }
      const k = p.age / p.life;
      let a = p.alpha ?? 1;
      if (p.fadeIn && k < p.fadeIn) a *= k / p.fadeIn;
      const fo = p.fadeOut ?? 0.3;
      if (fo > 0 && k > 1 - fo) a *= (1 - k) / fo;
      if (a <= 0.003) continue;
      const b = p.blend || "source-over";
      if (b !== blend) { g.globalCompositeOperation = b; blend = b; }
      g.globalAlpha = a;
      p.draw(g, p, k);
    }
    g.globalCompositeOperation = "source-over";
    g.globalAlpha = 1;

    for (const L of this.layers) if (L.front) runLayer(L, g, dt, now);
  }
}

function runLayer(L, g, dt, now) {
  g.save();
  try {
    L.fn(g, dt, now);
  } catch (e) {
    console.error("[lab] effect layer", e);
  }
  g.restore();
}

// ---- sprites ----------------------------------------------------------------

const sprites = new Map();

function sprite(key, size, paint) {
  let c = sprites.get(key);
  if (!c) {
    c = document.createElement("canvas");
    c.width = c.height = size;
    paint(c.getContext("2d"), size);
    sprites.set(key, c);
  }
  return c;
}

/** Soft round glow in one colour, transparent at the edge. */
export function softSprite(color, core = 0) {
  return sprite(`soft${color}${core}`, 128, (g, s) => {
    const gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    gr.addColorStop(0, rgba(color, 1));
    if (core) gr.addColorStop(core, rgba(color, 0.9));
    gr.addColorStop(0.55, rgba(color, 0.35));
    gr.addColorStop(1, rgba(color, 0));
    g.fillStyle = gr;
    g.fillRect(0, 0, s, s);
  });
}

function smokeSprite(color) {
  return sprite(`smoke${color}`, 128, (g, s) => {
    const gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    gr.addColorStop(0, rgba(color, 0.85));
    gr.addColorStop(0.5, rgba(color, 0.5));
    gr.addColorStop(1, rgba(color, 0));
    g.fillStyle = gr;
    g.fillRect(0, 0, s, s);
  });
}

function bubbleSprite() {
  return sprite("bubble", 256, (g, s) => {
    const c = s / 2;
    const r = s / 2 - 4;
    const fill = g.createRadialGradient(c, c, r * 0.6, c, c, r);
    fill.addColorStop(0, "rgba(255,255,255,0.02)");
    fill.addColorStop(0.85, "rgba(200,235,255,0.18)");
    fill.addColorStop(1, "rgba(255,255,255,0.5)");
    g.fillStyle = fill;
    g.beginPath(); g.arc(c, c, r, 0, TAU); g.fill();
    if (g.createConicGradient) {
      const rim = g.createConicGradient(0, c, c);
      ["#ff7ad9", "#ffd36e", "#7dffb2", "#6ecbff", "#b18cff", "#ff7ad9"].forEach((col, i, a) =>
        rim.addColorStop(i / (a.length - 1), rgba(col, 0.75)),
      );
      g.strokeStyle = rim;
    } else {
      g.strokeStyle = "rgba(255,255,255,0.7)";
    }
    g.lineWidth = s * 0.03;
    g.beginPath(); g.arc(c, c, r - s * 0.015, 0, TAU); g.stroke();
    g.strokeStyle = "rgba(255,255,255,0.9)";
    g.lineCap = "round";
    g.lineWidth = s * 0.045;
    g.beginPath(); g.arc(c, c, r * 0.72, Math.PI * 1.12, Math.PI * 1.42); g.stroke();
    g.fillStyle = "rgba(255,255,255,0.85)";
    g.beginPath(); g.arc(c + r * 0.45, c + r * 0.45, s * 0.03, 0, TAU); g.fill();
  });
}

function flakeSprite() {
  return sprite("flake", 96, (g, s) => {
    g.translate(s / 2, s / 2);
    g.strokeStyle = "#ffffff";
    g.lineCap = "round";
    g.shadowColor = "rgba(180,220,255,0.9)";
    g.shadowBlur = 6;
    const R = s * 0.4;
    for (let i = 0; i < 6; i++) {
      g.rotate(TAU / 6);
      g.lineWidth = s * 0.06;
      g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -R); g.stroke();
      g.lineWidth = s * 0.045;
      for (const d of [0.45, 0.72]) {
        g.beginPath();
        g.moveTo(-R * 0.2, -R * d - R * 0.14); g.lineTo(0, -R * d); g.lineTo(R * 0.2, -R * d - R * 0.14);
        g.stroke();
      }
    }
  });
}

// ---- drawers: (g, p, k) where k is age / life ------------------------------

export const D = {
  dot(g, p) {
    g.fillStyle = p.color;
    g.beginPath(); g.arc(p.x, p.y, p.size, 0, TAU); g.fill();
  },
  drop(g, p) {
    g.fillStyle = p.color;
    g.beginPath(); g.arc(p.x, p.y, p.size, 0, TAU); g.fill();
    g.fillStyle = "rgba(255,255,255,0.6)";
    g.beginPath(); g.arc(p.x - p.size * 0.35, p.y - p.size * 0.35, p.size * 0.3, 0, TAU); g.fill();
  },
  glow(g, p) {
    const s = p.size * 3;
    g.drawImage(softSprite(p.color, 0.15), p.x - s, p.y - s, s * 2, s * 2);
    g.fillStyle = "#ffffff";
    g.beginPath(); g.arc(p.x, p.y, p.size * 0.45, 0, TAU); g.fill();
  },
  soft(g, p, k) {
    const s = p.size * (1 + (p.grow || 0) * k);
    g.drawImage(softSprite(p.color), p.x - s, p.y - s, s * 2, s * 2);
  },
  smoke(g, p, k) {
    const s = p.size * (1 + (p.grow || 0) * easeOut(k));
    g.drawImage(smokeSprite(p.color), p.x - s, p.y - s, s * 2, s * 2);
  },
  spark(g, p) {
    g.strokeStyle = p.color;
    g.lineWidth = p.size;
    g.lineCap = "round";
    g.beginPath();
    g.moveTo(p.x, p.y);
    g.lineTo(p.x - p.vx * 0.035, p.y - p.vy * 0.035);
    g.stroke();
  },
  star(g, p) {
    const tw = p.twinkle ? 0.75 + 0.25 * Math.sin(p.age * p.twinkle + (p.phase || 0)) : 1;
    const R = p.size * tw;
    if (p.halo) {
      const s = R * 2.6;
      g.drawImage(softSprite(p.halo), p.x - s, p.y - s, s * 2, s * 2);
    }
    g.fillStyle = p.color;
    g.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 ? R * 0.45 : R;
      const a = p.rot + (i * Math.PI) / 5 - Math.PI / 2;
      g.lineTo(p.x + Math.cos(a) * r, p.y + Math.sin(a) * r);
    }
    g.closePath();
    g.fill();
  },
  sparkle(g, p) {
    const tw = 0.6 + 0.4 * Math.sin(p.age * (p.twinkle || 8) + (p.phase || 0));
    const R = p.size * tw;
    g.fillStyle = p.color;
    g.beginPath();
    g.moveTo(p.x, p.y - R * 2);
    g.quadraticCurveTo(p.x, p.y, p.x + R * 2, p.y);
    g.quadraticCurveTo(p.x, p.y, p.x, p.y + R * 2);
    g.quadraticCurveTo(p.x, p.y, p.x - R * 2, p.y);
    g.quadraticCurveTo(p.x, p.y, p.x, p.y - R * 2);
    g.fill();
  },
  flake(g, p) {
    const s = p.size;
    g.save();
    g.translate(p.x, p.y);
    g.rotate(p.rot);
    g.drawImage(flakeSprite(), -s, -s, s * 2, s * 2);
    g.restore();
  },
  bubble(g, p) {
    const w = Math.sin(p.age * 6 + (p.phase || 0)) * 0.06;
    const rx = p.size * (1 + w), ry = p.size * (1 - w);
    g.drawImage(bubbleSprite(), p.x - rx, p.y - ry, rx * 2, ry * 2);
  },
  ring(g, p, k) {
    const r = p.size + (p.grow || 0) * easeOut(k);
    g.strokeStyle = p.color;
    g.lineWidth = p.width || 3;
    g.beginPath(); g.arc(p.x, p.y, r, 0, TAU); g.stroke();
  },
  confetti(g, p) {
    g.save();
    g.translate(p.x, p.y);
    g.rotate(p.rot);
    g.scale(1, Math.cos(p.age * (p.flip || 8)));
    g.fillStyle = p.color;
    g.fillRect(-p.size, -p.size * 0.6, p.size * 2, p.size * 1.2);
    g.restore();
  },
  foam(g, p) {
    const r = p.size * (p.squish ? 1 + Math.sin(p.age * 5 + p.phase) * 0.05 : 1);
    g.fillStyle = p.color;
    g.strokeStyle = "rgba(110,120,170,0.35)";
    g.lineWidth = Math.max(1, r * 0.08);
    g.beginPath(); g.arc(p.x, p.y, r, 0, TAU); g.fill(); g.stroke();
    g.fillStyle = "rgba(255,255,255,0.95)";
    g.beginPath(); g.arc(p.x - r * 0.35, p.y - r * 0.38, r * 0.22, 0, TAU); g.fill();
  },
  blob(g, p) {
    // Cluster of circles fixed at spawn: soot marks, slime splats.
    g.fillStyle = p.color;
    g.beginPath();
    for (const [dx, dy, r] of p.blobs) {
      g.moveTo(p.x + dx * p.size + r * p.size, p.y + dy * p.size);
      g.arc(p.x + dx * p.size, p.y + dy * p.size, r * p.size, 0, TAU);
    }
    g.fill();
    if (p.shine) {
      g.fillStyle = p.shine;
      g.beginPath(); g.arc(p.x - p.size * 0.25, p.y - p.size * 0.25, p.size * 0.16, 0, TAU); g.fill();
    }
  },
  zee(g, p) {
    const s = p.size;
    g.save();
    g.translate(p.x, p.y);
    g.rotate(p.rot);
    g.strokeStyle = p.color;
    g.lineWidth = s * 0.28;
    g.lineJoin = "round";
    g.lineCap = "round";
    g.beginPath();
    g.moveTo(-s * 0.5, -s * 0.5); g.lineTo(s * 0.5, -s * 0.5);
    g.lineTo(-s * 0.5, s * 0.5); g.lineTo(s * 0.5, s * 0.5);
    g.stroke();
    g.restore();
  },
  note(g, p) {
    const s = p.size;
    g.save();
    g.translate(p.x, p.y);
    g.rotate(p.rot);
    g.fillStyle = p.color;
    g.strokeStyle = p.color;
    g.lineWidth = s * 0.16;
    g.beginPath(); g.ellipse(-s * 0.3, s * 0.45, s * 0.34, s * 0.25, -0.4, 0, TAU); g.fill();
    g.beginPath(); g.moveTo(0, s * 0.4); g.lineTo(0, -s * 0.7); g.quadraticCurveTo(s * 0.5, -s * 0.5, s * 0.45, -s * 0.05); g.stroke();
    g.restore();
  },
};

/** Random cluster of circles for D.blob. */
export function makeBlobs(n = 6) {
  const blobs = [[0, 0, 0.6]];
  for (let i = 1; i < n; i++) {
    const a = rand(0, TAU), d = rand(0.3, 0.75);
    blobs.push([Math.cos(a) * d, Math.sin(a) * d, rand(0.15, 0.4)]);
  }
  return blobs;
}
