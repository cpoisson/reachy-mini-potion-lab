// The thirteen reactions, plus the end-of-round party. Each one is an async
// function of `fx`, the effect context built by lab.js: it waits with
// fx.wait (which throws when the effect is interrupted), draws with
// fx.add / fx.layer / fx.emit, and everything it touches is undone by the
// context's cleanup, whether it ends normally or is cut short.

import { D, TAU, rand, pick, clamp, easeOut, easeInOut, integrate, makeBlobs, softSprite } from "./fx-canvas.js";
import { mix, shade, hueShift, saturation } from "./color.js";

const GOLD = ["#ffd84a", "#fff1a8", "#ffe27a", "#ffffff"];

// ---- explosion: funny, not scary ------------------------------------------
async function explosion(fx) {
  const G = fx.geo();
  const s = G.s;
  fx.sfx.explosion();
  fx.animate(fx.els.flask, [
    { transform: "scale(1, 1)" },
    { transform: "scale(1.08, 0.93)", offset: 0.35 },
    { transform: "scale(0.93, 1.1)", offset: 0.7 },
    { transform: "scale(1.15, 1.05)" },
  ], { duration: 420, easing: "ease-in" });
  await fx.wait(420);

  fx.emptyFlask();
  fx.cls(fx.els.flask, "is-sooty");
  fx.shake(650, 1);
  const cx = G.body.x;
  const cy = G.body.y - G.body.r * 0.3;
  const t0 = performance.now();
  fx.layer((g, dt, now) => {
    const t = (now - t0) / 1000;
    if (t < 0.3) {
      g.globalAlpha = 0.45 * (1 - t / 0.3);
      g.fillStyle = "#fff4d0";
      g.fillRect(0, 0, G.W, G.H);
    }
    if (t < 1) {
      const R = (0.25 + 0.75 * easeOut(Math.min(1, t / 0.22))) * G.H * 0.42;
      g.globalAlpha = t < 0.5 ? 1 : 1 - (t - 0.5) / 0.5;
      burst(g, cx, cy, R, 14, "#ff9a1f", t * 0.5);
      burst(g, cx, cy, R * 0.72, 12, "#ffd84a", -t * 0.4);
      burst(g, cx, cy, R * 0.42, 10, "#fff6dc", t);
    }
  });
  for (let i = 0; i < 90; i++) {
    const a = rand(0, TAU), v = rand(500, 1500) * s;
    fx.add({
      x: cx, y: cy, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 200 * s, ay: 900 * s, drag: 2.2,
      life: rand(0.5, 1.1), size: rand(2, 5) * s, color: pick(["#fff3b0", "#ffd23f", "#ff8a1f"]),
      draw: D.spark, blend: "lighter",
    });
  }
  for (let i = 0; i < 26; i++) {
    const a = rand(0, TAU), v = rand(80, 420) * s;
    fx.add({
      x: cx + Math.cos(a) * 30 * s, y: cy + Math.sin(a) * 30 * s, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 60 * s,
      ay: -40 * s, drag: 1.6, life: rand(1.8, 2.7), size: rand(60, 110) * s, grow: rand(1.2, 2.2),
      color: pick(["#5d5566", "#6e6478", "#4b4452", "#857a8f"]), alpha: 0.8, draw: D.smoke,
    });
  }
  await fx.wait(350);

  // Soot marks on the screen, like on a lab coat after a blast.
  for (let i = 0; i < 12; i++) {
    fx.add({
      x: rand(0.06, 0.94) * G.W, y: rand(0.12, 0.8) * G.H, vy: 5 * s, life: rand(2.4, 2.7),
      fadeIn: 0.04, fadeOut: 0.3, size: rand(40, 95) * s, color: "#1a131f", alpha: 0.5,
      blobs: makeBlobs(7), draw: D.blob,
    });
  }
  // Dizzy stars circling over the empty flask.
  const t1 = performance.now();
  fx.layer((g, dt, now) => {
    const t = (now - t1) / 1000;
    const a = Math.min(1, t * 3) * (t > 2.2 ? Math.max(0, 1 - (t - 2.2) / 0.4) : 1);
    for (let i = 0; i < 3; i++) {
      const ang = t * 5 + (i * TAU) / 3;
      const depth = Math.sin(ang);
      g.globalAlpha = a * (0.65 + 0.35 * depth);
      D.star(g, {
        x: G.mouth.x + Math.cos(ang) * 70 * s, y: G.mouth.y - 40 * s + depth * 16 * s,
        size: (13 + depth * 4) * s, rot: t * 3, color: "#ffd84a",
      });
    }
  }, true);
  fx.emit(6, 2.2, () => fx.add({
    x: G.mouth.x + rand(-8, 8) * s, y: G.mouth.y, vy: -rand(60, 110) * s, vx: rand(-20, 20) * s,
    life: 1.4, size: 16 * s, grow: 2, color: "#5e5664", alpha: 0.55, draw: D.smoke,
  }));
  await fx.wait(2500);
}

