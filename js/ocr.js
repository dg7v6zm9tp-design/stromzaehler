// Liest den Zählerstand aus einem Foto. Läuft komplett auf dem Gerät, ohne Bibliothek.
//
// Idee: Das Display ist ein dunkleres Rechteck in einem hellen Gehäuse, und die
// Ziffern sitzen darin immer an derselben Stelle. Also: Rechteck suchen, gerade
// ziehen, Ziffernraster darüberlegen und jede Stelle mit 0–9 vergleichen.
//
// Alle Funktionen arbeiten auf { w, h, d } mit Graustufen 0–255 und kommen ohne
// DOM aus, damit sie sich in Node testen lassen.

// Lage der obersten Ziffernzeile, als Anteil der Displaygröße (EMH eBZD).
export const LAYOUT = { x0: 0.247, pitch: 0.0806, digitW: 0.054, y0: 0.08, digitH: 0.366, count: 6, slant: 0.09 };
export const WARP_W = 620, WARP_H = 206;

export const SEG = { // a oben, b rechts oben, c rechts unten, d unten, e links unten, f links oben, g Mitte
  0: 'abcdef', 1: 'bc', 2: 'abdeg', 3: 'abcdg', 4: 'bcfg',
  5: 'acdfg', 6: 'acdefg', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg',
};
const CW = 16, CH = 26; // Raster je Ziffer beim Vergleich

export function toGray(rgba, w, h) {
  const d = new Float32Array(w * h);
  for (let i = 0, j = 0; i < d.length; i++, j += 4) d[i] = 0.3 * rgba[j] + 0.59 * rgba[j + 1] + 0.11 * rgba[j + 2];
  return { w, h, d };
}

function shrink(img, maxSide) {
  const f = Math.max(1, Math.max(img.w, img.h) / maxSide);
  const w = Math.round(img.w / f), h = Math.round(img.h / f), d = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const xa = Math.floor(x * f), xb = Math.min(img.w, Math.max(xa + 1, Math.floor((x + 1) * f)));
    const ya = Math.floor(y * f), yb = Math.min(img.h, Math.max(ya + 1, Math.floor((y + 1) * f)));
    let s = 0, n = 0;
    for (let v = ya; v < yb; v++) for (let u = xa; u < xb; u++) { s += img.d[v * img.w + u]; n++; }
    d[y * w + x] = s / n;
  }
  return { w, h, d, f };
}

export function boxBlur(img, r) {
  const { w, h, d } = img, S = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) { row += d[y * w + x]; S[(y + 1) * (w + 1) + x + 1] = S[y * (w + 1) + x + 1] + row; }
  }
  const o = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const a = Math.max(0, x - r), b = Math.min(w, x + r + 1), c = Math.max(0, y - r), e = Math.min(h, y + r + 1);
    o[y * w + x] = (S[e * (w + 1) + b] - S[c * (w + 1) + b] - S[e * (w + 1) + a] + S[c * (w + 1) + a]) / ((b - a) * (e - c));
  }
  return { w, h, d: o };
}

