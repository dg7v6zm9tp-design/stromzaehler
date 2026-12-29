// Auswertungen über die reine Verbrauchsrechnung hinaus. Kein DOM.
// Jede Funktion liefert { ok: true, … } oder { need: 'was fehlt' }.
import { DAY, windowSum, derive, costs, forecast, months, heatShare, sunShare, dayStart } from './calc.js';

const shiftYear = (t, n) => { const d = new Date(t); d.setFullYear(d.getFullYear() + n); return d.getTime(); };
const monthsOf = ms => ms / DAY * 12 / 365.25;
export const covered = (ivs, a, b) => b > a ? windowSum(ivs, a, b).days / ((b - a) / DAY) : 0;
export const tariffAt = (tariffs, t) => tariffs.filter(x => dayStart(x.from) <= t).sort((a, b) => dayStart(b.from) - dayStart(a.from))[0] || null;
const lastYear = ivs => { const end = ivs.at(-1).end; return [Math.max(ivs[0].start, end - 365 * DAY), end]; };
const NO_DATA = 'mindestens zwei Ablesungen', NO_PRICE = 'deine Strompreise', NO_YEAR = 'mindestens drei Wochen Daten aus der Heizzeit';

// Grundpreis, Abschlag und Energiepreis für einen Zeitraum, mit Preiswechseln
function priced(tariffs, a, b, house = 0, wp = 0) {
  const T = tariffs.map(t => ({ ...t, t0: dayStart(t.from) })).sort((x, y) => x.t0 - y.t0), r = { energy: 0, base: 0, advance: 0 };
  T.forEach((t, i) => {
    const x = Math.max(a, i ? t.t0 : -Infinity), y = Math.min(b, T[i + 1]?.t0 ?? Infinity); if (y <= x) return;
    const f = (y - x) / (b - a), m = monthsOf(y - x);
    r.energy += f * (house * (t.house ?? 0) + wp * (t.wp ?? t.house ?? 0)) / 100;
    r.base += m * ((t.baseHouse ?? 0) + (t.baseWp ?? 0)); r.advance += m * (t.advance ?? 0);
  });
  return r;
}

// Erwarteter Netzbezug in einem nicht gemessenen Zeitraum: wie im Vorjahr, sonst nach Prognose
function expect(ivs, f, a, b) {
  const x = shiftYear(a, -1), y = shiftYear(b, -1);
  if (covered(ivs, x, y) >= 0.95) { const d = derive(windowSum(ivs, x, y)); return { house: d.houseGrid, wp: d.wpGrid }; }
  return { house: f.houseGrid * (b - a) / DAY / 365, wp: f.wpGrid * heatShare(a, b) };
}

export function pvSavings(ivs, tariffs) {
  if (!ivs.length) return { need: NO_DATA }; if (!tariffs.length) return { need: NO_PRICE };
  const [a, b] = lastYear(ivs), c = costs(ivs, tariffs, a, b), d = derive(windowSum(ivs, a, b)), P = ivs.filter(i => i.pv != null), cp = costs(P, tariffs, a, b), dp = derive(windowSum(P, a, b));
  const r = { ok: true, days: d.days, wpPv: d.wpPv, wpSaved: c.pvWpSaved, wpLost: c.pvWpLost, wpNet: c.pvWpSaved - c.pvWpLost, feed: c.feed, hasFeed: c.hasFeed, missingDays: c.missingDays };
  if (P.length && dp.days > d.days * 0.95) Object.assign(r, { housePv: dp.housePv, houseSaved: cp.pvHouseSaved });
  r.total = r.wpSaved + (r.houseSaved ?? 0) + r.feed;
  return r;
}

export function tariffCompare(ivs, tariffs, x) {
  const f = forecast(ivs, tariffs); if (!ivs.length) return { need: NO_DATA }; if (!f.ready) return { need: NO_YEAR };
  const t = tariffAt(tariffs, ivs.at(-1).end); if (!t || t.house == null || t.wp == null) return { need: 'je einen Preis für Haushalt und Wärmepumpe' };
  const price = x.cmpPrice ?? t.house, base = x.cmpBase ?? t.baseHouse ?? 0, single = (f.houseGrid + f.wpGrid) * price / 100 + 12 * base;
  const fixed = 12 * ((t.baseHouse ?? 0) + (t.baseWp ?? 0) - base) + f.houseGrid * (t.house - price) / 100; // Mehrkosten, die nicht am Wärmepumpenstrom hängen
  return { ok: true, fullYear: f.fullYear, now: f.cost, single, diff: single - f.cost, price, base, wpGrid: f.wpGrid, breakEven: price > t.wp ? Math.max(0, fixed / ((price - t.wp) / 100)) : null };
}