function burst(g, cx, cy, R, n, color, rot) {
  g.fillStyle = color;
  g.beginPath();
  for (let i = 0; i < n * 2; i++) {
    const jitter = 1 + (((i * 7919) % 13) / 13 - 0.5) * 0.25;
    const r = (i % 2 ? R * 0.6 : R) * jitter;
    const a = rot + (i * Math.PI) / n;
    g.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
  }
  g.closePath();
  g.fill();
}

// ---- mousse: foam overflows and piles up, then pops -----------------------
async function mousse(fx) {
  const G = fx.geo();
  const s = G.s;
  const base = fx.color() || "#ff9ad5";
  const tint = mix(base, "#ffffff", 0.65);
  const tint2 = mix(base, "#ffffff", 0.82);
  fx.sfx.mousse();
  fx.cls(fx.els.flaskDance, "is-wobbly");
  const col = 26 * s;
  const cols = Math.ceil(G.W / col) + 1;
  const pile = new Float32Array(cols);
  const floor = G.H * 0.99;
  const maxPile = G.H * 0.4;
  const foam = [];

  function update(p, dt) {
    if (p.popAt && p.age >= p.popAt) {
      fx.add({ x: p.x, y: p.y, size: p.size * 0.6, grow: p.size * 0.6, width: 2 * s, color: "#ffffff", life: 0.25, fadeOut: 1, draw: D.ring });
      fx.sfx.pop();
      return false;
    }
    if (p.stuck) return true;
    integrate(p, dt);
    if (p.x < p.size || p.x > G.W - p.size) { p.vx *= -0.5; p.x = clamp(p.x, p.size, G.W - p.size); }
    const c = clamp((p.x / col) | 0, 0, cols - 1);
    const top = floor - pile[c];
    if (p.vy > 0 && p.y + p.size * 0.5 >= top) {
      p.stuck = true;
      p.y = top - p.size * 0.3;
      p.vx = p.vy = p.ay = 0;
      pile[c] = Math.min(maxPile, pile[c] + p.size * 0.6);
      if (c > 0) pile[c - 1] = Math.min(maxPile, pile[c - 1] + p.size * 0.25);
      if (c < cols - 1) pile[c + 1] = Math.min(maxPile, pile[c + 1] + p.size * 0.25);
    }
    return true;
  }
  const spawn = (gentle) => {
    const p = fx.add({
      x: G.mouth.x + rand(-18, 18) * s, y: G.mouth.y,
      vx: gentle ? rand(-140, 140) * s : rand(-560, 560) * s,
      vy: gentle ? rand(-160, -40) * s : rand(-950, -380) * s,
      ay: 1500 * s, life: 30, fadeOut: 0, size: rand(12, 34) * s,
      color: pick(["#ffffff", tint, tint2]), squish: true, phase: rand(0, TAU),
      draw: D.foam, update,
    });
    if (p) foam.push(p);
  };
  fx.emit(150, 1.8, () => spawn(false));
  fx.emit(30, 1.8, () => spawn(true));
  await fx.wait(3000);
  for (const p of foam) p.popAt = p.age + rand(0.05, 1.0);
  await fx.wait(1150);
}

// ---- arcenciel: a giant rainbow rises from the flask -----------------------
async function arcenciel(fx) {
  const G = fx.geo();
  const s = G.s;
  fx.sfx.arcenciel();
  const cx = G.body.x;
  const cy = G.H * 0.7;
  const R = Math.min(G.W * 0.46, G.H * 0.66);
  const band = R * 0.05;
  const cols = ["#ff3b3b", "#ff8a1f", "#ffd21f", "#2fd15a", "#2f7bff", "#5b4bff", "#a259ff"];
  const t0 = performance.now();
  const angleAt = (t) => Math.PI + Math.PI * easeInOut(clamp(t / 1.4, 0, 1));
  fx.layer((g, dt, now) => {
    const t = (now - t0) / 1000;
    const a1 = angleAt(t);
    const fade = t < 3.6 ? 1 : Math.max(0, 1 - (t - 3.6) / 0.7);
    g.globalAlpha = 0.3 * fade;
    g.strokeStyle = "#ffffff";
    g.lineWidth = band * 9;
    g.beginPath(); g.arc(cx, cy, R - band * 3, Math.PI, a1); g.stroke();
    g.globalAlpha = 0.88 * fade;
    for (let i = 0; i < cols.length; i++) {
      g.strokeStyle = cols[i];
      g.lineWidth = band + 1;
      g.beginPath(); g.arc(cx, cy, R - i * band, Math.PI, a1); g.stroke();
    }
  });
  fx.emit(60, 1.4, (k) => {
    const a = angleAt(k * 1.4);
    const r = R - rand(0, 6) * band;
    fx.add({
      x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r, vx: rand(-60, 60) * s, vy: rand(-60, 60) * s,
      life: rand(0.6, 1.1), size: rand(5, 10) * s, color: "#ffffff", twinkle: 14, phase: rand(0, 6),
      draw: D.sparkle, blend: "lighter",
    });
  });
  await fx.wait(1300);
  // Little clouds where the rainbow lands.
  for (const ex of [cx - R + band * 3, cx + R - band * 3]) {
    for (let i = 0; i < 7; i++) {
      fx.add({
        x: ex + rand(-60, 60) * s, y: cy + rand(-20, 25) * s, vx: rand(-8, 8) * s,
        life: 3.0, fadeIn: 0.12, fadeOut: 0.25, size: rand(45, 75) * s, color: "#ffffff", alpha: 0.9, draw: D.soft,
      });
    }
  }
  await fx.wait(3100);
}

