// The lab on screen: createLab(rootEl, { potions, mixes, reactions }) → lab.
// API: docs/specs/contract.md, « Route B : le labo à l'écran ».
//
// Every method is safe in any order and at any time. Animated methods return
// a Promise that always resolves (never rejects), also when reset() or a
// newer call of the same kind cuts the animation short.

import { buildScene, FLASK, esc } from "./scene.js";
import { FxCanvas, D, TAU, rand, pick, integrate } from "./fx-canvas.js";
import { EFFECTS, celebrate as celebrateFx } from "./effects.js";
import { sfx, unlockAudio, stopAllSounds } from "./sfx.js";
import { averageColor, shade } from "./color.js";

export { SFX_VOLUME } from "./sfx.js";
export const EFFECT_IDS = Object.keys(EFFECTS);

const CSS_URL = new URL("../styles/lab.css", import.meta.url).href;
const ABORT = Symbol("lab-abort");
const RESET_MS = 700;
const TITLE_OUT_MS = 340;

function ensureStyles() {
  if (document.querySelector("link[data-lab-css]")) return;
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = CSS_URL;
  link.dataset.labCss = "";
  document.head.append(link);
}

const list = (v, key) => (Array.isArray(v) ? v : Array.isArray(v?.[key]) ? v[key] : []);
const reduceMotion = () => globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

// The title card's markup: a sunburst, rising bubbles in the potion colours,
// the title (one span per letter for the entrance) and the « Espace » key. `t`: the screen texts.
function buildTitle(colors, t) {
  const node = document.createElement("div");
  node.className = "lab-title";
  node.hidden = true;
  const palette = colors.length ? colors : ["#a259ff", "#ffd84a", "#3ddc84"];
  const bubbles = [];
  const N = 18;
  for (let i = 0; i < N; i++) {
    const s = rand(1.4, 4.6);
    bubbles.push(
      `<i style="--x:${(3 + (i * 94) / (N - 1) + rand(-2, 2)).toFixed(1)}%;--s:${s.toFixed(1)};` +
        `--c:${palette[i % palette.length]};--d:${rand(7, 13).toFixed(1)}s;--delay:${rand(0.4, 9).toFixed(1)}s;` +
        `--sway:${rand(-3, 3).toFixed(1)}"></i>`,
    );
  }
  let k = 0;
  const letters = (word) =>
    `<span class="title-word">${[...word].map((ch) => `<span class="title-letter" style="--k:${k++}">${esc(ch)}</span>`).join("")}</span>`;
  node.innerHTML = `
    <div class="title-burst"></div>
    <div class="title-bubbles">${bubbles.join("")}</div>
    <div class="title-stage">
      <h1 class="title-heading" aria-label="${esc(`${t.titleSmall} ${t.titleBig}`)}">
        <span class="title-small" aria-hidden="true">${esc(t.titleSmall)}</span>
        <span class="title-big" aria-hidden="true">${t.titleBig.split(/\s+/).filter(Boolean).map(letters).join(" ")}</span>
      </h1>
      <div class="title-key"><span class="keycap">${esc(t.space)}</span></div>
    </div>`;
  return node;
}

