// Static markup of the lab: wall, window, lamps, bench, the six bottles and
// the big flask. Everything is drawn in SVG/CSS, no image files.

import { shade } from "./color.js";

// Three bottle shapes in a 200 x 360 box, alternated along the shelf.
const SHAPES = [
  {
    glass: "M78 58 V162.6 A95 95 0 1 0 122 162.6 V58 Z",
    label: [35, 190, 130, 134],
    shine: "M36 230 Q40 196 66 178",
  },
  {
    glass: "M80 58 V118 C80 150 18 146 18 192 V322 Q18 350 46 350 H154 Q182 350 182 322 V192 C182 146 120 150 120 118 V58 Z",
    label: [33, 196, 134, 132],
    shine: "M27 205 V250",
  },
  {
    glass: "M84 58 V132 L14 312 Q6 350 46 350 H154 Q194 350 186 312 L116 132 V58 Z",
    label: [36, 206, 128, 132],
    shine: "M74 156 L56 200",
  },
];

// Flask geometry, in its 400 x 600 box. lab.js uses the same numbers.
export const FLASK = {
  w: 400, h: 600, cx: 200, mouthY: 22, bodyY: 360, bodyR: 157,
  bottomY: 517, topY: 206, hiddenY: 545,
};

export const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

let uid = 0;

function bottleSvg(p, i, id) {
  const shape = SHAPES[i % SHAPES.length];
  const [lx, ly, lw, lh] = shape.label;
  const c = p.color;
  return `
  <svg class="bottle-svg" viewBox="0 0 200 360" aria-hidden="true">
    <defs>
      <clipPath id="${id}-clip"><path d="${shape.glass}"/></clipPath>
      <linearGradient id="${id}-liq" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="${shade(c, 0.35)}"/>
        <stop offset="0.5" stop-color="${c}"/>
        <stop offset="1" stop-color="${shade(c, -0.35)}"/>
      </linearGradient>
    </defs>
    <path d="${shape.glass}" fill="rgba(255,255,255,0.07)"/>
    <g clip-path="url(#${id}-clip)">
      <rect x="0" y="112" width="200" height="250" fill="url(#${id}-liq)"/>
      <ellipse cx="100" cy="112" rx="40" ry="5" fill="${shade(c, 0.55)}" opacity="0.8"/>
      <circle class="bottle-bub b1" cx="92" cy="150" r="4.5" fill="rgba(255,255,255,0.7)"/>
      <circle class="bottle-bub b2" cx="108" cy="150" r="3.2" fill="rgba(255,255,255,0.7)"/>
    </g>
    <path d="${shape.glass}" fill="none" stroke="rgba(255,255,255,0.6)" stroke-width="5"/>
    <path d="${shape.shine}" fill="none" stroke="rgba(255,255,255,0.55)" stroke-width="8" stroke-linecap="round"/>
    <rect x="70" y="48" width="60" height="14" rx="7" fill="rgba(255,255,255,0.4)" stroke="rgba(255,255,255,0.7)" stroke-width="2"/>
    <g class="bottle-cork">
      <path d="M79 52 L76 20 Q100 10 124 20 L121 52 Z" fill="#b57c46" stroke="#6e4422" stroke-width="3"/>
      <circle cx="92" cy="30" r="3" fill="#7a4d26"/><circle cx="108" cy="40" r="2.5" fill="#7a4d26"/>
    </g>
    <rect x="${lx}" y="${ly}" width="${lw}" height="${lh}" rx="14" fill="#f6e8c3" stroke="#b98d4a" stroke-width="4"/>
    <rect x="${lx + 6}" y="${ly + 6}" width="${lw - 12}" height="${lh - 12}" rx="10" fill="none" stroke="${c}" stroke-width="3" opacity="0.7"/>
    <text class="bottle-letter" x="100" y="${ly + 94}" text-anchor="middle">${esc(p.key.toUpperCase())}</text>
    <text class="bottle-name" x="100" y="${ly + lh - 14}" text-anchor="middle">${esc(p.label)}</text>
  </svg>`;
}