// ---- neige: the lab turns cold and snows -----------------------------------
async function neige(fx) {
  const G = fx.geo();
  const s = G.s;
  fx.sfx.neige();
  fx.tint("#6fa8ff", 0.22, 700);
  fx.cls(fx.els.flask, "is-frosty");
  const start = performance.now();
  const remaining = () => 4.5 - (performance.now() - start) / 1000;
  const sway = (p, dt) => {
    p.vy += (p.ay || 0) * dt;
    if (p.drag) {
      const f = Math.exp(-p.drag * dt);
      p.vx *= f;
      if (p.vy < 0) p.vy *= f;
    }
    p.vy = Math.min(p.vy, p.fall);
    p.x += (p.vx + Math.sin(p.age * p.f + p.phase) * p.amp) * dt;
    p.y += p.vy * dt;
    p.rot += p.vr * dt;
  };
  for (let i = 0; i < 40; i++) {
    const a = rand(-Math.PI * 0.85, -Math.PI * 0.15), v = rand(500, 950) * s;
    fx.add({
      x: G.mouth.x, y: G.mouth.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, ay: 420 * s, drag: 1.4,
      fall: rand(70, 140) * s, f: rand(1, 2), amp: rand(20, 45) * s, phase: rand(0, TAU),
      vr: rand(-1, 1), size: rand(12, 26) * s, life: 4.2, fadeIn: 0.03, fadeOut: 0.15, draw: D.flake, update: sway,
    });
  }
  fx.emit(55, 3.3, () => {
    const vy = rand(80, 170) * s;
    fx.add({
      x: rand(0, G.W), y: -20 * s, vy, fall: vy, f: rand(1, 2), amp: rand(20, 50) * s, phase: rand(0, TAU),
      vr: rand(-1, 1), size: rand(9, 26) * s, life: Math.max(0.4, Math.min(remaining(), (G.H + 40 * s) / vy)),
      fadeOut: 0.12, draw: D.flake, update: sway,
    });
  });
  await fx.wait(4500);
}

// ---- feu_artifice: rockets from the flask ----------------------------------
async function feu_artifice(fx) {
  const G = fx.geo();
  const s = G.s;
  fx.tint("#0b1030", 0.45, 500);
  const shots = 6;
  for (let i = 0; i < shots; i++) {
    launch(fx, G, s, i);
    if (i < shots - 1) await fx.wait(rand(380, 520));
  }
  await fx.wait(2300);
}

function launch(fx, G, s, i) {
  const tx = G.W * (0.12 + 0.76 * ((i * 0.618 + 0.2) % 1));
  const ty = G.H * rand(0.07, 0.2);
  const T = rand(0.65, 0.85);
  const grav = 600 * s;
  const x0 = G.mouth.x, y0 = G.mouth.y;
  fx.sfx.rocket();
  fx.add({
    x: x0, y: y0, vx: (tx - x0) / T, vy: (ty - y0 - 0.5 * grav * T * T) / T, ay: grav,
    life: T + 0.2, size: 4 * s, color: "#fff2c0", draw: D.dot, blend: "lighter",
    update(p, dt) {
      integrate(p, dt);
      fx.add({ x: p.x, y: p.y, vx: rand(-30, 30) * s, vy: rand(10, 60) * s, life: 0.4, size: rand(1.5, 3) * s, color: "#ffc46b", draw: D.dot, blend: "lighter" });
      if (p.age >= T) {
        explode(fx, p.x, p.y, s, i);
        return false;
      }
      return true;
    },
  });
}

