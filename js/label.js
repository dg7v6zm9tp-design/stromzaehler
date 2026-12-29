// Ordnet Fotos zu. Erkennt, welcher Zähler (Aufkleber Z1/Z2 über dem Display) und welches Register
// (kleine Anzeige 1.8.0/2.8.0 links im Display) auf dem Foto zu sehen ist.
import { warp, boxBlur, normalise, inkMap, cell, segments, TEMPLATES, SEG, LAYOUT, WARP_W, WARP_H } from './ocr.js';

/* ---------- Aufkleber ---------- */
const TW = 36, TH = 20, CAP = 14, PX = 6, PY = 5; // Muster: Großbuchstaben 14 px hoch, Rand links 6 und oben 5 px
const TPL = {
  Z1: '0000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000dfffffffff200000630000000000000000008999999aff200002f60000000000000000000000000bf700003cf60000000000000000000000008fb0004ffff6000000000000000000000004fd10002668f600000000000000000000002ef300000004f60000000000000000000001cf6000000004f60000000000000000000009f90000000004f6000000000000000000006fc00000000004f600000000000000000003fe200000000004f60000000000000000001df4000000000004f6000000000000000000bf70000000000004f6000000000000000006ff99999999200004f6000000000000000006ffffffffff300004f600000000000000000000000000000000000000000000000',
  Z2: '0000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000dfffffffff200047751000000000000000008999999aff201cffffd300000000000000000000000bf700af9327fe10000000000000000000008fb001fc00007f6000000000000000000004fd1004f700003f800000000000000000002ef300012100006f60000000000000000001cf600000000002de10000000000000000009f900000000017ee40000000000000000006fc0000000005dfa20000000000000000003fe2000000009fb300000000000000000001df4000000009f6000000000000000000000bf7000000002f90000000000000000000006ff9999999926fb9999994000000000000006ffffffffff38ffffffff600000000000000000000000000000000000000000000',
};
const PARTS = (() => { // linke Hälfte „Z“, rechte Hälfte Ziffer samt leerem Rand dahinter
  const full = Object.values(TPL).map(s => boxBlur({ w: TW, h: TH, d: Float32Array.from(s, c => parseInt(c, 16)) }, 1).d);
  const cut = (d, from, n) => { const o = new Float32Array(n * TH); for (let y = 0; y < TH; y++) for (let x = 0; x < n; x++) o[y * n + x] = d[y * TW + from + x]; return normalise(o); };
  return { z: { from: 3, n: 15, t: [cut(full[0], 3, 15)] }, d: { from: 18, n: 13, t: full.map(d => cut(d, 18, 13)) } };
})();

// Suchfeld in Displaybreiten: über dem Display, vom linken Drittel bis weit nach rechts
const AREA = { x0: 0.2, x1: 2.3, y0: -2.0, y1: -0.1 }, SCALE = 420; // 420 Bildpunkte je Displaybreite
const HOME = [1.2, -1.05]; // dort klebt das Schild auf den echten Fotos

function area(img, quad) {
  const [a, b, c, d] = quad, ux = (b[0] - a[0] + c[0] - d[0]) / 2, uy = (b[1] - a[1] + c[1] - d[1]) / 2; // Displaybreite als Vektor
  const W = Math.round((AREA.x1 - AREA.x0) * SCALE), H = Math.round((AREA.y1 - AREA.y0) * SCALE), o = new Float32Array(W * H), ok = new Uint8Array(W * H);
  const n = Math.max(1, Math.min(3, Math.round(Math.hypot(ux, uy) / SCALE)));
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let s = 0, m = 0;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const u = AREA.x0 + (x + (i + .5) / n) / SCALE, v = AREA.y0 + (y + (j + .5) / n) / SCALE;
      const px = a[0] + u * ux - v * uy - .5, py = a[1] + u * uy + v * ux - .5, q = px | 0, r = py | 0;
      if (px < 0 || py < 0 || q >= img.w - 1 || r >= img.h - 1) continue;
      const fx = px - q, fy = py - r, k = r * img.w + q;
      s += (img.d[k] * (1 - fx) + img.d[k + 1] * fx) * (1 - fy) + (img.d[k + img.w] * (1 - fx) + img.d[k + img.w + 1] * fx) * fy; m++;
    }
    if (m) { o[y * W + x] = s / m; ok[y * W + x] = 1; }
  }
  return { w: W, h: H, d: o, ok };
}

