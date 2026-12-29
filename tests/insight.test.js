import test from 'node:test'; import assert from 'node:assert/strict';
import * as C from '../js/calc.js'; import * as I from '../js/insight.js';
const D = (y, m, d) => new Date(y, m - 1, d).getTime(), near = (a, b, e = 0.01) => assert.ok(Math.abs(a - b) <= e, `${a} ≠ ${b}`);
const T = [{ from: '2024-01-01', house: 30, wp: 20, baseHouse: 10, baseWp: 5, feed: 8, advance: 100 }];
// Volles Jahr: Netzbezug 4000 (Haushalt 1000, WP 3000), WP aus PV 500, Einspeisung 5000, PV 7500, Wärme 14000
const A = { id: 'a', t: D(2025, 1, 1), z1b: 0, z1l: 0, z2b: 0, z2l: 0, pv: 0, heat: 0 }, B = { id: 'b', t: D(2026, 1, 1), z1b: 4000, z1l: 5000, z2b: 1000, z2l: 5500, pv: 7500, heat: 14000 };
const Y = C.intervals([A, B]);

test('PV-Ersparnis', () => {
  const r = I.pvSavings(Y, T); near(r.wpSaved, 100); near(r.wpLost, 40); near(r.wpNet, 60); near(r.houseSaved, 2000 * .3); near(r.feed, 400); near(r.total, 1100);
  assert.equal(I.pvSavings(C.intervals([{ ...A, pv: null }, B]), T).houseSaved, undefined);
});
test('Tarifvergleich und Grenzmenge', () => {
  const r = I.tariffCompare(Y, T, {}); near(r.now, 300 + 600 + 180); near(r.single, 1200 + 120); near(r.diff, 240); near(r.breakEven, 600);
  // Beispiel aus der Beschreibung: 7 € Grundpreis, 7,5 ct Vorteil -> 1120 kWh
  near(I.tariffCompare(Y, [{ from: '2024-01-01', house: 32, wp: 24.5, baseHouse: 11, baseWp: 7 }], {}).breakEven, 1120);
  // An der Grenzmenge kosten beide gleich viel, auch mit abweichendem Vergleichstarif
  const x = { cmpPrice: 28, cmpBase: 12 }, q = I.tariffCompare(Y, T, x), at = q.breakEven; near(1000 * .3 + at * .2 + 180, (1000 + at) * .28 + 144);
  assert.ok(I.tariffCompare(Y, [{ from: '2024-01-01', house: 30 }], {}).need);
});
test('Abschlag: passend und Ausgleich bis zur Abrechnung', () => {
  const r = I.advance(Y, T, {}); near(r.fit, 90); near(r.fit11, 1080 / 11); assert.equal(r.current, 100);
  const half = C.intervals([A, B, { ...B, id: 'c', t: D(2026, 7, 2), z1b: 6000, z2b: 1500, z1l: 7500, z2l: 7750, pv: 11250, heat: 21000 }]), b = I.advance(half, T, { billStart: '2025-01-01' }).bill;
  assert.equal(b.from, D(2026, 1, 1)); assert.equal(b.to, D(2027, 1, 1)); near(b.guessed, 0);
  near(b.total, 450 + 900 * 183 / 365 + 180, 2); near(b.paid + b.better * b.left, b.total); near(b.keep, 1200 - b.total, 2);
  assert.ok(I.advance(Y, T, { billStart: '2027-01-01' }).billNote);
  const late = I.advance(half, T, { billStart: '2024-10-01' }).bill; assert.equal(late.from, D(2025, 10, 1)); near(late.guessed, 0);
  near(I.advance(Y, T, { billStart: '2024-12-02' }).bill.guessed, 0); // Abrechnungsjahr beginnt im gemessenen Zeitraum
});
test('Lücke am Anfang des Abrechnungsjahres wird geschätzt', () => {
  const g = C.intervals([{ ...A, t: D(2026, 1, 1) }, { ...B, t: D(2026, 4, 1), z1b: 1000, z2b: 200, z1l: 100, z2l: 200, pv: 500 }]), b = I.advance(g, T, { billStart: '2025-12-01' }).bill;
  near(b.guessed, 31); assert.ok(b.total > 0 && isFinite(b.better));
});
test('Vorjahresvergleich', () => {
  assert.ok(I.yearCompare(Y, 12).need);
  const L = C.intervals([A, B, { ...B, id: 'c', t: D(2027, 1, 1), z1b: 8800, z1l: 10000, z2b: 2100, z2l: 11000, pv: 15500 }]), r = I.yearCompare(L, 12);
  assert.deepEqual(r.can, [12, 3, 1]); near(r.then.wp, 3500, 1); near(r.now.wp, 3700 + 500, 1); assert.equal(I.yearCompare(L, 1).n, 1);
});
const monthly = (n, f = () => ({})) => { let r = { z1b: 0, z1l: 0, z2b: 0, z2l: 0, pv: 0 }, out = []; for (let i = 0; i <= n; i++) { const t = D(2025, 1 + i, 1); if (i) { const p = D(2025, i, 1), wp = 3000 * (.85 * C.heatShare(p, t) + .15 * (t - p) / C.DAY / 365), pv = 8000 * C.sunShare(p, t), o = { wp, pv, house: 250, ...f(i, wp, pv) }; const hp = Math.min(o.house * .5, o.pv); r = { z2b: r.z2b + o.house - hp, z2l: r.z2l + o.pv - hp, z1b: r.z1b + o.house - hp + o.wp, z1l: r.z1l + o.pv - hp, pv: r.pv + o.pv }; } out.push({ id: 'm' + i, t, ...r }); } return C.intervals(out); };
test('Auffälligkeiten: still bei normalem Verlauf, meldet Ausreißer', () => {
  for (let n = 4; n <= 20; n++) assert.deepEqual(I.anomalies(monthly(n)).items, [], 'Monat ' + n);
  assert.deepEqual(I.anomalies(monthly(10, (i, wp) => i === 10 ? { wp: wp * 1.6 } : {})).items.map(x => x.kind), ['wp']);
  assert.deepEqual(I.anomalies(monthly(10, i => i === 10 ? { house: 400 } : {})).items.map(x => x.kind), ['house']);
  assert.deepEqual(I.anomalies(monthly(17, (i, wp, pv) => i === 17 ? { pv: pv * .5 } : {})).items.map(x => x.kind), ['pv']);
  assert.ok(I.anomalies(Y).need); assert.ok(I.anomalies([]).need);
});
test('Arbeitszahl, auch wenn die Wärme erst später erfasst wird', () => {
  const r = I.heatPump(Y); near(r.cop, 4); assert.equal(r.full, true);
  const c = I.heatPump(C.intervals([{ ...A, heat: null }, { ...B, t: D(2025, 7, 1), heat: 100, z1b: 2000, z2b: 500, z1l: 2500, z2l: 2750 }, { ...B, heat: 7100 }])); near(c.heat, 7000); near(c.cop, 7000 / 1750);
  assert.equal(I.heatPump(C.intervals([A, { ...B, heat: 14 }])).odd, true); assert.ok(I.heatPump(C.intervals([{ ...A, heat: null }, B])).need);
});
test('Vergleich mit Gas und Öl', () => {
  const r = I.fuelCompare(Y, T, { fuelPrice: 12, fuelEff: 90, fuelBase: 150 }); near(r.wp, 600 + 60 + 40, .1); near(r.fuel, 14000 / .9 * .12 + 150, .2); near(r.wpCt, 5, .01);
  near(I.fuelCompare(Y, T, { fuelKind: 'oil', fuelPrice: 1.1, fuelEff: 100 }).fuel, 14000 * .11);
  near(I.fuelCompare(C.intervals([{ ...A, heat: null }, B]), T, { fuelPrice: 10, jaz: 3 }).heat, 10500);
});
test('Dauerverbrauch', () => { const r = I.baseLoad(Y, T, { watt: 460 }); near(r.kwh, 4029.6); near(r.per100, 262.8); near(I.baseLoad(Y, T, { watt: 100 }).share, 876 / 3000); });
test('Amortisation', () => {
  const r = I.pvPayback(Y, T, { pvCost: 11000, pvStart: '2024-01-01', pvRun: 100 }, D(2026, 1, 1)); near(r.yearly, 1000); near(r.years, 11); near(r.back, 2001, 3);
  assert.ok(I.pvPayback(C.intervals([A, { ...B, t: D(2025, 2, 1) }]), T, { pvCost: 1 }).need);
});
test('Speicher: begrenzt durch Größe, Bedarf und Überschuss', () => {
  const r = I.battery(Y, T, { batCap: 5, batCost: 5000 }); near(r.kwh, 5 * 365); // Bedarf 10,96/Tag, Überschuss 12,3/Tag
  near(r.saving, 1000 * .3 + 825 * .2 - 1825 / .9 * .08); near(r.years, 5000 / r.yearly);
  near(I.battery(Y, T, { batCap: 50 }).kwh, 4000); assert.equal(r.daily, false);
  // Durchschnitt über längere Abschnitte darf nie unter dem taggenauen Ergebnis liegen
  let z = { z1b: 0, z1l: 0, z2b: 0, z2l: 0 }, R = [{ id: 0, t: D(2026, 5, 1), ...z }]; for (let i = 1; i <= 30; i++) { const s = i % 3 ? 9 : 0, u = i % 3 ? 1 : 8; z = { z1b: z.z1b + u, z2b: z.z2b + u, z1l: z.z1l + s, z2l: z.z2l + s }; R.push({ id: i, t: R[0].t + i * C.DAY, ...z }); }
  assert.ok(I.battery(C.intervals(R), T, { batCap: 6 }).kwh < I.battery(C.intervals([R[0], R[30]]), T, { batCap: 6 }).kwh);
});
test('§ 14a', () => { const r = I.grid14a(Y, T, { netAP: 10, mod1: 150, mod2Extra: 20 }); near(r.m2, 160); near(r.breakEven, 170 / .06); });
test('Wetterbereinigung trennt Kälte und Wärmepumpe', () => {
  const L = monthly(24, (i, wp) => ({ wp: 50 * (i > 12 ? 1.2 : 1) * (i % 12 < 4 ? 1.1 : 1) })), temps = {};
  for (const y of [2025, 2026]) for (const m of [1, 2, 3]) temps[`${y}-0${m}`] = y === 2025 ? 10 : 9; // 10 % mehr Heizgradtage
  const r = I.weather(L, temps); assert.equal(r.n, 3); near(r.cold, .1); near(r.use, .2); near(r.perDegree, 1.2 / 1.1 - 1); assert.ok(I.weather(L, {}).need);
});