function explode(fx, x, y, s, i) {
  fx.sfx.boom();
  const palette = [...fx.palette, ...GOLD];
  const c1 = pick(palette), c2 = pick(palette);
  const kind = i === 3 ? "heart" : i % 2 ? "ring" : "sphere";
  const n = 80;
  for (let k = 0; k < n; k++) {
    let vx, vy;
    if (kind === "heart") {
      const t = (k / n) * TAU;
      const hx = 16 * Math.sin(t) ** 3;
      const hy = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t));
      vx = hx * 21 * s; vy = hy * 21 * s;
    } else {
      const a = rand(0, TAU);
      const v = (kind === "ring" ? rand(0.92, 1) : Math.sqrt(Math.random())) * 380 * s;
      vx = Math.cos(a) * v; vy = Math.sin(a) * v;
    }
    fx.add({
      x, y, vx, vy, ay: 110 * s, drag: 1.3, life: rand(1.2, 1.7), size: rand(4, 6) * s,
      color: k % 2 ? c1 : c2, draw: D.glow, blend: "lighter",
    });
  }
  fx.add({ x, y, life: 0.35, size: 60 * s, color: "#ffffff", fadeOut: 1, draw: D.soft, blend: "lighter" });
}

// ---- slime: drips from the ceiling, then slurps back up --------------------
async function slime(fx) {
  const G = fx.geo();
  const s = G.s;
  const fc = fx.color();
  const c = fc && saturation(fc) > 0.35 ? fc : "#7ee03a";
  const light = shade(c, 0.45);
  fx.sfx.slime();
  const n = Math.max(8, Math.round(G.W / (75 * s)));
  const drips = [];
  for (let i = 0; i < n; i++) {
    drips.push({
      x: ((i + rand(0.2, 0.8)) * G.W) / n, y0: 0, w: rand(16, 36) * s,
      len: rand(0.08, 0.55) * G.H, delay: rand(0, 0.9),
    });
  }
  const neckHalf = G.body.r * 0.25;
  for (const dx of [-1, 1]) {
    drips.push({ x: G.mouth.x + dx * neckHalf, y0: G.mouth.y, w: 20 * s, len: G.body.y - G.mouth.y - G.body.r * 0.5, delay: 0.2 });
  }
  const t0 = performance.now();
  fx.layer((g, dt, now) => {
    const t = (now - t0) / 1000;
    const back = t > 3.4 ? easeInOut(clamp((t - 3.4) / 0.9, 0, 1)) : 0;
    const band = G.H * 0.05 * easeOut(clamp(t / 0.6, 0, 1)) * (1 - back);
    g.fillStyle = c;
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(G.W, 0);
    const step = 40 * s;
    for (let x = G.W; x >= -step; x -= step) g.lineTo(x, band + Math.sin(x * 0.015 / s + t * 2) * 7 * s * (1 - back));
    g.closePath();
    for (const d of drips) {
      const k = easeOut(clamp((t - d.delay) / 1.8, 0, 1));
      const len = d.len * k * (1 - back);
      if (len <= 1) continue;
      g.moveTo(d.x - d.w / 2, d.y0);
      g.rect(d.x - d.w / 2, d.y0, d.w, len);
      g.moveTo(d.x + d.w * 0.62, d.y0 + len);
      g.arc(d.x, d.y0 + len, d.w * 0.62, 0, TAU);
    }
    g.fill();
    g.strokeStyle = light;
    g.globalAlpha = 0.7;
    g.lineCap = "round";
    g.lineWidth = 4 * s;
    g.beginPath();
    for (const d of drips) {
      const len = d.len * easeOut(clamp((t - d.delay) / 1.8, 0, 1)) * (1 - back);
      if (len < 20 * s) continue;
      g.moveTo(d.x - d.w * 0.22, d.y0 + band + 4 * s);
      g.lineTo(d.x - d.w * 0.22, d.y0 + len - d.w * 0.2);
    }
    g.stroke();
  });
  // A few blobs fly out of the flask and splat on the screen.
  for (let i = 0; i < 6; i++) {
    const T = rand(0.35, 0.55);
    const tx = rand(0.1, 0.9) * G.W, ty = rand(0.15, 0.7) * G.H;
    fx.add({
      x: G.mouth.x, y: G.mouth.y, size: 10 * s, life: 4.1, fadeOut: 0.1, color: c, shine: light,
      blobs: makeBlobs(8), draw: D.blob,
      update(p, dt) {
        if (p.age < T) {
          const k = p.age / T;
          p.x = G.mouth.x + (tx - G.mouth.x) * k;
          p.y = G.mouth.y + (ty - G.mouth.y) * k - Math.sin(k * Math.PI) * 120 * s;
          p.size = (10 + 50 * k) * s;
        } else {
          p.y += 14 * s * dt;
        }
        return true;
      },
    });
  }
  await fx.wait(4400);
}