export function readLabel(img, quad) {
  const A = area(img, quad), { w, h } = A, mask = { w, h, d: Float32Array.from(A.ok) }; // außerhalb des Fotos nicht mitteln
  const mean = r => { const a = boxBlur(A, r).d, b = boxBlur(mask, r).d; for (let i = 0; i < a.length; i++) a[i] = b[i] > 0.05 ? a[i] / b[i] : 0; return a; };
  const s = mean(1), bg = mean(14), ink = new Float32Array(w * h), hits = [], done = new Set();
  for (let i = 0; i < ink.length; i++) ink[i] = A.ok[i] ? Math.max(0, 1 - s[i] / (bg[i] + 1)) : 0;
  let best = { score: 0, margin: 0 };
  for (const cut of [0.09, 0.17, 0.28]) { // blasse und kräftige Schrift
    const seen = new Uint8Array(w * h), stack = [];
    for (let i = 0; i < ink.length; i++) {
      if (seen[i] || ink[i] < cut) continue;
      let x0 = w, x1 = 0, y0 = h, y1 = 0; seen[i] = 1; stack.push(i);
      while (stack.length) {
        const p = stack.pop(), x = p % w, y = (p - x) / w;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const u = x + dx, v = y + dy, q = v * w + u; if (u >= 0 && v >= 0 && u < w && v < h && !seen[q] && ink[q] >= cut) { seen[q] = 1; stack.push(q); } }
      }
      const ch = y1 - y0 + 1, cw = x1 - x0 + 1, key = [x0, y0, ch].map(v => v >> 1).join(); // Z allein oder mit der Ziffer verschmolzen
      if (ch < 9 || ch > 36 || cw < ch * 0.5 || cw > ch * 2.1 || done.has(key)) continue;
      done.add(key);
      const m = compare(ink, w, h, x0, y0, ch); if (m.score > best.score) best = m;
      if (m.z > MIN.z && m.digit > MIN.digit && m.margin > MIN.margin) hits.push({ ...m, rank: m.score - 0.15 * Math.hypot(AREA.x0 + x0 / SCALE - HOME[0], AREA.y0 + y0 / SCALE - HOME[1]) });
    }
  }
  hits.sort((a, b) => b.rank - a.rank);
  const top = hits[0], rival = top && hits.find(m => m.name !== top.name);
  return top && !(rival && top.rank - rival.rank < 0.06) ? { ...top, meter: top.name } : { ...best, meter: null };
}
const MIN = { z: 0.74, digit: 0.74, margin: 0.13 }; // an echten und erzeugten Testbildern abgestimmt