// Dunkle, zusammenhängende Rechtecke mit dem Seitenverhältnis eines Displays.
export function findDisplays(img) {
  const s = shrink(img, 640), { w, h } = s, g = boxBlur(s, 1).d;
  const sorted = Float32Array.from(g).sort(), q = p => sorted[Math.floor(p * (sorted.length - 1))];
  const lo = q(0.01), hi = q(0.95), found = [];
  for (let step = 1; step <= 14; step++) {
    const t = lo + (hi - lo) * step / 16, seen = new Uint8Array(w * h), stack = [];
    for (let i = 0; i < g.length; i++) {
      if (seen[i] || g[i] >= t) continue;
      seen[i] = 1; stack.push(i);
      let n = 0, tl = [1e9], tr = [-1e9], br = [-1e9], bl = [1e9], edge = 0;
      while (stack.length) {
        const p = stack.pop(), x = p % w, y = (p - x) / w; n++;
        if (x + y < tl[0]) tl = [x + y, x, y];
        if (x + y > br[0]) br = [x + y, x, y];
        if (x - y > tr[0]) tr = [x - y, x, y];
        if (x - y < bl[0]) bl = [x - y, x, y];
        if (!x || !y || x === w - 1 || y === h - 1) edge++;
        if (x > 0 && !seen[p - 1] && g[p - 1] < t) { seen[p - 1] = 1; stack.push(p - 1); }
        if (x < w - 1 && !seen[p + 1] && g[p + 1] < t) { seen[p + 1] = 1; stack.push(p + 1); }
        if (y > 0 && !seen[p - w] && g[p - w] < t) { seen[p - w] = 1; stack.push(p - w); }
        if (y < h - 1 && !seen[p + w] && g[p + w] < t) { seen[p + w] = 1; stack.push(p + w); }
      }
      if (n < 0.004 * w * h) continue;
      const Q = [tl, tr, br, bl].map(c => [c[1] + 0.5, c[2] + 0.5]);
      const len = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
      const W = (len(Q[0], Q[1]) + len(Q[3], Q[2])) / 2, H = (len(Q[0], Q[3]) + len(Q[1], Q[2])) / 2;
      const area = Math.abs(Q.reduce((a, c, k) => a + c[0] * Q[(k + 1) % 4][1] - c[1] * Q[(k + 1) % 4][0], 0)) / 2;
      if (W / H < 2 || W / H > 4.2 || W < 0.12 * w || n / area < 0.6 || edge > 4) continue;
      found.push({ quad: Q.map(p => [p[0] * s.f, p[1] * s.f]), fill: n / area, area });
    }
  }
  // Fast gleiche Funde zusammenfassen, je Gruppe höchstens drei Varianten behalten.
  const out = [];
  for (const f of found.sort((a, b) => b.fill - a.fill)) {
    const near = out.filter(o => o.quad.every((p, i) => Math.hypot(p[0] - f.quad[i][0], p[1] - f.quad[i][1]) < 0.01 * img.w));
    if (!near.length) out.push(f);
    if (out.length >= 6) break;
  }
  return out.map(o => o.quad);
}

function homography(q, W, H) { // Zielrechteck -> Foto
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q;
  const dx1 = x1 - x2, dx2 = x3 - x2, sx = x0 - x1 + x2 - x3, dy1 = y1 - y2, dy2 = y3 - y2, sy = y0 - y1 + y2 - y3;
  const det = dx1 * dy2 - dx2 * dy1, g = (sx * dy2 - dx2 * sy) / det, h = (dx1 * sy - sx * dy1) / det;
  return (u, v) => {
    u /= W; v /= H;
    const k = g * u + h * v + 1;
    return [((x1 - x0 + g * x1) * u + (x3 - x0 + h * x3) * v + x0) / k, ((y1 - y0 + g * y1) * u + (y3 - y0 + h * y3) * v + y0) / k];
  };
}

export function warp(img, quad, W = WARP_W, H = WARP_H) {
  const map = homography(quad, W, H), d = new Float32Array(W * H), N = 2;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let s = 0;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const [px, py] = map(x + (i + 0.5) / N, y + (j + 0.5) / N);
      const u = Math.min(img.w - 1.001, Math.max(0, px - 0.5)), v = Math.min(img.h - 1.001, Math.max(0, py - 0.5));
      const a = u | 0, b = v | 0, fx = u - a, fy = v - b, o = b * img.w + a;
      s += (img.d[o] * (1 - fx) + img.d[o + 1] * fx) * (1 - fy) + (img.d[o + img.w] * (1 - fx) + img.d[o + img.w + 1] * fx) * fy;
    }
    d[y * W + x] = s / (N * N);
  }
  return { w: W, h: H, d };
}

// Spiegelungen und ungleiches Licht ausgleichen: jedes Pixel gegen seinen
// Hintergrund. Der Hintergrund ist das Mittel der helleren Pixel ringsum, damit
// dunkle Ziffern ihn nicht herunterziehen.
export function inkMap(img) {
  const { w, h } = img, s = boxBlur(img, 1), r = Math.round(h * 0.1), n = w * h;
  let bg = boxBlur(s, r).d;
  for (let k = 0; k < 2; k++) {
    const num = new Float32Array(n), den = new Float32Array(n);
    for (let i = 0; i < n; i++) if (s.d[i] >= bg[i]) { num[i] = s.d[i]; den[i] = 1; }
    const a = boxBlur({ w, h, d: num }, r).d, b = boxBlur({ w, h, d: den }, r).d;
    for (let i = 0; i < n; i++) if (b[i] > 0.02) bg[i] = k ? a[i] / b[i] : bg[i] * 0.4 + a[i] / b[i] * 0.6;
  }
  const d = new Float32Array(n);
  for (let i = 0; i < n; i++) d[i] = Math.max(-0.05, Math.min(0.75, 1 - (s.d[i] + 1) / (bg[i] + 1)));
  return { w, h, d };
}