// ---- bulles: big soap bubbles --------------------------------------------
async function bulles(fx) {
  const G = fx.geo();
  const s = G.s;
  fx.sfx.bulles();
  const start = performance.now();
  const remaining = () => 4.3 - (performance.now() - start) / 1000;
  function float(p, dt) {
    if (p.age >= p.life - dt * 1.5) {
      fx.add({ x: p.x, y: p.y, size: p.size, grow: p.size * 0.5, width: 2 * s, color: "rgba(255,255,255,0.9)", life: 0.22, fadeOut: 1, draw: D.ring });
      for (let i = 0; i < 6; i++) {
        const a = rand(0, TAU);
        fx.add({ x: p.x + Math.cos(a) * p.size, y: p.y + Math.sin(a) * p.size, vx: Math.cos(a) * 140 * s, vy: Math.sin(a) * 140 * s, ay: 300 * s, life: 0.35, size: 2.5 * s, color: "#dff4ff", draw: D.dot });
      }
      fx.sfx.pop();
      return false;
    }
    p.vx += Math.sin(p.age * 2 + p.phase) * 30 * s * dt;
    integrate(p, dt);
    if (p.x < p.size || p.x > G.W - p.size) p.vx *= -1;
    return true;
  }
  fx.emit(15, 2.6, () => {
    fx.add({
      x: G.mouth.x + rand(-10, 10) * s, y: G.mouth.y, vx: rand(-280, 280) * s, vy: rand(-420, -160) * s,
      ay: -25 * s, drag: 0.5, size: rand(18, 66) * s, phase: rand(0, TAU), fadeIn: 0.05, fadeOut: 0,
      life: Math.max(0.5, Math.min(rand(1.8, 3.4), remaining())), draw: D.bubble, update: float,
    });
  });
  fx.emit(9, 2.2, () => {
    fx.add({
      x: rand(0, G.W), y: G.H + 30 * s, vx: rand(-30, 30) * s, vy: rand(-220, -120) * s, ay: -10 * s,
      size: rand(10, 30) * s, phase: rand(0, TAU), fadeIn: 0.05, fadeOut: 0,
      life: Math.max(0.5, Math.min(rand(2.2, 3.4), remaining())), draw: D.bubble, update: float,
    });
  });
  await fx.wait(4400);
}

// ---- fumee: colourful smoke fills the lab ---------------------------------
async function fumee(fx) {
  const G = fx.geo();
  const s = G.s;
  const base = fx.color() || "#a259ff";
  const cols = [base, shade(base, 0.3), hueShift(base, 40), hueShift(base, -40)];
  fx.sfx.fumee();
  const start = performance.now();
  const remaining = () => 4.3 - (performance.now() - start) / 1000;
  fx.emit(34, 2.4, () => {
    fx.add({
      x: G.mouth.x + rand(-10, 10) * s, y: G.mouth.y, vx: rand(-420, 420) * s, vy: rand(-320, -60) * s,
      drag: 0.6, size: rand(30, 50) * s, grow: rand(5, 8), alpha: 0.45, fadeIn: 0.1, fadeOut: 0.45,
      life: Math.max(0.6, Math.min(rand(2, 2.8), remaining())), color: pick(cols), draw: D.smoke,
    });
  });
  await fx.wait(1100);
  for (let i = 0; i < 3; i++) {
    fx.add({
      x: G.mouth.x, y: G.mouth.y - 20 * s, vy: -rand(140, 190) * s, drag: 0.3, life: 2.2,
      fadeIn: 0.1, fadeOut: 0.5, size: 20 * s, grow: 70 * s, width: 12 * s, color: shade(base, 0.6), alpha: 0.75,
      draw: (g, p, k) => {
        g.lineWidth = p.width * (1 - k * 0.5);
        g.strokeStyle = p.color;
        g.beginPath();
        g.ellipse(p.x, p.y, p.size + p.grow * easeOut(k), (p.size + p.grow * easeOut(k)) * 0.38, 0, 0, TAU);
        g.stroke();
      },
    });
    await fx.wait(380);
  }
  await fx.wait(2200);
}

