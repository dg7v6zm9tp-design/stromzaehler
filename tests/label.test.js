import test from 'node:test'; import assert from 'node:assert/strict';
import { assign, placeOf } from '../js/label.js'; import { sinceZero, zeroConflict } from '../js/calc.js';
const P = (meter, reg, value = 100, guess = reg) => ({ seen: { meter, reg, guess }, value, sure: true });

test('ordnet vier Fotos in beliebiger Reihenfolge zu', () => assert.deepEqual(assign([P('Z2', '2.8.0'), P('Z1', '1.8.0'), P('Z2', '1.8.0'), P('Z1', '2.8.0')]), ['z2l', 'z1b', 'z2b', 'z1l']));
test('unlesbares Register folgt aus dem Partnerfoto', () => assert.deepEqual(assign([P('Z2', null), P('Z2', '1.8.0')]), ['z2l', 'z2b']));
test('unlesbarer Aufkleber folgt aus den übrigen Fotos', () => assert.deepEqual(assign([P(null, '1.8.0'), P('Z1', '1.8.0'), P('Z2', '2.8.0'), P('Z1', '2.8.0')]), ['z2b', 'z1b', 'z2l', 'z1l']));
test('letzte Ablesung entscheidet, wenn das Register fehlt', () => {
  const prev = { t: 0, z1b: 1500, z1l: 400, z2b: 1000, z2l: 5000 }, now = 30 * 864e5;
  assert.deepEqual(assign([P('Z2', null, 5200), P('Z2', null, 1080)], { prev, now }), ['z2l', 'z2b']);
});
test('ohne jeden Hinweis zählt die Auswahlreihenfolge', () => assert.deepEqual(assign([{ seen: null, value: 1500 }, { seen: null, value: 400 }, { seen: null, value: 1000 }, { seen: null, value: 520 }]), ['z1b', 'z1l', 'z2b', 'z2l']));
test('doppeltes Foto bleibt übrig statt falsch zu landen', () => { const r = assign([P('Z2', '1.8.0'), P('Z2', '1.8.0'), P('Z1', '1.8.0')]); assert.equal(r[2], 'z1b'); assert.equal(r.filter(k => k === 'z2b').length, 1); assert.ok(r.includes(null)); });
test('freie Plätze gehen vor, ein klar erkanntes Foto ersetzt trotzdem', () => {
  assert.deepEqual(assign([{ seen: null }], { occupied: ['z1b'] }), ['z1l']);
  assert.deepEqual(assign([P('Z1', '1.8.0')], { occupied: ['z1b'] }), ['z1b']);
});
test('placeOf', () => assert.equal(placeOf('Z1', '2.8.0'), 'z1l'));

const R = { t: 1, z1b: 1500, z1l: 400, z2b: 1028, z2l: 520, pv: 900, heat: 2000 };
test('eine Ablesung reicht: Verbrauch seit dem Einbau', () => {
  const d = sinceZero(R); assert.equal(d.wpGrid, 472); assert.equal(d.wpPv, 120); assert.equal(d.wp, 592); assert.equal(d.houseGrid, 1028); assert.equal(d.gridOut, 400);
  assert.equal(d.pv, null); assert.equal(d.cop, null);
});
test('PV und Wärme zählen nur auf Wunsch ab Einbau', () => { const d = sinceZero(R, true); assert.equal(d.housePv, 380); assert.equal(d.self, 500); assert.ok(Math.abs(d.cop - 2000 / 592) < 1e-9); });
test('PV-Ertrag unter der Einspeisung wird nicht verwendet', () => assert.equal(sinceZero({ ...R, pv: 100 }, true).pv, null));
test('unmögliche Stände werden erkannt', () => {
  assert.equal(zeroConflict(R), null); assert.match(zeroConflict({ ...R, z1b: 900 }), /Z1 1\.8\.0/); assert.match(zeroConflict({ ...R, z2l: 300 }), /Z2 2\.8\.0/);
  assert.equal(zeroConflict({ z1b: 5, z2b: null, z1l: NaN, z2l: 3 }), null);
});
test('Differenz aus Bezug und Einspeisung je Zähler', () => { const d = sinceZero({ ...R, z2b: 300 }); assert.equal(d.net1, 1100); assert.equal(d.net2, -220); });