function bottle(p, i) {
  const id = `lab${uid}-${i}`;
  return `
  <div class="bottle" data-potion="${esc(p.id)}" style="--c:${p.color}; --i:${i}">
    <div class="bottle-glow"></div>
    <div class="bottle-move">${bottleSvg(p, i, id)}</div>
  </div>`;
}

function flask() {
  const id = `lab${uid}-flask`;
  // Wave: period 100, translated by -100 in a loop.
  let wave = "M-100 0";
  wave += " q25 -9 50 0";
  for (let i = 0; i < 13; i++) wave += " t50 0";
  wave += " V420 H-100 Z";
  const glass = "M160 26 V199.9 A165 165 0 1 0 240 199.9 V26 Z";
  const inner = "M168 30 V206.3 A157 157 0 1 0 232 206.3 V30 Z";
  const bubbles = [150, 178, 205, 232, 258, 190, 222]
    .map((x, i) => `<circle class="fb" cx="${x}" cy="0" r="${4 + (i % 3) * 2.5}" style="--k:${i}"/>`)
    .join("");
  const frost = Array.from({ length: 22 }, (_, i) => {
    const a = (i / 22) * Math.PI * 2;
    const r = 150 + (i % 3) * 3;
    return `<circle cx="${(200 + Math.cos(a) * r).toFixed(1)}" cy="${(360 + Math.sin(a) * r).toFixed(1)}" r="${10 + (i % 4) * 5}"/>`;
  }).join("");
  return `
  <div class="flask-slot">
    <div class="flask-dance">
      <div class="flask-glow"></div>
      <div class="flask">
        <div class="flask-wisps"><i></i><i></i><i></i></div>
        <svg class="flask-svg" viewBox="0 0 400 600" aria-hidden="true">
          <defs>
            <clipPath id="${id}-in"><path d="${inner}"/></clipPath>
            <radialGradient id="${id}-glass" cx="0.38" cy="0.55" r="0.7">
              <stop offset="0" stop-color="rgba(255,255,255,0.10)"/>
              <stop offset="0.65" stop-color="rgba(255,255,255,0.03)"/>
              <stop offset="1" stop-color="rgba(10,0,30,0.35)"/>
            </radialGradient>
            <linearGradient id="${id}-shade" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stop-color="rgba(255,255,255,0.25)"/>
              <stop offset="0.08" stop-color="rgba(255,255,255,0)"/>
              <stop offset="1" stop-color="rgba(0,0,0,0.38)"/>
            </linearGradient>
            <linearGradient id="${id}-brass" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stop-color="#f0c66b"/><stop offset="1" stop-color="#8a5a1e"/>
            </linearGradient>
          </defs>
          <g class="flask-stand">
            <path class="flame" d="M200 534 C218 552 220 570 200 580 C180 570 182 552 200 534 Z" fill="#ff9a2e"/>
            <path class="flame inner" d="M200 552 C209 562 210 572 200 578 C190 572 191 562 200 552 Z" fill="#7fc8ff"/>
            <rect x="172" y="578" width="56" height="20" rx="5" fill="#4a4152" stroke="#2b2431" stroke-width="3"/>
            <path d="M92 522 L64 598 M308 522 L336 598" stroke="url(#${id}-brass)" stroke-width="12" stroke-linecap="round"/>
            <ellipse cx="200" cy="520" rx="122" ry="17" fill="none" stroke="url(#${id}-brass)" stroke-width="13"/>
          </g>
          <path d="${glass}" fill="rgba(255,255,255,0.06)"/>
          <g clip-path="url(#${id}-in)">
            <g class="flask-liquid" style="transform: translateY(${FLASK.hiddenY}px)">
              <path class="liq-back" d="${wave}"/>
              <path class="liq-front" d="${wave}"/>
              <rect x="0" y="4" width="400" height="420" fill="url(#${id}-shade)"/>
              <g class="flask-bubbles" fill="rgba(255,255,255,0.55)">${bubbles}</g>
            </g>
            <g class="frost" fill="rgba(235,248,255,0.85)">${frost}</g>
          </g>
          <path d="${glass}" fill="url(#${id}-glass)" stroke="rgba(255,255,255,0.65)" stroke-width="6"/>
          <path d="M66 340 A136 136 0 0 1 124 236" fill="none" stroke="rgba(255,255,255,0.5)" stroke-width="14" stroke-linecap="round"/>
          <circle cx="132" cy="270" r="9" fill="rgba(255,255,255,0.6)"/>
          <path d="M178 46 V188" stroke="rgba(255,255,255,0.35)" stroke-width="7" stroke-linecap="round"/>
          <g stroke="rgba(255,255,255,0.45)" stroke-width="4" stroke-linecap="round">
            <path d="M318 300 h22"/><path d="M326 340 h18"/><path d="M318 380 h22"/><path d="M326 420 h16"/>
          </g>
          <rect x="146" y="12" width="108" height="22" rx="11" fill="rgba(255,255,255,0.3)" stroke="rgba(255,255,255,0.75)" stroke-width="4"/>
        </svg>
      </div>
    </div>
  </div>`;
}

