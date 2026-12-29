// Zeichnet ein Display in ein Graustufenbild und prüft, ob die Zahl gelesen wird.
import test from 'node:test'; import assert from 'node:assert/strict'; import { readMeter } from '../js/ocr.js';
const SEG = ['abcdef', 'bc', 'abdeg', 'abcdg', 'bcfg', 'acdfg', 'acdefg', 'abc', 'abcdefg', 'abcdfg'];
function photo(text, { angle = 0, lcd = 95, ink = 0.45 } = {}) {
  const w = 1000, h = 700, d = new Float32Array(w * h).fill(200), W = 420, H = 140, co = Math.cos(angle), si = Math.sin(angle);
  const dark = (u, v) => { // u, v im Display 0–1
    const y = (v - 0.08) / 0.366; if (y < 0 || y > 1) return false;
    for (let i = 0; i < 6; i++) {
      const x = (u - 0.247 - i * 0.0806 - (0.5 - y) * 0.09 * 0.366 / 3) / 0.054, on = SEG[text[i]], up = y < 0.5;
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
test('ohne Display kein Wert', () => { const r = readMeter({ w: 400, h: 300, d: new Float32Array(120000).fill(180) }); assert.ok(r === null || !r.usable); });