// ---- etoiles: golden stars and a shooting star -----------------------------
async function etoiles(fx) {
  const G = fx.geo();
  const s = G.s;
  fx.tint("#120a2e", 0.38, 500);
  fx.sfx.etoiles();
  for (let i = 0; i < 34; i++) {
    const a = rand(-Math.PI * 0.92, -Math.PI * 0.08), v = rand(300, 950) * s;
    fx.add({
      x: G.mouth.x, y: G.mouth.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, drag: 1.8, ay: 30 * s,
      life: rand(2.8, 3.8), fadeOut: 0.3, size: rand(10, 26) * s, vr: rand(-3, 3), twinkle: rand(4, 9),
      phase: rand(0, 6), color: pick(GOLD), halo: "#ffcf4a", draw: D.star,
    });
  }
  for (let i = 0; i < 70; i++) {
    fx.add({
      x: rand(0, G.W), y: rand(0, G.H * 0.8), life: rand(1.2, 2.2), fadeIn: 0.3, fadeOut: 0.5,
      size: rand(3, 7) * s, twinkle: rand(6, 12), phase: rand(0, 6), color: pick(["#ffffff", "#fff1a8"]),
      draw: D.sparkle, blend: "lighter",
      update(p, dt) {
        if (p.wait > 0) { p.wait -= dt; p.age = 0; }
        return true;
      },
      wait: rand(0, 2),
    });
  }
  await fx.wait(1300);
  const x0 = -60 * s, y0 = G.H * 0.1, x1 = G.W * 0.75, y1 = G.H * 0.32;
  fx.add({
    x: x0, y: y0, life: 0.9, fadeOut: 0.2, size: 6 * s, color: "#ffffff",
    update(p) {
      const k = p.age / p.life;
      p.x = x0 + (x1 - x0) * k;
      p.y = y0 + (y1 - y0) * k;
      return true;
    },
    draw(g, p) {
      const tail = 0.18;
      const tx = p.x - (x1 - x0) * tail, ty = p.y - (y1 - y0) * tail;
      const gr = g.createLinearGradient(tx, ty, p.x, p.y);
      gr.addColorStop(0, "rgba(255,255,255,0)");
      gr.addColorStop(1, "rgba(255,250,220,1)");
      g.strokeStyle = gr;
      g.lineWidth = p.size;
      g.lineCap = "round";
      g.beginPath(); g.moveTo(tx, ty); g.lineTo(p.x, p.y); g.stroke();
      const r = p.size * 4;
      g.drawImage(softSprite("#fff6c8"), p.x - r, p.y - r, r * 2, r * 2);
    },
  });
  await fx.wait(2900);
}

// ---- electrique: lightning from the flask ---------------------------------
async function electrique(fx) {
  const G = fx.geo();
  const s = G.s;
  fx.sfx.electrique();
  fx.cls(fx.els.root, "fx-zap");
  const targets = [
    ...G.bottles.map((b) => ({ x: b.x, y: b.y + b.h * 0.1 })),
    { x: G.W * 0.05, y: G.H * 0.2 }, { x: G.W * 0.95, y: G.H * 0.22 },
    { x: G.W * 0.3, y: 0 }, { x: G.W * 0.7, y: 0 }, { x: G.W * 0.5, y: 0 },
  ];
  // At most three gentle full-screen flashes (well under three per second).
  const flashes = [0.2, 1.1, 2.0];
  let bolts = [];
  let next = 0;
  const t0 = performance.now();
  fx.layer((g, dt, now) => {
    const t = (now - t0) / 1000;
    if (t >= next && t < 3.0) {
      bolts = [];
      const count = 2 + ((Math.random() * 2) | 0);
      for (let i = 0; i < count; i++) {
        const from = { x: G.mouth.x + rand(-10, 10) * s, y: G.mouth.y + rand(0, 40) * s };
        const to = pick(targets);
        const pts = jag(from, to, 6, s);
        bolts.push(pts);
        const mid = pts[(pts.length / 2) | 0];
        bolts.push(jag(mid, { x: mid.x + rand(-160, 160) * s, y: mid.y + rand(-120, 120) * s }, 4, s));
        for (let k = 0; k < 5; k++) {
          const a = rand(0, TAU), v = rand(150, 400) * s;
          fx.add({ x: to.x, y: to.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, ay: 600 * s, life: 0.4, size: 2 * s, color: "#bff3ff", draw: D.spark, blend: "lighter" });
        }
      }
      fx.sfx.zap();
      next = t + rand(0.08, 0.14);
    }
    const fade = t < 3.0 ? 1 : Math.max(0, 1 - (t - 3.0) / 0.25);
    g.globalCompositeOperation = "lighter";
    g.lineJoin = "round";
    g.lineCap = "round";
    for (const [w, col, a] of [[14, "#3ab8ff", 0.25], [5, "#9be8ff", 0.6], [2, "#ffffff", 1]]) {
      g.globalAlpha = a * fade;
      g.strokeStyle = col;
      g.lineWidth = w * s;
      g.beginPath();
      for (const pts of bolts) {
        g.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i++) g.lineTo(pts[i].x, pts[i].y);
      }
      g.stroke();
    }
    g.globalCompositeOperation = "source-over";
    for (const f of flashes) {
      if (t >= f && t < f + 0.12) {
        g.globalAlpha = 0.16 * (1 - (t - f) / 0.12);
        g.fillStyle = "#dff6ff";
        g.fillRect(0, 0, G.W, G.H);
      }
    }
  });
  await fx.wait(3400);
}