function windowSvg() {
  const id = `lab${uid}-win`;
  const stars = [[60, 60], [90, 120], [150, 140], [50, 110], [120, 40], [160, 95]]
    .map(([x, y], i) => `<path class="twinkle" style="--k:${i}" d="M${x} ${y - 6} Q${x} ${y} ${x + 6} ${y} Q${x} ${y} ${x} ${y + 6} Q${x} ${y} ${x - 6} ${y} Q${x} ${y} ${x} ${y - 6} Z" fill="#fff6c8"/>`)
    .join("");
  const rivets = Array.from({ length: 10 }, (_, i) => {
    const a = (i / 10) * Math.PI * 2;
    return `<circle cx="${(100 + Math.cos(a) * 89).toFixed(1)}" cy="${(100 + Math.sin(a) * 89).toFixed(1)}" r="3.2" fill="#6b4a1c"/>`;
  }).join("");
  return `
  <svg viewBox="0 0 200 200" aria-hidden="true">
    <defs>
      <radialGradient id="${id}-sky" cx="0.6" cy="0.35" r="0.8">
        <stop offset="0" stop-color="#3a4f9a"/><stop offset="1" stop-color="#0d1336"/>
      </radialGradient>
      <radialGradient id="${id}-moon" cx="0.5" cy="0.5" r="0.5">
        <stop offset="0" stop-color="rgba(255,240,180,0.55)"/><stop offset="1" stop-color="rgba(255,240,180,0)"/>
      </radialGradient>
      <linearGradient id="${id}-ring" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="#f0c66b"/><stop offset="1" stop-color="#7a5420"/>
      </linearGradient>
      <clipPath id="${id}-clip"><circle cx="100" cy="100" r="80"/></clipPath>
    </defs>
    <circle cx="100" cy="100" r="97" fill="url(#${id}-ring)"/>
    <circle cx="100" cy="100" r="80" fill="url(#${id}-sky)"/>
    <g clip-path="url(#${id}-clip)">
      <circle cx="128" cy="76" r="52" fill="url(#${id}-moon)"/>
      <circle cx="128" cy="76" r="25" fill="#fff3c4"/>
      <circle cx="120" cy="70" r="5" fill="#eadca6"/><circle cx="136" cy="86" r="4" fill="#eadca6"/><circle cx="134" cy="66" r="2.5" fill="#eadca6"/>
      ${stars}
      <g class="win-cloud" fill="rgba(200,205,240,0.5)">
        <circle cx="60" cy="150" r="16"/><circle cx="80" cy="142" r="20"/><circle cx="102" cy="152" r="14"/><rect x="50" y="150" width="60" height="16" rx="8"/>
      </g>
      <path d="M40 70 A70 70 0 0 1 80 32" fill="none" stroke="rgba(255,255,255,0.25)" stroke-width="7" stroke-linecap="round"/>
    </g>
    <circle cx="100" cy="100" r="80" fill="none" stroke="#5b3d14" stroke-width="4"/>
    ${rivets}
  </svg>`;
}