// „Z“ und Ziffer getrennt vergleichen: Beide müssen passen, sonst ist es ein anderes Wort.
function compare(ink, w, h, x0, y0, ch) {
  const part = (P, ox, oy, sx, sy) => {
    const c = new Float32Array(P.n * TH);
    for (let j = 0; j < TH; j++) for (let i = 0; i < P.n; i++) {
      const x = ox + (P.from + i + .5 - PX) * sx - .5, y = oy + (j + .5 - PY) * sy - .5, a = Math.floor(x), b = Math.floor(y);
      if (a < 0 || b < 0 || a >= w - 1 || b >= h - 1) continue;
      const fx = x - a, fy = y - b, k = b * w + a;
      c[j * P.n + i] = (ink[k] * (1 - fx) + ink[k + 1] * fx) * (1 - fy) + (ink[k + w] * (1 - fx) + ink[k + w + 1] * fx) * fy;
    }
    const n = normalise(c); return P.t.map(t => { let v = 0; for (let i = 0; i < n.length; i++) v += n[i] * t[i]; return v; });
  };
  const u = ch / CAP; let top = { z: 0 };
  for (const f of [0.84, 0.92, 1]) for (const wide of [0.88, 1, 1.12]) for (const dx of [-1, 0, 1]) for (const dy of [0, 1]) {
    const o = [x0 + dx * u * .7 + .5, y0 + dy * u * .7 + .5, u * f * wide, u * f], [z] = part(PARTS.z, ...o); if (z > top.z) top = { z, o };
  }
  if (top.z < 0.5) return { name: 'Z1', z: top.z, digit: 0, margin: 0, score: top.z / 2 };
  let one = 0, two = 0; const [ox, oy, sx, sy] = top.o;
  for (const dx of [-2, -1, 0, 1, 2, 3]) for (const dy of [-1, 0, 1]) for (const g of [0.94, 1.04]) { const [a, b] = part(PARTS.d, ox + dx * u * .7, oy + dy * u * .7, sx * g, sy); if (a > one) one = a; if (b > two) two = b; }
  const digit = Math.max(one, two);
  return { name: one > two ? 'Z1' : 'Z2', z: top.z, digit, margin: Math.abs(one - two), score: (top.z + digit) / 2 };
}

/* ---------- Registeranzeige ---------- */
// Lage der kleinen Ziffern, gemessen an der großen Zeile: x in Ziffernabständen, y in Ziffernhöhen.
const REG = { x: -2.61, pitch: 0.602, w: 0.347, y: 0.372, h: 0.526 };

// Die 8 und die 0 sind bei beiden Registern gleich und dienen als Anker für die genaue Lage.
// Unterschieden wird nur die erste Ziffer: 1 oder 2.
export function readRegister(img, quad, fit) {
  const ink = inkMap(warp(img, quad)), W = WARP_W, H = WARP_H, L = LAYOUT, [mx, my, sx, sy, slant] = fit;
  const P = L.pitch * sx * W, D = L.digitH * sy * H, X = (L.x0 + mx) * W, Y = (L.y0 + my) * H;
  const ncc = (c, n) => { let s = 0; const t = TEMPLATES[n]; for (let i = 0; i < c.length; i++) s += c[i] * t[i]; return s; };
  const at = ([dx, dy, z, sl]) => {
    const box = i => [X + dx + (REG.x + REG.pitch * i * z) * P, Y + dy + REG.y * D, REG.w * P * z, REG.h * D * z, sl];
    const a = cell(ink, ...box(0)), eight = ncc(cell(ink, ...box(1)), 8), zero = ncc(cell(ink, ...box(2)), 0), one = ncc(a, 1), two = ncc(a, 2);
    return { eight, zero, one, two, box, anchor: eight + 0.5 * zero, p: [dx, dy, z, sl] };
  };
  const solve = key => { // beste Lage für die Annahme „1“ oder „2“
    const val = r => r.anchor + r[key], grid = [];
    for (const z of [0.94, 1.04]) for (let dx = -8; dx <= 8; dx += 2) for (let dy = -10; dy <= 10; dy += 2) grid.push(at([dx, dy, z, slant]));
    grid.sort((a, b) => val(b) - val(a));
    let top = null;
    for (let best of grid.slice(0, 4)) {
      let step = [1.2, 1.2, 0.04, 0.04];
      for (let k = 0; k < 4; k++, step = step.map(v => v / 1.7)) for (let i = 0; i < 4; i++) for (const s of [-1, 1]) {
        const p = best.p.slice(); p[i] += s * step[i]; if (p[2] < 0.82 || p[2] > 1.18 || p[3] < 0 || p[3] > 0.25) continue;
        const r = at(p); if (val(r) > val(best)) best = r;
      }
      if (!top || val(best) > val(top)) top = best;
    }
    // Zweite Meinung: Wie dunkel sind die einzelnen Segmente, gemessen an der 8 daneben?
    const c = segments(ink, ...top.box(0)), e = Object.values(segments(ink, ...top.box(1))).sort((a, b) => b - a), level = Math.max(0.03, (e[1] + e[2] + e[3]) / 3), on = SEG[key === 'one' ? 1 : 2];
    let err = 0; for (const k in c) err += (Math.max(-0.2, Math.min(1.1, c[k] / level)) - (on.includes(k) ? 0.85 : 0.05)) ** 2;
    return { ...top, err, level, total: val(top) - 0.15 * err };
  };
  const a = solve('one'), b = solve('two'), best = a.total > b.total ? a : b, margin = Math.abs(a.total - b.total);
  const digit = a.total > b.total ? a.one : b.two;
  // Ist schon die 8 daneben kaum zu lesen, gilt auch die 1 oder 2 als nicht lesbar.
  return { reg: a.total > b.total ? '1.8.0' : '2.8.0', sure: best.eight > 0.45 && margin > 0.25 && digit > 0.35, margin, eight: best.eight, zero: best.zero, digit, level: best.level };
}

