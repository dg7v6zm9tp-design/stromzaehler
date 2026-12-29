// Zeichnet ein Display in ein Graustufenbild und prüft, ob die Zahl gelesen wird.
import test from 'node:test'; import assert from 'node:assert/strict'; import { readMeter } from '../js/ocr.js'; import { readRegister } from '../js/label.js';
const SEG = ['abcdef', 'bc', 'abdeg', 'abcdg', 'bcfg', 'acdfg', 'acdefg', 'abc', 'abcdefg', 'abcdfg'];
function photo(text, { angle = 0, lcd = 95, ink = 0.45, reg = '' } = {}) {
  const w = 1000, h = 700, d = new Float32Array(w * h).fill(200), W = 420, H = 140, co = Math.cos(angle), si = Math.sin(angle);
  const dark = (u, v) => line(text, u, v, 0.247, 0.0806, 0.054, 0.08, 0.366) || line(reg, u, v, 0.043, 0.0462, 0.0328, 0.221, 0.193); // u, v im Display 0–1
  const line = (t, u, v, x0, pitch, cw, y0, ch) => {
    const y = (v - y0) / ch; if (y < 0 || y > 1) return false;
    for (let i = 0; i < t.length; i++) {
      const x = (u - x0 - i * pitch - (0.5 - y) * 0.09 * ch / 3) / cw, on = SEG[t[i]], up = y < 0.5;
      if (x < 0 || x > 1) continue;
      if ((y < 0.11 && on.includes('a')) || (y > 0.89 && on.includes('d')) || (Math.abs(y - 0.5) < 0.055 && on.includes('g')) || (x < 0.25 && on.includes(up ? 'f' : 'e')) || (x > 0.75 && on.includes(up ? 'b' : 'c'))) return true;
    }
    return false;
  };
  let seed = 7;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const px = x - 500, py = y - 330, u = (px * co + py * si) / W + 0.5, v = (-px * si + py * co) / H + 0.5;
    if (u > 0 && u < 1 && v > 0 && v < 1) d[y * w + x] = lcd * (1 - 0.3 * u) * (dark(u, v) ? ink : 1);
    seed = (seed * 16807) % 2147483647; d[y * w + x] += (seed / 2147483647 - 0.5) * 8;
  }
  return { w, h, d };
}
for (const [text, o] of [['001028', {}], ['456789', { angle: 0.06 }], ['013370', { angle: -0.05, lcd: 45 }], ['177171', { ink: 0.6 }]])
  test(`liest ${text}`, () => assert.equal(readMeter(photo(text, o)).text, text));
for (const [reg, o] of [['180', {}], ['280', {}], ['180', { angle: 0.05, ink: 0.7 }], ['280', { angle: -0.05, ink: 0.7 }]])
  test(`erkennt Register ${reg} ${JSON.stringify(o)}`, () => { const img = photo('001028', { ...o, reg }), r = readMeter(img), q = readRegister(img, r.quad, r.fit); assert.equal(q.reg, reg[0] + '.8.0'); assert.ok(q.sure); });
test('ohne Registeranzeige keine sichere Angabe', () => { const img = photo('001028'), r = readMeter(img); assert.equal(readRegister(img, r.quad, r.fit).sure, false); });
test('ohne Display kein Wert', () => { const r = readMeter({ w: 400, h: 300, d: new Float32Array(120000).fill(180) }); assert.ok(r === null || !r.usable); });