const LAMP = `
  <svg viewBox="0 0 100 120" aria-hidden="true">
    <path d="M50 0 V40" stroke="#2c2233" stroke-width="3"/>
    <path d="M42 40 H58 V50 H42 Z" fill="#8a5a1e"/>
    <path d="M20 86 Q22 52 50 48 Q78 52 80 86 Z" fill="#c98a2e" stroke="#6b4314" stroke-width="3"/>
    <ellipse cx="50" cy="88" rx="16" ry="9" fill="#fff2b8"/>
  </svg>`;

const SPIDER = `
  <svg viewBox="0 0 60 360" aria-hidden="true">
    <path d="M30 0 V310" stroke="rgba(255,255,255,0.35)" stroke-width="1.5"/>
    <g transform="translate(0 160)">
      <g stroke="#1b1320" stroke-width="3" fill="none" stroke-linecap="round">
        <path d="M22 160 Q8 150 4 162"/><path d="M22 166 Q6 166 2 176"/><path d="M23 172 Q10 178 8 188"/><path d="M25 176 Q18 186 18 194"/>
        <path d="M38 160 Q52 150 56 162"/><path d="M38 166 Q54 166 58 176"/><path d="M37 172 Q50 178 52 188"/><path d="M35 176 Q42 186 42 194"/>
      </g>
      <circle cx="30" cy="168" r="14" fill="#2a1d33"/>
      <circle cx="24" cy="164" r="5" fill="#fff"/><circle cx="36" cy="164" r="5" fill="#fff"/>
      <circle cx="25" cy="165" r="2.4" fill="#111"/><circle cx="37" cy="165" r="2.4" fill="#111"/>
      <path d="M25 174 Q30 178 35 174" stroke="#fff" stroke-width="1.8" fill="none" stroke-linecap="round"/>
    </g>
  </svg>`;

// `t`: the screen texts of the language pack (see lab.js).
export function buildScene(potions, t = {}) {
  uid++;
  const half = Math.ceil(potions.length / 2);
  const left = potions.slice(0, half).map((p, i) => bottle(p, i)).join("");
  const right = potions.slice(half).map((p, i) => bottle(p, i + half)).join("");
  return `
  <div class="lab-world">
    <div class="lab-wall"></div>
    <div class="lab-pipes"><i></i><i></i><i></i></div>
    <div class="lab-window">${windowSvg()}</div>
    <div class="lab-spider">${SPIDER}</div>
    <div class="lab-lamp l1"><div class="lamp-glow"></div>${LAMP}</div>
    <div class="lab-lamp l2"><div class="lamp-glow"></div>${LAMP}</div>
    <div class="lab-bench"></div>
    <div class="lab-row">
      <div class="lab-group">${left}</div>
      ${flask()}
      <div class="lab-group">${right}</div>
    </div>
    <div class="lab-tint"></div>
    <canvas class="lab-fx"></canvas>
  </div>
  <div class="lab-hud">
    <div class="hud-left">
      <div class="hud-mode" hidden></div>
      <div class="hud-record" hidden>${esc(t.record)} <b></b></div>
    </div>
    <div class="hud-objective" hidden></div>
    <div class="hud-turn" hidden><span class="hud-turn-word">${esc(t.assistant)} </span><b></b></div>
    <div class="hud-grimoire" hidden>
      <div class="grim-title">${esc(t.grimoire)} <b></b></div>
      <ul class="grim-list"></ul>
    </div>
    <div class="hud-prompt" hidden><span class="keycap"></span><svg class="mic" viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="2.5" width="6" height="11.5" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></div>
    <div class="hud-listen" hidden><span class="listen-ring"></span><span class="listen-ring"></span><svg class="mic" viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="2.5" width="6" height="11.5" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></div>
    <div class="hud-subtitle" hidden><p></p></div>
    <div class="hud-robot"></div>
  </div>
  <div class="lab-menu" hidden></div>`;
}