export function advance(ivs, tariffs, x) {
  const f = forecast(ivs, tariffs); if (!ivs.length) return { need: NO_DATA }; if (!tariffs.length) return { need: NO_PRICE }; if (!f.ready) return { need: NO_YEAR };
  if (f.cost == null) return { need: NO_PRICE };
  const end = ivs.at(-1).end, r = { ok: true, fullYear: f.fullYear, yearly: f.cost, fit: f.cost / 12, fit11: f.cost / 11, current: tariffAt(tariffs, end)?.advance ?? null };
  if (!x.billStart) return r;
  let S = dayStart(x.billStart); if (S > end) return { ...r, billNote: 'Der Beginn des Abrechnungsjahres liegt nach deiner letzten Ablesung.' };
  while (shiftYear(S, 1) <= end) S = shiftYear(S, 1);
  const E = shiftYear(S, 1), m = costs(ivs, tariffs, S, end); let energy = m.house + m.wp, pos = S, guessed = 0;
  for (const iv of [...ivs, { start: E, end: E }]) { // nicht gemessene Teile schätzen, auch den Rest des Jahres
    const gapEnd = Math.min(E, iv.start);
    if (gapEnd > pos) { const e = expect(ivs, f, pos, gapEnd); energy += priced(tariffs, pos, gapEnd, e.house, e.wp).energy; guessed += (Math.min(gapEnd, end) - pos) / DAY > 0 ? (Math.min(gapEnd, end) - pos) / DAY : 0; }
    pos = Math.max(pos, iv.end);
  }
  const all = priced(tariffs, S, E), paid = priced(tariffs, S, end).advance, left = monthsOf(E - end), total = energy + all.base;
  return Object.assign(r, { bill: { from: S, to: E, total, paid, left, guessed, keep: r.current != null ? all.advance - total : null, better: left >= 1 && r.current != null ? Math.max(0, (total - paid) / left) : null } });
}

export function yearCompare(ivs, want) {
  if (!ivs.length) return { need: NO_DATA };
  const end = ivs.at(-1).end, win = n => { const d = new Date(end); d.setMonth(d.getMonth() - n); return [d.getTime(), end]; };
  const can = [12, 3, 1].filter(n => { const [a, b] = win(n); return covered(ivs, a, b) >= 0.95 && covered(ivs, shiftYear(a, -1), shiftYear(b, -1)) >= 0.95; });
  if (!can.length) return { need: 'Ablesungen über gut 13 Monate' };
  const n = can.includes(want) ? want : can[0], [a, b] = win(n), get = (p, q) => { const d = derive(windowSum(ivs, p, q)), f = (q - p) / DAY / d.days; for (const k of ['wp', 'houseGrid', 'house', 'gridOut', 'pv', 'wpGrid']) if (d[k] != null) d[k] *= f; return d; };
  return { ok: true, can, n, from: a, to: b, now: get(a, b), then: get(shiftYear(a, -1), shiftYear(b, -1)) };
}

// Wärmepumpe: 85 % nach Heizbedarf, 15 % Warmwasser gleichmäßig übers Jahr
const wpShare = (a, b) => 0.85 * heatShare(a, b) + 0.15 * (b - a) / DAY / 365;
export function anomalies(ivs) {
  const last = ivs.at(-1), prior = ivs.slice(0, -1).filter(i => i.end > last.end - 760 * DAY), days = prior.reduce((s, i) => s + (i.end - i.start) / DAY, 0);
  if (!last || days < 60) return { need: 'gut zwei Monate Daten zum Vergleich' };
  const n = (last.end - last.start) / DAY, d = derive(windowSum([last], last.start, last.end)), items = [], sum = (L, f) => L.reduce((s, i) => s + f(i), 0);
  if (n < 5) return { ok: true, items, short: true };
  const x = shiftYear(last.start, -1), y = shiftYear(last.end, -1), ly = covered(prior, x, y) >= 0.95 ? derive(windowSum(prior, x, y)) : null;
  const share = sum(prior, i => wpShare(i.start, i.end)), exp = ly ? ly.wp : share >= 0.1 ? sum(prior, i => derive(windowSum([i], i.start, i.end)).wp) / share * wpShare(last.start, last.end) : null;
  if (exp > 0 && d.wp > exp * 1.35 && d.wp - exp > Math.max(20, n)) items.push({ kind: 'wp', actual: d.wp, expected: exp, vsYear: !!ly });
  const P = prior.filter(i => i.pv != null), pd = P.reduce((s, i) => s + (i.end - i.start) / DAY, 0);
  if (last.pv != null && pd >= 60) {
    const hp = derive(windowSum(P, P[0].start, P.at(-1).end)).house / pd, h = d.house / n;
    if (h > hp * 1.35 && h - hp > 1.5) items.push({ kind: 'house', actual: h, expected: hp });
    const sh = sum(P, i => sunShare(i.start, i.end)), now = sunShare(last.start, last.end), e = sum(P, i => i.pv) / sh * now;
    if (n >= 14 && now >= 0.04 && sh >= 0.25 && last.pv < e * 0.6) items.push({ kind: 'pv', actual: last.pv, expected: e });
  }
  return { ok: true, items, from: last.start, to: last.end };
}