function jag(a, b, depth, s) {
  let pts = [a, b];
  let disp = Math.hypot(b.x - a.x, b.y - a.y) * 0.22;
  for (let d = 0; d < depth; d++) {
    const out = [pts[0]];
    for (let i = 1; i < pts.length; i++) {
      const p = pts[i - 1], q = pts[i];
      out.push({ x: (p.x + q.x) / 2 + rand(-disp, disp), y: (p.y + q.y) / 2 + rand(-disp, disp) }, q);
    }
    pts = out;
    disp *= 0.55;
    if (disp < 2 * s) break;
  }
  return pts;
}

// ---- danse: the whole lab dances under a disco ball ------------------------
async function danse(fx) {
  const G = fx.geo();
  const s = G.s;
  fx.sfx.danse();
  fx.cls(fx.els.root, "fx-dance");
  fx.tint("#1a0830", 0.3, 400);
  const bx = G.W / 2, by = G.H * 0.13, br = 34 * s;
  const spotCols = ["#ff4fd8", "#4fd2ff", "#ffe14f", "#7dff6a"];
  const t0 = performance.now();
  fx.layer((g, dt, now) => {
    const t = (now - t0) / 1000;
    const drop = t < 0.6 ? easeOut(t / 0.6) : t > 4.1 ? 1 - easeInOut(clamp((t - 4.1) / 0.5, 0, 1)) : 1;
    const y = -br * 2 + (by + br * 2) * drop;
    const fade = t > 4.1 ? 1 - clamp((t - 4.1) / 0.5, 0, 1) : Math.min(1, t / 0.4);
    // Moving spotlights.
    g.globalCompositeOperation = "lighter";
    for (let i = 0; i < spotCols.length; i++) {
      const sx = G.W * (0.5 + 0.42 * Math.sin(t * 1.6 + i * 1.7));
      const sy = G.H * (0.55 + 0.3 * Math.sin(t * 2.1 + i * 2.3));
      const r = G.H * 0.3;
      g.globalAlpha = 0.32 * fade;
      g.drawImage(softSprite(spotCols[i]), sx - r, sy - r, r * 2, r * 2);
    }
    g.globalCompositeOperation = "source-over";
    // The disco ball.
    g.globalAlpha = 1;
    g.strokeStyle = "#cfc6d8";
    g.lineWidth = 2 * s;
    g.beginPath(); g.moveTo(bx, 0); g.lineTo(bx, y - br); g.stroke();
    g.save();
    g.beginPath(); g.arc(bx, y, br, 0, TAU); g.clip();
    g.fillStyle = "#8d86a0";
    g.fillRect(bx - br, y - br, br * 2, br * 2);
    const tile = br / 4;
    for (let row = -4; row < 4; row++) {
      for (let colI = -5; colI < 5; colI++) {
        const shift = (t * 30 * s) % tile;
        const x = bx + colI * tile + shift;
        const lum = 0.5 + 0.5 * Math.sin(colI * 1.3 + row * 2.1 + t * 7);
        g.fillStyle = `rgba(255,255,255,${0.15 + lum * 0.7})`;
        g.fillRect(x + 1, y + row * tile + 1, tile - 2, tile - 2);
      }
    }
    g.restore();
    g.globalCompositeOperation = "lighter";
    g.drawImage(softSprite("#ffffff"), bx - br * 2, y - br * 2, br * 4, br * 4);
  });
  fx.emit(5, 3.8, () => {
    fx.add({
      x: G.mouth.x + rand(-20, 20) * s, y: G.mouth.y, vx: rand(-120, 120) * s, vy: rand(-200, -120) * s,
      life: 1.6, size: rand(18, 28) * s, rot: rand(-0.3, 0.3), vr: rand(-1, 1), color: pick(fx.palette), draw: D.note,
    });
  });
  await fx.wait(4700);
}

