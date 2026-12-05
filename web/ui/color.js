// Small colour helpers shared by the lab and its effects.

export function hexToRgb(hex) {
  let h = String(hex ?? "").trim().replace(/^#/, "");
  if (h.length === 3) h = [...h].map((c) => c + c).join("");
  const n = Number.parseInt(h, 16);
  if (h.length !== 6 || !Number.isFinite(n)) return { r: 150, g: 140, b: 160 };
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

export function rgbToHex({ r, g, b }) {
  const c = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0");
  return `#${c(r)}${c(g)}${c(b)}`;
}

export function rgba(hex, a) {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${r},${g},${b},${a})`;
}

/** Blend two hex colours, t = 0 gives a, t = 1 gives b. */
export function mix(a, b, t) {
  const x = hexToRgb(a), y = hexToRgb(b);
  return rgbToHex({ r: x.r + (y.r - x.r) * t, g: x.g + (y.g - x.g) * t, b: x.b + (y.b - x.b) * t });
}

/** amt > 0 lightens toward white, amt < 0 darkens toward black. */
export function shade(hex, amt) {
  return amt >= 0 ? mix(hex, "#ffffff", amt) : mix(hex, "#000000", -amt);
}

function rgbToHsl({ r, g, b }) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return { h: h / 6, s, l };
}

function hslToRgb({ h, s, l }) {
  if (s === 0) return { r: l * 255, g: l * 255, b: l * 255 };
  const f = (p, q, t) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return { r: f(p, q, h + 1 / 3) * 255, g: f(p, q, h) * 255, b: f(p, q, h - 1 / 3) * 255 };
}

export function hueShift(hex, deg) {
  const hsl = rgbToHsl(hexToRgb(hex));
  hsl.h = (((hsl.h + deg / 360) % 1) + 1) % 1;
  return rgbToHex(hslToRgb(hsl));
}

export function saturation(hex) {
  return rgbToHsl(hexToRgb(hex)).s;
}

/**
 * Average of several colours, kept bright and saturated so a mix of three
 * potions looks magical rather than muddy.
 */
export function averageColor(hexes) {
  if (!hexes.length) return null;
  const rgbs = hexes.map(hexToRgb);
  const avg = { r: 0, g: 0, b: 0 };
  for (const c of rgbs) { avg.r += c.r; avg.g += c.g; avg.b += c.b; }
  avg.r /= rgbs.length; avg.g /= rgbs.length; avg.b /= rgbs.length;
  const meanS = rgbs.reduce((s, c) => s + rgbToHsl(c).s, 0) / rgbs.length;
  const hsl = rgbToHsl(avg);
  hsl.s = Math.max(hsl.s, meanS * 0.85);
  hsl.l = Math.min(0.62, Math.max(0.45, hsl.l));
  return rgbToHex(hslToRgb(hsl));
}