export function heatPump(ivs) {
  const H = ivs.filter(i => i.heat != null); if (!H.length) return { need: 'die Wärmemenge bei zwei Ablesungen' };
  const [a, b] = lastYear(H), d = derive(windowSum(H, a, b)); if (!(d.wp > 0)) return { need: 'die Wärmemenge bei zwei Ablesungen' };
  return { ok: true, days: d.days, full: d.days >= 360, heat: d.heat, wp: d.wp, cop: d.cop, odd: d.cop > 7 || d.cop < 1 };
}

export function fuelCompare(ivs, tariffs, x) {
  if (!ivs.length) return { need: NO_DATA }; if (!tariffs.length) return { need: NO_PRICE };
  if (x.fuelPrice == null) return { need: x.fuelKind === 'oil' ? 'einen Ölpreis' : 'einen Gaspreis' };
  const H = ivs.filter(i => i.heat != null), measured = H.length > 0; if (!measured && !x.jaz) return { need: 'die Wärmemenge oder eine geschätzte Arbeitszahl' };
  const L = measured ? H : ivs, [a, b] = lastYear(L), d = derive(windowSum(L, a, b)), c = costs(L, tariffs, a, b), heat = measured ? d.heat : d.wp * x.jaz;
  if (!(heat > 0)) return { need: 'die Wärmemenge bei zwei Ablesungen' };
  const ct = x.fuelKind === 'oil' ? x.fuelPrice * 100 / 10 : x.fuelPrice, eff = (x.fuelEff || 90) / 100; // 1 Liter Heizöl enthält rund 10 kWh
  const wp = c.wp + c.baseWp + c.pvWpLost, fuel = heat / eff * ct / 100 + (x.fuelBase ?? 0) * d.days / 365.25;
  return { ok: true, days: d.days, full: d.days >= 360, measured, heat, wp, fuel, diff: fuel - wp, wpCt: wp / heat * 100, fuelCt: fuel / heat * 100, lost: c.pvWpLost };
}

export function baseLoad(ivs, tariffs, x) {
  if (!x.watt) return { need: 'die Watt-Anzeige von Z2 bei Nacht' };
  const r = { ok: true, watt: x.watt, kwh: x.watt * 8.76, cost: null, share: null }, t = tariffAt(tariffs, ivs.at(-1)?.end ?? Date.now());
  if (t?.house != null) { r.cost = r.kwh * t.house / 100; r.per100 = 876 * t.house / 100; }
  const P = ivs.filter(i => i.pv != null); if (P.length) { const [a, b] = lastYear(P), d = derive(windowSum(P, a, b)); if (d.days >= 60) r.share = r.kwh / (d.house / d.days * 365); }
  return r;
}