// Was steht auf dem Foto? meter und reg sind null, wenn es nicht sicher lesbar ist.
export function identify(img, quad, fit) {
  const l = readLabel(img, quad), r = readRegister(img, quad, fit);
  return { meter: l.meter, reg: r.sure ? r.reg : null, guess: r.reg };
}

/* ---------- Zuordnung ---------- */
const KEY = { 'Z1 1.8.0': 'z1b', 'Z1 2.8.0': 'z1l', 'Z2 1.8.0': 'z2b', 'Z2 2.8.0': 'z2l' };
const PLACES = Object.entries(KEY).map(([n, key]) => ({ key, meter: n.slice(0, 2), reg: n.slice(3) }));
export const placeOf = (meter, reg) => KEY[`${meter} ${reg}`];

// Verteilt Fotos auf die vier Plätze. photos: [{ seen: { meter, reg, guess }, value, sure }].
// Was auf dem Foto steht, zählt am meisten. Fehlt etwas, helfen die übrigen Fotos und die
// letzte Ablesung. Passt ein Foto nirgends (zweimal dasselbe Register), bleibt es übrig: null.
export function assign(photos, { occupied = [], prev = null, now = Date.now() } = {}) {
  const days = prev ? Math.max(1, (now - prev.t) / 864e5) : 0;
  const fit = (p, s, i) => {
    const seen = p.seen || {}; let v = 0;
    if (seen.meter) v += seen.meter === s.meter ? 4 : -9;
    if (seen.reg) v += seen.reg === s.reg ? 4 : -9; else if (seen.guess) v += seen.guess === s.reg ? 0.3 : 0;
    if (occupied.includes(s.key)) v -= 3;
    if (prev && p.value != null) { const up = p.value - prev[s.key]; v -= up < 0 || up / days > 250 ? 1.5 : 0.5 * Math.min(1, up / Math.max(50, 60 * days)); }
    if (p.sure) v += 0.05;
    return v - 0.01 * Math.abs(i - PLACES.indexOf(s)); // sonst zählt die Reihenfolge der Auswahl
  };
  let best = { v: -Infinity, to: [] };
  const walk = (i, to, v) => {
    if (i === photos.length) {
      const at = k => photos[to.indexOf(k)]?.value;
      if (!prev && at('z1b') < at('z2b')) v -= 0.4; // ab Einbau gezählt hat Z1 mehr Bezug als Z2 …
      if (!prev && at('z2l') < at('z1l')) v -= 0.4; // … und Z2 mehr Einspeisung als Z1
      if (v > best.v) best = { v, to }; return;
    }
    for (const s of PLACES) if (!to.includes(s.key)) walk(i + 1, [...to, s.key], v + fit(photos[i], s, i));
    walk(i + 1, [...to, null], v - 2.5);
  };
  walk(0, [], 0);
  return best.to;
}
