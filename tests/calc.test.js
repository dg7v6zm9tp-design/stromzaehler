import test from 'node:test'; import assert from 'node:assert/strict';
import * as C from '../js/calc.js'; import { makeZip, readZip } from '../js/zip.js';
const D = (y, m, d) => new Date(y, m - 1, d).getTime(), near = (a, b, e = 0.01) => assert.ok(Math.abs(a - b) < e, `${a} ≠ ${b}`);
const R = (id, t, z1b, z1l, z2b, z2l, pv = null, x = {}) => ({ id, t, z1b, z1l, z2b, z2l, pv, ...x });
const A = R('a', D(2026, 1, 1), 1000, 100, 600, 300, 1000), B = R('b', D(2026, 1, 31), 1500, 150, 800, 450, 1500);

test('Formel vom Messkonzept C3', () => {
  const r = C.derive(C.windowSum(C.intervals([B, A]), A.t, B.t));
  assert.equal(r.wpGrid, 300);  // (1500-1000) - (800-600)
  assert.equal(r.wpPv, 100);    // (450-300) - (150-100)
  assert.equal(r.wp, 400); assert.equal(r.houseGrid, 200); assert.equal(r.gridOut, 50); near(r.days, 30);
});
test('Energiebilanz mit PV geht auf', () => {
  const r = C.derive(C.windowSum(C.intervals([A, B]), A.t, B.t));
  assert.equal(r.house, 550); assert.equal(r.self, 450);
  assert.equal(r.gridIn + r.pv, r.gridOut + r.wp + r.house);
  near(r.selfRate, 0.9); near(r.autarky, 450 / 950);
});
test('Simulation Minute für Minute: Zähler liefern Netz- und PV-Anteil der Wärmepumpe', () => {
  let z = { z1b: 0, z1l: 0, z2b: 0, z2l: 0 }, truth = { g: 0, p: 0 };
  for (let i = 0; i < 5000; i++) {
    const pv = Math.max(0, Math.sin(i / 90) * 6), house = 0.3 + (i * 7919 % 13) / 6, wp = i % 60 < 25 ? 2.5 : 0;
    const n2 = house - pv, n1 = n2 + wp;
    z.z2b += Math.max(0, n2); z.z2l += Math.max(0, -n2); z.z1b += Math.max(0, n1); z.z1l += Math.max(0, -n1);
    const fromPv = Math.min(wp, Math.max(0, pv - house)); truth.p += fromPv; truth.g += wp - fromPv;
  }
  const r = C.derive({ days: 1, pv: null, ...z }); near(r.wpGrid, truth.g, 1e-6); near(r.wpPv, truth.p, 1e-6);
});
test('Zeitraum über mehrere Ablesungen = Summe der Teile, auch bei Zählerwechsel', () => {
  const M = R('m', D(2026, 1, 11), 1100, 110, 640, 330, 1100), iv = C.intervals([A, M, B]);
  assert.equal(C.windowSum(iv, A.t, B.t).z1b, 500);
  const N = R('n', D(2026, 2, 1), 5, 0, 5, 0, 1500, { reset: true }), E = R('e', D(2026, 2, 11), 105, 0, 45, 0, 1500);
  const s = C.windowSum(C.intervals([A, B, N, E]), A.t, E.t); assert.equal(s.z1b, 600); near(s.days, 40);
});
test('Rundung der ganzen kWh wird nicht negativ angezeigt', () => assert.equal(C.derive({ days: 1, z1b: 10, z2b: 11, z1l: 5, z2l: 5, pv: null }).wpGrid, 0));
test('Kosten mit Preiswechsel mitten im Zeitraum', () => {
  const t = [{ from: '2025-12-01', house: 30, wp: 20, baseHouse: 10, baseWp: 5, feed: 8, advance: 100 }, { from: '2026-01-16', house: 40, wp: 30, baseHouse: 10, baseWp: 5, feed: 8, advance: 100 }];
  const c = C.costs(C.intervals([A, B]), t, A.t, B.t);
  near(c.house, 200 * .35); near(c.wp, 300 * .25); near(c.feed, 4); near(c.base, 30 * 12 / 365.25 * 15); near(c.balance, c.advance - c.total); near(c.missingDays, 0);
});
test('Fehlende Preise werden gemeldet, leerer WP-Preis = Haushaltspreis', () => {
  const c = C.costs(C.intervals([A, B]), [{ from: '2026-01-21', house: 30 }], A.t, B.t); near(c.missingDays, 20); near(c.wp, 100 * .3); assert.equal(c.hasAdvance, false);
});
test('Monate teilen anteilig auf und ergeben zusammen das Ganze', () => {
  const X = R('x', D(2026, 3, 2), 2000, 200, 1000, 600), m = C.months(C.intervals([A, X]));
  assert.equal(m.length, 3); near(m.reduce((s, x) => s + x.gridIn, 0), 1000); near(m[0].gridIn, 1000 * 31 / 60, 1); assert.equal(m[2].full, false);
});
test('Heizanteil eines Jahres = 1', () => near(C.heatShare(D(2026, 1, 1), D(2027, 1, 1)), 1, .001));
test('Prognose: Januar wird nicht mal 12 genommen', () => {
  const f = C.forecast(C.intervals([A, B]), [{ from: '2026-01-01', house: 30, wp: 20, advance: 50 }]);
  near(f.houseGrid, 200 * 365 / 30); near(f.wpGrid, 300 / (.17 * 30 / 31), 1); near(f.balance, 600 - f.cost); assert.equal(f.fullYear, false);
  assert.equal(C.forecast(C.intervals([A, { ...B, t: A.t + 5 * C.DAY }]), []).ready, false);
});
test('Plausibilität', () => {
  assert.deepEqual(C.check(B, [A]), []);
  assert.equal(C.check({ ...B, z2b: 28 }, [A])[0].slot, 'z2b');
  assert.match(C.check({ ...B, z1b: 71500 }, [A])[0].text, /ungewöhnlich viel/);
  assert.match(C.check({ ...B, z2b: 1300 }, [A])[0].text, /vertauscht/);
  assert.equal(C.check({ ...A, z1b: 2000 }, [A, B]).length, 1);
});
test('Zahlen lesen', () => { for (const [i, o] of [['1.028', 1028], ['1.028,5', 1028.5], ['001028', 1028], ['31,25', 31.25], ['31.25', 31.25], ['', null], ['abc', NaN], ['-5', NaN]]) assert.deepEqual(C.parseNum(i), o); });
test('ZIP hin und zurück', async () => {
  const z = await readZip(await makeZip([{ name: 'ä.txt', data: 'Zähler' }, { name: 'f/1.jpg', data: new Uint8Array([1, 2, 255]) }]).arrayBuffer());
  assert.equal(new TextDecoder().decode(z.get('ä.txt')), 'Zähler'); assert.deepEqual([...z.get('f/1.jpg')], [1, 2, 255]);
});