// ---- dodo: lights dim and the lab falls asleep ----------------------------
async function dodo(fx) {
  const G = fx.geo();
  const s = G.s;
  fx.sfx.dodo();
  fx.tint("#070a26", 0.62, 900);
  fx.cls(fx.els.root, "fx-sleep");
  const t0 = performance.now();
  fx.layer((g, dt, now) => {
    const t = (now - t0) / 1000;
    const a = Math.min(1, t / 1) * (t > 4.1 ? Math.max(0, 1 - (t - 4.1) / 0.6) : 1);
    const r = G.window.r * (2.4 + 0.15 * Math.sin(t * 2));
    g.globalCompositeOperation = "lighter";
    g.globalAlpha = 0.45 * a;
    g.drawImage(softSprite("#fff2b8"), G.window.x - r, G.window.y - r, r * 2, r * 2);
  });
  for (let i = 0; i < 7; i++) {
    await fx.wait(i === 0 ? 600 : 520);
    fx.add({
      x: G.mouth.x + 10 * s, y: G.mouth.y - 10 * s, vx: rand(40, 80) * s, vy: -rand(60, 90) * s,
      life: Math.min(2.4, 4.3 - (0.6 + i * 0.52)), size: 16 * s, rot: rand(-0.3, 0.3), color: "#d9d2ff",
      update(p, dt) {
        integrate(p, dt);
        p.x += Math.sin(p.age * 3) * 25 * s * dt;
        p.size = (16 + 26 * (p.age / 2.4)) * s;
        return true;
      },
      draw: D.zee,
    });
  }
  await fx.wait(1100);
}

// ---- pschitt: a gentle dud -------------------------------------------------
async function pschitt(fx) {
  const G = fx.geo();
  const s = G.s;
  fx.sfx.pschitt();
  fx.cls(fx.els.flask, "is-dud");
  fx.animate(fx.els.flask, [
    { transform: "none" },
    { transform: "scale(1.05, 0.93)", offset: 0.3 },
    { transform: "scale(0.97, 1.04)", offset: 0.6 },
    { transform: "none" },
  ], { duration: 700, easing: "ease-in-out" });
  await fx.wait(250);
  for (let i = 0; i < 7; i++) {
    fx.add({
      x: G.mouth.x + rand(-8, 8) * s, y: G.mouth.y, vx: rand(-50, 50) * s, vy: -rand(40, 110) * s, drag: 1,
      life: rand(1.1, 1.5), size: rand(14, 22) * s, grow: 2.2, color: "#9a93a3", alpha: 0.5, draw: D.smoke,
    });
  }
  await fx.wait(650);
  fx.add({
    x: G.mouth.x, y: G.mouth.y, vy: -45 * s, life: 1.1, fadeOut: 0, size: 9 * s, phase: 0, draw: D.bubble,
    update(p, dt) {
      if (p.age >= p.life - dt * 1.5) {
        fx.add({ x: p.x, y: p.y, size: p.size, grow: p.size * 0.6, width: 1.5 * s, color: "#ffffff", life: 0.2, fadeOut: 1, draw: D.ring });
        fx.sfx.pop();
        return false;
      }
      p.x += Math.sin(p.age * 4) * 15 * s * dt;
      p.y += p.vy * dt;
      return true;
    },
  });
  await fx.wait(1550);
}

// ---- celebrate: end of round party -----------------------------------------
export async function celebrate(fx) {
  const G = fx.geo();
  const s = G.s;
  fx.sfx.celebrate();
  fx.cls(fx.els.root, "fx-cheer");
  const palette = [...fx.palette, ...GOLD];
  const flutter = (p, dt) => {
    p.vy = Math.min(p.vy + p.ay * dt, p.fall);
    if (p.drag) {
      const f = Math.exp(-p.drag * dt);
      p.vx *= f;
    }
    p.x += (p.vx + Math.sin(p.age * p.f + p.phase) * 70 * s) * dt;
    p.y += p.vy * dt;
    p.rot += p.vr * dt;
    return true;
  };
  for (let i = 0; i < 170; i++) {
    const fall = rand(150, 280) * s;
    fx.add({
      x: rand(0, G.W), y: rand(-G.H * 0.5, -10 * s), vy: fall, ay: 0, fall, f: rand(2, 4), phase: rand(0, 6),
      life: 3.1, fadeOut: 0.15, size: rand(6, 11) * s, rot: rand(0, 6), vr: rand(-4, 4), flip: rand(5, 11),
      color: pick(palette), draw: D.confetti, update: flutter,
    });
  }
  for (let i = 0; i < 40; i++) {
    const a = rand(-Math.PI * 0.85, -Math.PI * 0.15), v = rand(500, 900) * s;
    fx.add({
      x: G.mouth.x, y: G.mouth.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, ay: 700 * s, drag: 1.5,
      fall: 200 * s, f: rand(2, 4), phase: rand(0, 6), life: 2.6, fadeOut: 0.2, size: rand(6, 10) * s,
      rot: rand(0, 6), vr: rand(-6, 6), flip: rand(5, 11), color: pick(palette), draw: D.confetti, update: flutter,
    });
  }
  await fx.wait(3100);
}

export const EFFECTS = {
  explosion, mousse, arcenciel, neige, feu_artifice, slime, bulles, fumee, etoiles, electrique, danse, dodo, pschitt,
};