// `texts`: the screen texts of the language pack (content/<lang>/pack.json, `screen`).
export function createLab(rootEl, { potions = [], mixes = {}, reactions = [], texts = {} } = {}) {
  if (!rootEl) throw new Error("createLab: root element missing");
  ensureStyles();
  const t = Object.fromEntries(
    ["titleSmall", "titleBig", "space", "enter", "assistant", "record", "grimoire"].map((key) => [key, String(texts[key] ?? "")]),
  );

  const potionList = list(potions, "potions")
    .filter((p) => p && p.id)
    .map((p) => ({ id: String(p.id), key: String(p.key ?? p.id[0] ?? "?"), label: String(p.label ?? p.id), color: p.color || "#999999" }));
  const mixTable = (potions && !Array.isArray(potions) && potions.mixes) || mixes || {};
  const reactionNames = new Map(list(reactions, "reactions").filter((r) => r?.id).map((r) => [r.id, r.name || r.id]));
  const potionById = new Map(potionList.map((p, i) => [p.id, { ...p, index: i }]));
  const colorOf = (id) => potionById.get(id)?.color ?? "#7b6a8a";

  const root = rootEl;
  root.classList.add("lab");
  root.innerHTML = buildScene(potionList, t);
  const $ = (sel) => root.querySelector(sel);
  const els = {
    root,
    world: $(".lab-world"),
    tint: $(".lab-tint"),
    canvas: $(".lab-fx"),
    flaskSlot: $(".flask-slot"),
    flaskDance: $(".flask-dance"),
    flask: $(".flask"),
    flaskSvg: $(".flask-svg"),
    liquid: $(".flask-liquid"),
    window: $(".lab-window"),
    mode: $(".hud-mode"),
    record: $(".hud-record"),
    objective: $(".hud-objective"),
    turn: $(".hud-turn"),
    grimoire: $(".hud-grimoire"),
    prompt: $(".hud-prompt"),
    listen: $(".hud-listen"),
    subtitle: $(".hud-subtitle"),
    robot: $(".hud-robot"),
    menu: $(".lab-menu"),
  };
  els.title = buildTitle(potionList.map((p) => p.color), t);
  root.append(els.title);
  const bottles = new Map();
  root.querySelectorAll(".bottle").forEach((el) => {
    bottles.set(el.dataset.potion, { el, move: el.querySelector(".bottle-move") });
  });
  els.bottles = [...bottles.values()].map((b) => b.el);

  const canvas = new FxCanvas(els.canvas);
  const ro = new ResizeObserver(() => canvas.resize());
  ro.observe(root);

  const onGesture = () => unlockAudio();
  window.addEventListener("keydown", onGesture, true);
  window.addEventListener("pointerdown", onGesture, true);

  // ---- flask state ----------------------------------------------------------
  let poured = [];
  let surfaceY = FLASK.hiddenY;

  function mixColor(ids) {
    if (!ids.length) return null;
    const uniq = [...new Set(ids)].sort();
    if (uniq.length === 1) return colorOf(uniq[0]);
    const key = uniq.join("+");
    if (uniq.length === 2 && mixTable[key]) return mixTable[key];
    return averageColor(ids.map(colorOf));
  }

  function renderLiquid() {
    const n = poured.length;
    const level = n ? 0.9 * (1 - 0.7 ** n) : 0;
    surfaceY = n ? FLASK.bottomY - level * (FLASK.bottomY - FLASK.topY) : FLASK.hiddenY;
    const color = mixColor(poured);
    els.liquid.style.transform = `translateY(${surfaceY.toFixed(1)}px)`;
    els.liquid.style.setProperty("--depth", `${Math.max(20, FLASK.bottomY - surfaceY - 14).toFixed(0)}px`);
    if (color) {
      root.style.setProperty("--liq", color);
      root.style.setProperty("--liq-light", shade(color, 0.35));
    }
    root.classList.toggle("has-liquid", n > 0);
    root.style.setProperty("--level", level.toFixed(3));
  }

  // ---- geometry for effects (CSS pixels, relative to the root) -------------
  function geo() {
    const R = root.getBoundingClientRect();
    const W = R.width || 1, H = R.height || 1;
    const u = Math.min(H / 100, (W * 0.5625) / 100);
    const f = els.flaskSvg.getBoundingClientRect();
    const sx = f.width / FLASK.w, sy = f.height / FLASK.h;
    const X = (x) => f.left - R.left + x * sx;
    const Y = (y) => f.top - R.top + y * sy;
    const w = els.window.getBoundingClientRect();
    return {
      W, H, u, s: u / 10,
      mouth: { x: X(FLASK.cx), y: Y(FLASK.mouthY) },
      body: { x: X(FLASK.cx), y: Y(FLASK.bodyY), r: FLASK.bodyR * sx },
      surfaceY: Y(Math.min(surfaceY, FLASK.bottomY)),
      bottles: potionList.map((p) => {
        const r = bottles.get(p.id).el.getBoundingClientRect();
        return { id: p.id, color: p.color, x: r.left - R.left + r.width / 2, y: r.top - R.top, w: r.width, h: r.height };
      }),
      window: { x: w.left - R.left + w.width / 2, y: w.top - R.top + w.height / 2, r: w.width / 2 },
    };
  }

  // ---- tasks: every animation is a cancellable task -------------------------
  const live = new Set();
  const exclusive = new Map();
  const classRefs = new Map();
  let tintOwner = null;
  let ownerSeq = 0;

  function addClass(el, c) {
    let m = classRefs.get(el);
    if (!m) classRefs.set(el, (m = new Map()));
    m.set(c, (m.get(c) || 0) + 1);
    el.classList.add(c);
  }
  function releaseClass(el, c) {
    const m = classRefs.get(el);
    const n = (m?.get(c) || 1) - 1;
    if (n > 0) m.set(c, n);
    else {
      m?.delete(c);
      el.classList.remove(c);
    }
  }

  function makeFx(signal, owner) {
    const cleanups = [];
    const fx = {
      signal,
      els,
      sfx,
      palette: potionList.map((p) => p.color),
      geo,
      color: () => mixColor(poured),
      wait(ms) {
        return new Promise((resolve, reject) => {
          if (signal.aborted) return reject(ABORT);
          const onAbort = () => { clearTimeout(id); reject(ABORT); };
          const id = setTimeout(() => { signal.removeEventListener("abort", onAbort); resolve(); }, ms);
          signal.addEventListener("abort", onAbort, { once: true });
        });
      },
      add(p) {
        p.owner = owner;
        return canvas.add(p);
      },
      layer(fn, front = false) {
        const off = canvas.layer(fn, { front, owner });
        cleanups.push(off);
        return off;
      },
      emit(rate, dur, spawn) {
        let acc = 0, t = 0;
        const off = fx.layer((g, dt) => {
          t += dt;
          if (t > dur) { off(); return; }
          acc += rate * dt;
          while (acc >= 1) { acc -= 1; spawn(t / dur); }
        });
      },
      animate(el, frames, opts) {
        if (!el?.animate) return null;
        const a = el.animate(frames, typeof opts === "number" ? { duration: opts } : opts);
        cleanups.push(() => a.cancel());
        return a;
      },
      cls(el, c) {
        if (!el) return;
        addClass(el, c);
        cleanups.push(() => releaseClass(el, c));
      },
      tint(color, opacity, ms = 600) {
        tintOwner = owner;
        els.tint.style.transitionDuration = `${ms}ms`;
        els.tint.style.background = color;
        els.tint.style.opacity = String(opacity);
        cleanups.push(() => {
          if (tintOwner !== owner) return;
          tintOwner = null;
          els.tint.style.transitionDuration = "600ms";
          els.tint.style.opacity = "0";
        });
      },
      shake(ms, amp = 1) {
        if (reduceMotion()) return;
        const u = geo().u * amp;
        const frames = [];
        for (let i = 0; i < 9; i++) {
          const k = 1 - i / 9;
          frames.push({ transform: `translate(${(rand(-1.6, 1.6) * u * k).toFixed(1)}px, ${(rand(-1.2, 1.2) * u * k).toFixed(1)}px) rotate(${(rand(-0.6, 0.6) * k).toFixed(2)}deg)` });
        }
        frames.push({ transform: "none" });
        fx.animate(els.world, frames, { duration: ms, easing: "linear" });
      },
      emptyFlask() {
        poured = [];
        renderLiquid();
      },
      onCleanup(fn) { cleanups.push(fn); },
      cleanup() {
        while (cleanups.length) {
          try { cleanups.pop()(); } catch (e) { console.error("[lab] cleanup", e); }
        }
        canvas.fadeOwner(owner);
      },
    };
    return fx;
  }

  function run(key, body) {
    const prev = key && exclusive.get(key);
    if (prev) prev.abort();
    const ctrl = new AbortController();
    const owner = ++ownerSeq;
    const entry = { abort: () => ctrl.abort() };
    live.add(entry);
    if (key) exclusive.set(key, entry);
    const fx = makeFx(ctrl.signal, owner);
    return (async () => {
      try {
        await body(fx);
      } catch (e) {
        if (e !== ABORT) console.error(`[lab] ${key}`, e);
      } finally {
        fx.cleanup();
        live.delete(entry);
        if (key && exclusive.get(key) === entry) exclusive.delete(key);
      }
    })();
  }

  // ---- pour ------------------------------------------------------------------
  function pour(potionId) {
    const b = bottles.get(potionId);
    if (!b) return Promise.resolve();
    poured.push(potionId);
    const color = colorOf(potionId);
    return run(`pour:${potionId}`, async (fx) => {
      fx.onCleanup(renderLiquid); // the flask always ends up showing every pour
      const G = geo();
      const s = G.s;
      const me = G.bottles.find((x) => x.id === potionId);
      const dir = me.x < G.mouth.x ? 1 : -1;
      const lift = 9 * G.u;
      const side = 3 * G.u * dir;
      const tilt = 58 * dir;
      fx.sfx.cork();
      fx.sfx.pour();
      // The cork pops off (0-150 ms, the bottle has barely started to tilt), stays hidden
      // while the bottle pours and drops back on the neck as it comes upright
      // (1335-1440 ms; the bottle is level at 1500). Units are the bottle svg's.
      // Reduced motion: it only disappears and reappears.
      const cork = b.el.querySelector(".bottle-cork");
      const still = { transform: "none" };
      const away = (x, y, r, opacity) => ({ transform: `translate(${x}px, ${y}px) rotate(${r}deg)`, opacity });
      fx.animate(cork, reduceMotion()
        ? [
          { opacity: 1, offset: 0 }, { opacity: 0, offset: 0.1 },
          { opacity: 0, offset: 0.89 }, { opacity: 1, offset: 0.96 }, { opacity: 1, offset: 1 },
        ]
        : [
          { ...still, opacity: 1, offset: 0 },
          { ...away(-5 * dir, -28, -22 * dir, 1), offset: 0.1, easing: "ease-in" },
          { ...away(-10 * dir, -14, -48 * dir, 0), offset: 0.2 },
          { ...away(-10 * dir, -14, -48 * dir, 0), offset: 0.88 },
          { ...away(0, -22, 8 * dir, 1), offset: 0.89, easing: "ease-in" },
          { ...still, opacity: 1, offset: 0.96 },
          { ...away(0, -3, 0, 1), offset: 0.975 },
          { ...still, opacity: 1, offset: 1 },
        ], { duration: 1500 });
      fx.animate(b.move, [
        { transform: "none" },
        { transform: `translate(${side}px, ${-lift}px) rotate(${tilt}deg)`, offset: 0.26 },
        { transform: `translate(${side}px, ${-lift}px) rotate(${tilt}deg)`, offset: 0.72 },
        { transform: "none" },
      ], { duration: 1500, easing: "ease-in-out" });
      await fx.wait(380);

      // Mouth of the tilted bottle (rotation about 50% 70% of the bottle box).
      const th = (tilt * Math.PI) / 180;
      const ox = me.x + side, oy = me.y + me.h * 0.7 - lift;
      const r = me.h * 0.66;
      const mx = ox + Math.sin(th) * r, my = oy - Math.cos(th) * r;
      const N = { x: G.mouth.x, y: G.mouth.y };
      const T = 0.32 + Math.hypot(N.x - mx, N.y - my) / (2600 * s);
      const grav = 2400 * s;
      const stopY = geoSurfaceAfter(G);
      let splashed = false;
      const streamDrop = () => {
        const jx = rand(-4, 4) * s, jt = rand(-0.03, 0.03);
        const t = T + jt;
        const sx = mx + jx, sy = my;
        fx.add({
          x: sx, y: sy, vx: (N.x + jx * 0.3 - sx) / t, vy: (N.y - sy - 0.5 * grav * t * t) / t, ay: grav,
          size: rand(4, 7) * s, color, life: 3, fadeOut: 0, phase: 0, draw: D.drop,
          update(p, dt) {
            if (!p.down && p.age >= t) {
              p.down = true;
              p.x = N.x + rand(-6, 6) * s;
              p.vx = 0;
              p.vy = Math.max(p.vy, 600 * s);
            }
            integrate(p, dt);
            if (p.down && p.y >= stopY) {
              if (!splashed) {
                splashed = true;
                renderLiquid();
                fx.sfx.splash();
              }
              if (Math.random() < 0.35) {
                fx.add({ x: p.x, y: p.y, vx: rand(-120, 120) * s, vy: -rand(120, 260) * s, ay: 1600 * s, life: 0.3, size: 3 * s, color, draw: D.dot });
              }
              return false;
            }
            return true;
          },
        });
      };
      fx.emit(110, 0.5, streamDrop);
      const flight = Math.max(380, T * 1000 + 200);
      await fx.wait(flight);
      renderLiquid();
      await fx.wait(Math.max(200, 1500 - 380 - flight));
    });
  }

  // Screen y of the liquid surface once this pour is shown (drops stop there).
  function geoSurfaceAfter(G) {
    const n = poured.length;
    const level = 0.9 * (1 - 0.7 ** n);
    const y = FLASK.bottomY - level * (FLASK.bottomY - FLASK.topY);
    const f = els.flaskSvg.getBoundingClientRect();
    const R = root.getBoundingClientRect();
    return f.top - R.top + y * (f.height / FLASK.h) - 4 * G.s;
  }

  // ---- shake -----------------------------------------------------------------
  function shake() {
    return run("shake", async (fx) => {
      const G = geo();
      const s = G.s;
      fx.sfx.shake();
      fx.cls(root, "is-sloshing");
      const frames = [];
      for (let i = 0; i <= 10; i++) {
        const k = i === 10 ? 0 : (i % 2 ? -1 : 1) * (1 - i / 14);
        frames.push({ transform: `translateX(${(k * 1.2 * G.u).toFixed(1)}px) rotate(${(k * 9).toFixed(1)}deg)` });
      }
      fx.animate(els.flask, frames, { duration: 1100, easing: "ease-in-out" });
      if (poured.length) {
        const top = G.surfaceY;
        const bottom = G.body.y + G.body.r * 0.85;
        fx.emit(45, 1.0, () => {
          fx.add({
            x: G.body.x + rand(-0.55, 0.55) * G.body.r, y: rand(top + 20 * s, bottom), vy: -rand(60, 140) * s,
            life: 0.5, size: rand(2, 6) * s, color: "rgba(255,255,255,0.75)", draw: D.dot,
          });
        });
      }
      await fx.wait(1150);
    });
  }

  // ---- flashPotion -------------------------------------------------------------
  function flashPotion(potionId, kind = "hint") {
    const b = bottles.get(potionId);
    if (!b) return Promise.resolve();
    const info = potionById.get(potionId);
    return run(`flash:${potionId}`, async (fx) => {
      const G = geo();
      const s = G.s;
      const me = G.bottles.find((x) => x.id === potionId);
      if (kind === "ok") {
        fx.sfx.ok();
        fx.cls(b.el, "is-ok");
        fx.animate(b.move, [
          { transform: "none" }, { transform: `translateY(${-3 * G.u}px) scale(1.05)`, offset: 0.4 }, { transform: "none" },
        ], { duration: 500, easing: "ease-out" });
        for (let i = 0; i < 14; i++) {
          const a = rand(-Math.PI, 0), v = rand(200, 420) * s;
          fx.add({
            x: me.x, y: me.y + me.h * 0.2, vx: Math.cos(a) * v, vy: Math.sin(a) * v, ay: 500 * s, drag: 1.5,
            life: 0.8, size: rand(6, 11) * s, rot: rand(0, 6), vr: rand(-4, 4), color: pick(["#ffd84a", "#fff1a8", "#ffffff"]), draw: D.star,
          });
        }
        await fx.wait(900);
      } else if (kind === "bad") {
        fx.sfx.bad();
        fx.cls(b.el, "is-bad");
        fx.animate(b.move, [
          { transform: "none" }, { transform: "rotate(-11deg)" }, { transform: "rotate(10deg)" },
          { transform: "rotate(-8deg)" }, { transform: "rotate(6deg)" }, { transform: "none" },
        ], { duration: 700, easing: "ease-in-out" });
        await fx.wait(850);
      } else {
        fx.sfx.hint(info.index);
        fx.cls(b.el, "is-hint");
        fx.animate(b.move, [
          { transform: "none" }, { transform: `translateY(${-4.5 * G.u}px) scale(1.07)`, offset: 0.28 },
          { transform: "none", offset: 0.55 }, { transform: `translateY(${-1.8 * G.u}px)`, offset: 0.75 }, { transform: "none" },
        ], { duration: 1000, easing: "ease-out" });
        for (let i = 0; i < 2; i++) {
          fx.add({
            x: me.x, y: me.y + me.h * 0.55, size: me.w * 0.45, grow: me.w * (0.9 + i * 0.3), width: (6 - i * 2) * s,
            color: shade(info.color, 0.4), life: 0.9 + i * 0.2, fadeOut: 0.7, draw: D.ring, blend: "lighter",
          });
        }
        await fx.wait(1250);
      }
    });
  }

  // ---- react / celebrate -------------------------------------------------------
  function react(effectId) {
    let effect = EFFECTS[effectId];
    if (!effect) {
      console.warn(`[lab] unknown effect "${effectId}", playing pschitt`);
      effect = EFFECTS.pschitt;
    }
    return run("react", effect);
  }

  function celebrate() {
    return run("celebrate", celebrateFx);
  }

  // ---- reset -------------------------------------------------------------------
  function reset() {
    poured = [];
    for (const t of [...live]) t.abort();
    canvas.clear();
    stopAllSounds();
    tintOwner = null;
    els.tint.style.transitionDuration = "300ms";
    els.tint.style.opacity = "0";
    renderLiquid();
    setPrompt(null);
    setChoice(null);
    return new Promise((resolve) => setTimeout(resolve, RESET_MS));
  }

  // ---- HUD -------------------------------------------------------------------
  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };
  const pop = (node) => node.animate?.([{ transform: "scale(0.85)" }, { transform: "scale(1.08)" }, { transform: "none" }], { duration: 320, easing: "ease-out" });

  function setMode(mode) {
    const label = mode && (mode.label ?? mode.id);
    els.mode.hidden = !label;
    els.mode.textContent = label ? String(label) : "";
    if (mode?.id) els.mode.dataset.mode = mode.id;
    else delete els.mode.dataset.mode;
  }

  function setObjective(obj) {
    const steps = Array.isArray(obj?.steps) ? obj.steps : [];
    const forbidden = Array.isArray(obj?.forbidden) ? obj.forbidden : [];
    // `slots`: how many places there are in all (mode Libre); the empty ones are drawn after the
    // steps, and those beyond `needed` are optional.
    const slots = Math.max(steps.length, Math.floor(Number(obj?.slots) || 0));
    const needed = obj?.needed == null ? slots : Math.floor(Number(obj.needed) || 0);
    if (!obj || (!steps.length && !forbidden.length && !obj.doubt && !slots)) {
      els.objective.hidden = true;
      els.objective.replaceChildren();
      return;
    }
    const done = Math.max(0, Math.min(steps.length, Math.floor(Number(obj.done) || 0)));
    const hidden = !!obj.hidden;
    const nodes = [];
    steps.forEach((id, i) => {
      if (i) nodes.push(el("i", "pill-arrow"));
      const pill = el("span", "pill");
      pill.style.setProperty("--c", colorOf(id));
      if (i < done) pill.classList.add("is-done");
      else if (hidden) pill.classList.add("is-hidden");
      if (i === done) pill.classList.add("is-next");
      nodes.push(pill);
    });
    for (let i = steps.length; i < slots; i++) {
      if (i) nodes.push(el("i", "pill-arrow"));
      const pill = el("span", "pill is-empty");
      if (i >= needed) pill.classList.add("is-optional");
      if (i === steps.length && i < needed) pill.classList.add("is-next");
      nodes.push(pill);
    }
    // `doubt`: one more potion that the Docteur has forgotten, shown as « ? » (mode Piège).
    if (obj.doubt) {
      if (steps.length) nodes.push(el("i", "pill-arrow"));
      const pill = el("span", "pill is-doubt", "?");
      if (done === steps.length) pill.classList.add("is-next");
      nodes.push(pill);
    }
    if (forbidden.length) {
      if (steps.length) nodes.push(el("i", "pill-gap"));
      for (const id of forbidden) {
        const pill = el("span", "pill is-forbidden");
        pill.style.setProperty("--c", colorOf(id));
        nodes.push(pill);
      }
    }
    els.objective.style.setProperty("--n", String(slots + forbidden.length + (obj.doubt ? 1 : 0)));
    els.objective.replaceChildren(...nodes);
    els.objective.hidden = false;
  }

  function setSubtitle(text) {
    const t = text == null ? "" : String(text).trim();
    els.subtitle.hidden = !t;
    els.subtitle.firstElementChild.textContent = t;
    els.subtitle.classList.toggle("is-long", t.length > 90);
  }

  function setGrimoire(g) {
    if (!g) {
      els.grimoire.hidden = true;
      return;
    }
    const found = Array.isArray(g.discovered) ? g.discovered : [];
    const total = Number.isFinite(Number(g.total)) && g.total != null ? Number(g.total) : reactionNames.size;
    els.grimoire.querySelector(".grim-title b").textContent = `${found.length} / ${total}`;
    els.grimoire.querySelector(".grim-list").replaceChildren(...found.map((id) => el("li", null, reactionNames.get(id) ?? String(id))));
    els.grimoire.classList.toggle("is-crowded", found.length > 10);
    els.grimoire.hidden = false;
  }

  // `name` (optional): the child's first name, shown instead of « Assistant 3 ».
  function setTurn(n, name) {
    const v = n == null ? null : Math.floor(Number(n));
    if (!Number.isFinite(v)) {
      els.turn.hidden = true;
      return;
    }
    const b = els.turn.querySelector("b");
    const label = typeof name === "string" && name.trim() ? name.trim() : String(v);
    const word = els.turn.querySelector(".hud-turn-word");
    if (word) word.hidden = label !== String(v);
    els.turn.classList.toggle("hud-turn--name", label !== String(v));
    const changed = b.textContent !== label || els.turn.hidden;
    b.textContent = label;
    els.turn.hidden = false;
    if (changed) pop(els.turn);
  }

  function setRecord(n) {
    const v = n == null ? null : Math.floor(Number(n));
    if (!Number.isFinite(v)) {
      els.record.hidden = true;
      return;
    }
    const b = els.record.querySelector("b");
    const changed = b.textContent !== String(v);
    b.textContent = String(v);
    els.record.hidden = false;
    if (changed) pop(els.record);
  }

  function setPrompt(kind) {
    // "talk": the space bar opens the microphone (a microphone is drawn next to the key).
    const text = kind === "shake" || kind === "space" || kind === "talk" ? t.space : kind === "next" || kind === "enter" ? t.enter : null;
    els.prompt.hidden = !text;
    els.prompt.dataset.kind = text ? kind : "";
    els.prompt.firstElementChild.textContent = text ?? "";
  }

  // The robot's microphone is open: a child may speak now. `kind` "voice" (voice play, open during
  // every wait): a smaller sign beside the key prompt, which must stay readable.
  function setListening(on, kind = null) {
    els.listen.hidden = !on;
    els.listen.classList.toggle("hud-listen--voice", Boolean(on) && kind === "voice");
  }

  // The bottles the Docteur hesitates between (mode Piège) stay marked until the choice;
  // the other bottles are dimmed. `null` (or reset()) clears it.
  function setChoice(ids) {
    const chosen = new Set(Array.isArray(ids) ? ids.map(String) : []);
    for (const [id, b] of bottles) b.el.classList.toggle("is-choice", chosen.has(id));
    root.classList.toggle("is-choosing", chosen.size > 0);
  }

  function setRobotStatus(status) {
    els.robot.dataset.status = status === "live" || status === "mock" ? status : "";
  }

  function showMenu(modes) {
    const items = list(modes, "modes");
    if (!modes || !items.length) {
      els.menu.hidden = true;
      els.menu.replaceChildren();
      root.classList.remove("menu-open");
      return;
    }
    showTitle(false);
    const title = el("h1", "menu-title");
    title.append(el("span", "menu-title-small", t.titleSmall), " ", el("span", "menu-title-big", t.titleBig));
    const cards = el("div", "menu-cards");
    cards.style.setProperty("--count", String(items.length));
    items.forEach((m, i) => {
      const card = el("div", "menu-card");
      card.style.setProperty("--c", potionList[(i * 2 + 1) % Math.max(1, potionList.length)]?.color ?? "#a259ff");
      card.style.setProperty("--i", String(i));
      card.append(el("span", "keycap", String(m.key ?? i + 1)), el("span", "menu-label", String(m.label ?? m.id ?? "")));
      if (m.hint) card.append(el("span", "menu-hint", String(m.hint)));
      cards.append(card);
    });
    const inner = el("div", "menu-inner");
    inner.append(title, cards);
    els.menu.replaceChildren(inner);
    els.menu.hidden = false;
    root.classList.add("menu-open");
  }

  // Title card: shown above the lab (and above an open menu) until showTitle(false)
  // or showMenu(modes). Showing it again after it was hidden replays the entrance.
  let titleTimer = 0;
  function hideTitleNow() {
    titleTimer = 0;
    els.title.hidden = true;
    els.title.classList.remove("is-leaving");
    root.classList.remove("title-open", "title-up");
  }

  function showTitle(on) {
    const node = els.title;
    clearTimeout(titleTimer);
    titleTimer = 0;
    if (on) {
      node.classList.remove("is-leaving");
      node.hidden = false;
      root.classList.add("title-open", "title-up");
      return;
    }
    if (node.hidden) return hideTitleNow();
    root.classList.remove("title-open");
    if (reduceMotion()) return hideTitleNow();
    node.classList.add("is-leaving");
    titleTimer = setTimeout(hideTitleNow, TITLE_OUT_MS);
  }

  function destroy() {
    clearTimeout(titleTimer);
    reset();
    ro.disconnect();
    window.removeEventListener("keydown", onGesture, true);
    window.removeEventListener("pointerdown", onGesture, true);
    root.replaceChildren();
    root.classList.remove("lab");
  }

  renderLiquid();

  return {
    showTitle,
    showMenu,
    setMode,
    setObjective,
    flashPotion,
    pour,
    shake,
    react,
    reset,
    setSubtitle,
    setGrimoire,
    celebrate,
    setRobotStatus,
    setTurn,
    setPrompt,
    setListening,
    setChoice,
    setRecord,
    destroy,
  };
}