// Musterziffern mit etwas leerem Rand, denn der Rand unterscheidet 1 von 7 und 3 von 8.
const PAD = 0.16;
export const TEMPLATES = Array.from({ length: 10 }, (_, n) => {
  const S = 6, W = CW * S, H = CH * S, on = SEG[n], hi = new Float32Array(W * H);
  const px = W * PAD / (1 + 2 * PAD), py = H * PAD * 0.4 / (1 + 0.8 * PAD), w = W - 2 * px, h = H - 2 * py, t = w * 0.26, m = h / 2, g = t * 0.2;
  const put = (x0, y0, x1, y1) => { for (let y = Math.round(py + y0); y < Math.round(py + y1); y++) for (let x = Math.round(px + x0); x < Math.round(px + x1); x++) hi[y * W + x] = 1; };
  if (on.includes('a')) put(g, 0, w - g, t);
  if (on.includes('d')) put(g, h - t, w - g, h);
  if (on.includes('g')) put(t * .7, m - t / 2, w - t * .7, m + t / 2);
  if (on.includes('f')) put(0, g, t, m - g / 2);
  if (on.includes('b')) put(w - t, g, w, m - g / 2);
  if (on.includes('e')) put(0, m + g / 2, t, h - g);
  if (on.includes('c')) put(w - t, m + g / 2, w, h - g);
  const lo = new Float32Array(CW * CH);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) lo[(y / S | 0) * CW + (x / S | 0)] += hi[y * W + x] / (S * S);
  return normalise(boxBlur({ w: CW, h: CH, d: lo }, 1).d);
});

export function normalise(a) {
  let m = 0, s = 0;
  for (const v of a) m += v; m /= a.length;
  for (const v of a) s += (v - m) ** 2; s = Math.sqrt(s) || 1;
  const o = new Float32Array(a.length);
  for (let i = 0; i < a.length; i++) o[i] = (a[i] - m) / s;
  return o;
}

export function cell(ink, x, y, w, h, slant) {
  const o = new Float32Array(CW * CH);
  for (let j = 0; j < CH; j++) for (let i = 0; i < CW; i++) {
    const v = (j + 0.5) / CH * (1 + 0.8 * PAD) - 0.4 * PAD, r = (i + 0.5) / CW * (1 + 2 * PAD) - PAD;
    const px = x + r * w + (0.5 - v) * slant * h, py = y + v * h;
    const u = Math.min(ink.w - 1.001, Math.max(0, px - 0.5)), q = Math.min(ink.h - 1.001, Math.max(0, py - 0.5));
    const a = u | 0, b = q | 0, fx = u - a, fy = q - b, k = b * ink.w + a;
    o[j * CW + i] = (ink.d[k] * (1 - fx) + ink.d[k + 1] * fx) * (1 - fy) + (ink.d[k + ink.w] * (1 - fx) + ink.d[k + ink.w + 1] * fx) * fy;
  }
  return normalise(o);
}

function match(c, all) {
  const r = TEMPLATES.map((t, n) => { let s = 0; for (let i = 0; i < t.length; i++) s += t[i] * c[i]; return { n, s }; });
  r.sort((a, b) => b.s - a.s);
  return all ? r : { n: r[0].n, s: r[0].s, margin: r[0].s - r[1].s, second: r[1].n };
}

export function readWarped(img) {
  const ink = inkMap(img), L = LAYOUT;
  const at = p => {
    const [dx, dy, sx, sy, sl, sw] = p, digits = [];
    for (let i = 0; i < L.count; i++) digits.push(match(cell(ink, (L.x0 + dx + i * L.pitch * sx) * img.w, (L.y0 + dy) * img.h, L.digitW * sw * img.w, L.digitH * sy * img.h, sl)));
    return { digits, score: digits.reduce((s, m) => s + m.s, 0) / L.count, p };
  };
  const starts = [];
  for (const sx of [0.95, 1, 1.05]) for (const sy of [0.92, 1])
    for (let dx = -0.04; dx <= 0.0401; dx += 0.01) for (let dy = -0.06; dy <= 0.0601; dy += 0.02) starts.push(at([dx, dy, sx, sy, L.slant, sx]));
  starts.sort((a, b) => b.score - a.score);
  let top = null;
  for (let best of starts.slice(0, 6)) {
    let step = [0.006, 0.012, 0.02, 0.03, 0.03, 0.05];
    for (let round = 0; round < 5; round++, step = step.map(v => v / 1.7)) for (let k = 0; k < 6; k++) for (const s of [-1, 1]) {
      const p = best.p.slice(); p[k] += s * step[k];
      if (p[4] < 0 || p[4] > 0.25 || p[5] < 0.8 || p[5] > 1.25) continue;
      const r = at(p); if (r.score > best.score) best = r;
    }
    if (!top || best.score > top.score) top = best;
  }
  const [dx, dy, sx, sy, sl, sw] = top.p;
  top.digits = top.digits.map((_, i) => {
    const box = [(L.x0 + dx + i * L.pitch * sx) * img.w, (L.y0 + dy) * img.h, L.digitW * sw * img.w, L.digitH * sy * img.h, sl];
    return decide(match(cell(ink, ...box), true), segments(ink, ...box));
  });
  return top;
}