export function pvPayback(ivs, tariffs, x, now = Date.now()) {
  if (!x.pvCost) return { need: 'den Kaufpreis der PV-Anlage' }; if (!tariffs.length) return { need: NO_PRICE };
  const P = ivs.filter(i => i.pv != null); if (!P.length) return { need: 'den PV-Ertrag bei zwei Ablesungen' };
  const [a, b] = lastYear(P), d = derive(windowSum(P, a, b)), c = costs(P, tariffs, a, b), gain = c.pvWpSaved + c.pvHouseSaved + c.feed, share = P.reduce((s, i) => { const u = Math.max(a, i.start), v = Math.min(b, i.end); return v > u ? s + sunShare(u, v) : s; }, 0);
  const full = d.days >= 360; if (!full && (d.days < 60 || share < 0.2)) return { need: 'PV-Ertrag über mehrere Monate, am besten ein ganzes Jahr' };
  const yearly = (full ? gain * 365 / d.days : gain / share) - (x.pvRun ?? 0); if (!(yearly > 0)) return { need: 'einen Jahresnutzen über den laufenden Kosten' };
  const r = { ok: true, full, yearly, years: x.pvCost / yearly };
  if (x.pvStart) { const s = dayStart(x.pvStart); r.age = Math.max(0, (now - s) / DAY / 365.25); r.back = Math.min(x.pvCost, r.age * yearly); r.date = s + r.years * 365.25 * DAY; }
  return r;
}

// Obergrenze: Je Abschnitt zählt der Tagesdurchschnitt. Innerhalb längerer Abschnitte
// passen Überschuss und Bedarf nicht jeden Tag zusammen, real kommt also weniger heraus.
export function battery(ivs, tariffs, x) {
  if (!ivs.length) return { need: NO_DATA }; if (!tariffs.length) return { need: NO_PRICE }; if (!x.batCap) return { need: 'eine Speichergröße' };
  const [a, b] = lastYear(ivs), EFF = 0.9, r = { ok: true, kwh: 0, saving: 0, days: 0 }; let n = 0;
  for (const iv of ivs) {
    const u = Math.max(a, iv.start), v = Math.min(b, iv.end); if (v <= u) continue;
    const days = (v - u) / DAY, d = derive(windowSum([iv], u, v)), t = tariffAt(tariffs, u) || {}; n++;
    const out = Math.max(0, Math.min(x.batCap, d.gridIn / days, d.gridOut / days * EFF)), house = Math.min(out, d.houseGrid / days);
    r.kwh += out * days; r.days += days;
    r.saving += days * (house * (t.house ?? 0) + (out - house) * (t.wp ?? t.house ?? 0) - out / EFF * (t.feed ?? 0)) / 100;
  }
  r.full = r.days >= 360; r.daily = r.days / n <= 1.6;
  if (r.full) { r.yearly = r.saving * 365 / r.days; if (x.batCost && r.yearly > 0) r.years = x.batCost / r.yearly; }
  return r;
}

// § 14a EnWG: Modul 1 = fester Jahresrabatt, Modul 2 = Arbeitspreis des Netzentgelts sinkt auf 40 %
export function grid14a(ivs, tariffs, x) {
  if (x.netAP == null || x.mod1 == null) return { need: 'zwei Werte vom Preisblatt deines Netzbetreibers' };
  if (!ivs.length) return { need: NO_DATA };
  const f = forecast(ivs, tariffs); if (!f.ready) return { need: NO_YEAR };
  const per = x.netAP * 0.6 / 100, extra = x.mod2Extra ?? 0;
  return { ok: true, fullYear: f.fullYear, wpGrid: f.wpGrid, m1: x.mod1, m2: f.wpGrid * per - extra, breakEven: per > 0 ? (x.mod1 + extra) / per : null };
}

// Heizgradtage aus der Monatsmitteltemperatur: Heizgrenze 15 °C, Raumtemperatur 20 °C
export const degreeDays = (temp, days) => temp < 15 ? (20 - temp) * days : 0;
export function weather(ivs, temps = {}) {
  const M = months(ivs, 26).filter(m => m.full).map(m => { const d = new Date(m.start), key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; return { ...m, key, last: `${d.getFullYear() - 1}${key.slice(4)}`, dd: temps[key] == null ? null : degreeDays(temps[key], m.days) }; });
  const by = Object.fromEntries(M.map(m => [m.key, m])), pairs = M.filter(m => m.dd > 0 && by[m.last]?.dd > 0).slice(-12);
  if (pairs.length < 2) return { need: 'Monatstemperaturen für mindestens zwei Heizmonate und dieselben Monate im Vorjahr', months: M };
  const s = f => pairs.reduce((a, m) => a + f(m), 0), nowDd = s(m => m.dd), thenDd = s(m => by[m.last].dd), now = s(m => m.wp), then = s(m => by[m.last].wp);
  return { ok: true, months: M, n: pairs.length, now, then, cold: nowDd / thenDd - 1, use: now / then - 1, perDegree: (now / nowDd) / (then / thenDd) - 1 };
}