// Zweite Meinung je Ziffer: Wie viel dunkler ist jedes Segment als seine beiden
// Nachbarflächen? Das hält Schatten und Displayrand von echten Segmenten fern.
const SEG_AREA = { // [x0, y0, x1, y1] im Ziffernfeld 0–1: Segment, dann die zwei Nachbarflächen
  a: [[.3, .02, .7, .08], [.3, -.09, .7, -.04], [.3, .15, .7, .24]],
  g: [[.3, .465, .7, .535], [.3, .32, .7, .41], [.3, .59, .7, .68]],
  d: [[.3, .92, .7, .98], [.3, .76, .7, .85], [.3, 1.04, .7, 1.09]],
  f: [[.04, .16, .2, .4], [-.18, .16, -.08, .4], [.38, .18, .62, .38]],
  b: [[.8, .16, .96, .4], [.38, .18, .62, .38], [1.08, .16, 1.18, .4]],
  e: [[.04, .6, .2, .84], [-.18, .6, -.08, .84], [.38, .62, .62, .82]],
  c: [[.8, .6, .96, .84], [.38, .62, .62, .82], [1.08, .6, 1.18, .84]],
};
export function segments(ink, x, y, w, h, slant) {
  const mean = ([x0, y0, x1, y1]) => {
    let s = 0, n = 0;
    for (let j = 0; j < 6; j++) for (let i = 0; i < 6; i++) {
      const u = x0 + (x1 - x0) * (i + .5) / 6, v = y0 + (y1 - y0) * (j + .5) / 6;
      const px = Math.round(x + u * w + (.5 - v) * slant * h - .5), py = Math.round(y + v * h - .5);
      if (px < 0 || py < 0 || px >= ink.w || py >= ink.h) continue;
      s += ink.d[py * ink.w + px]; n++;
    }
    return n ? s / n : null;
  };
  const c = {};
  for (const k in SEG_AREA) {
    const [on, l, r] = SEG_AREA[k].map(mean);
    c[k] = on - Math.max(l ?? r, r ?? l);
  }
  return c;
}
function decide(ncc, c) {
  const v = Object.values(c).sort((a, b) => b - a), level = Math.max(0.04, (v[0] + v[1]) / 2);
  const all = ncc.map(({ n, s }) => {
    let e = 0;
    for (const k in c) e += (Math.max(-.2, Math.min(1.1, c[k] / level)) - (SEG[n].includes(k) ? .85 : .05)) ** 2;
    return { n, s, total: s - SEG_WEIGHT * e };
  }).sort((a, b) => b.total - a.total);
  return { n: all[0].n, s: all[0].s, margin: all[0].total - all[1].total, second: all[1].n };
}
const SEG_WEIGHT = 0.3; // an erzeugten Testbildern abgestimmt

// Hauptfunktion. quad: vom Nutzer gesetzte Ecken (optional).
export function readMeter(img, quad) {
  const quads = quad ? [quad] : findDisplays(img);
  let best = null;
  for (const q of quads) {
    const warped = warp(img, q), r = readWarped(warped);
    if (!best || r.score > best.score) best = { ...r, quad: q, warped };
  }
  if (!best) return null;
  const minMargin = Math.min(...best.digits.map(m => m.margin)), minScore = Math.min(...best.digits.map(m => m.s));
  return {
    value: Number(best.digits.map(m => m.n).join('')),
    text: best.digits.map(m => m.n).join(''),
    digits: best.digits, score: best.score, minMargin, minScore,
    sure: best.score > 0.65 && minMargin > 0.12 && minScore > 0.4,
    usable: best.score > 0.5,
    quad: best.quad, warped: best.warped, fit: best.p,
  };
}
