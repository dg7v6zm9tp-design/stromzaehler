// Rechenkern: Zählerstände -> Verbrauch, Kosten, Prognose. Kein DOM, keine Speicherung.
//
// Messkonzept: Netz – Z1 – (Wärmepumpe) – Z2 – (PV + Haushalt)
//   z1b = Z1 1.8.0 Bezug     z1l = Z1 2.8.0 Einspeisung
//   z2b = Z2 1.8.0 Bezug     z2l = Z2 2.8.0 Einspeisung
//   pv   = Gesamtertrag der PV laut Wechselrichter oder Z3 (optional)
//   heat = Wärmemenge gesamt laut Wärmepumpe (optional)
export const DAY = 864e5;
export const SLOTS = [
  { key: 'z1b', meter: 'Z1', reg: '1.8.0', name: 'Bezug' },
  { key: 'z1l', meter: 'Z1', reg: '2.8.0', name: 'Einspeisung' },
  { key: 'z2b', meter: 'Z2', reg: '1.8.0', name: 'Bezug' },
  { key: 'z2l', meter: 'Z2', reg: '2.8.0', name: 'Einspeisung' },
];
const KEYS = SLOTS.map(s => s.key);

// Die Zähler zeigen nur ganze kWh. Zwei Differenzen können dadurch knapp 2 kWh danebenliegen.
export const TOLERANCE = 2;
const snap = v => (v < 0 && v >= -TOLERANCE ? 0 : v);

export const sortReadings = r => [...r].sort((a, b) => a.t - b.t);

// Abschnitte zwischen aufeinanderfolgenden Ablesungen. Nach einem Zählerwechsel
// (reset) beginnt die Rechnung neu, dieser Abschnitt fehlt also bewusst.
export function intervals(readings) {
  const s = sortReadings(readings), out = [];
  for (let i = 1; i < s.length; i++) {
    const a = s[i - 1], b = s[i];
    if (b.reset || b.t <= a.t) continue;
    const diff = k => a[k] != null && b[k] != null ? b[k] - a[k] : null;
    const iv = { start: a.t, end: b.t, pv: diff('pv'), heat: diff('heat') };
    for (const k of KEYS) iv[k] = b[k] - a[k];
    out.push(iv);
  }
  return out;
}

// Summe über einen beliebigen Zeitraum. Angeschnittene Abschnitte zählen anteilig nach Zeit.
export function windowSum(ivs, start, end) {
  const s = { days: 0, z1b: 0, z1l: 0, z2b: 0, z2l: 0, pv: 0, heat: 0 };
  let pvOk = true, heatOk = true;
  for (const iv of ivs) {
    const ms = Math.min(end, iv.end) - Math.max(start, iv.start);
    if (ms <= 0) continue;
    const f = ms / (iv.end - iv.start);
    s.days += ms / DAY;
    for (const k of KEYS) s[k] += iv[k] * f;
    if (iv.pv == null) pvOk = false; else s.pv += iv.pv * f;
    if (iv.heat == null) heatOk = false; else s.heat += iv.heat * f;
  }
  if (!pvOk || !s.days) s.pv = null;
  if (!heatOk || !s.days) s.heat = null;
  return s;
}

export function derive(s) {
  const wpGrid = snap(s.z1b - s.z2b), wpPv = snap(s.z2l - s.z1l);
  const r = {
    days: s.days, gridIn: s.z1b, gridOut: s.z1l, z2In: s.z2b, z2Out: s.z2l,
    houseGrid: s.z2b, wpGrid, wpPv, wp: wpGrid + wpPv,
    pv: s.pv, housePv: null, house: null, self: null, selfRate: null, autarky: null,
    heat: s.heat ?? null, cop: null,
    net1: s.z1b - s.z1l, net2: s.z2b - s.z2l, // Bezug minus Einspeisung je Zähler, negativ = mehr eingespeist
  };
  if (r.heat != null && r.wp > 0) r.cop = r.heat / r.wp;
  if (s.pv != null) {
    r.housePv = snap(s.pv - s.z2l);
    r.house = r.houseGrid + r.housePv;
    r.self = snap(s.pv - s.z1l);
    r.selfRate = s.pv > 0 ? r.self / s.pv : null;
    r.autarky = r.self + s.z1b > 0 ? r.self / (r.self + s.z1b) : null;
  }
  return r;
}

// Schon die erste Ablesung sagt etwas aus: Zähler beginnen beim Einbau bei 0, ihr Stand ist also
// der Verbrauch seit dem Einbau. withExtras: Auch PV-Ertrag und Wärmemenge zählen ab diesem Tag.
export function sinceZero(r, withExtras) {
  const pv = withExtras && r.pv != null && r.pv >= r.z2l - TOLERANCE ? r.pv : null;
  return derive({ days: 0, ...Object.fromEntries(KEYS.map(k => [k, r[k]])), pv, heat: withExtras ? r.heat ?? null : null });
}
// Passt der Stand dazu, dass beide Zähler gleichzeitig bei 0 begonnen haben?
export function zeroConflict(r) {
  const has = (...k) => k.every(x => r[x] != null && !isNaN(r[x])), n = v => v.toLocaleString('de-DE');
  if (has('z1b', 'z2b') && r.z1b < r.z2b - TOLERANCE) return `Z1 1.8.0 (${n(r.z1b)}) ist kleiner als Z2 1.8.0 (${n(r.z2b)}).`;
  if (has('z1l', 'z2l') && r.z2l < r.z1l - TOLERANCE) return `Z2 2.8.0 (${n(r.z2l)}) ist kleiner als Z1 2.8.0 (${n(r.z1l)}).`;
  return null;
}

export const dayStart = iso => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d).getTime(); };

// Kosten mit den jeweils gültigen Preisen. Ein Preiswechsel mitten im Zeitraum teilt ihn.
// Preise in ct/kWh, Grundpreise und Abschlag in € je Monat.
export function costs(ivs, tariffs, start, end) {
  const T = tariffs.map(t => ({ ...t, t0: dayStart(t.from) })).sort((a, b) => a.t0 - b.t0);
  const c = { house: 0, wp: 0, base: 0, total: 0, feed: 0, advance: 0, days: 0, missingDays: 0, hasAdvance: false, hasFeed: false,
    baseWp: 0, pvWpSaved: 0, pvWpLost: 0, pvHouseSaved: 0, pvHouseLost: 0 };
  for (const iv of ivs) {
    const a = Math.max(start, iv.start), b = Math.min(end, iv.end);
    if (b <= a) continue;
    c.days += (b - a) / DAY;
    if (!T.length || T[0].t0 > a) c.missingDays += (Math.min(b, T[0]?.t0 ?? b) - a) / DAY;
    T.forEach((t, i) => {
      const x = Math.max(a, t.t0), y = Math.min(b, T[i + 1]?.t0 ?? Infinity);
      if (y <= x) return;
      const w = derive(windowSum([iv], x, y)), months = (y - x) / DAY * 12 / 365.25;
      c.house += w.houseGrid * (t.house ?? 0) / 100;
      c.wp += w.wpGrid * (t.wp ?? t.house ?? 0) / 100;
      c.base += months * ((t.baseHouse ?? 0) + (t.baseWp ?? 0));
      c.feed += w.gridOut * (t.feed ?? 0) / 100;
      c.baseWp += months * (t.baseWp ?? 0);
      // Selbst genutzter PV-Strom: gesparter Einkauf gegen entgangene Vergütung
      c.pvWpSaved += w.wpPv * (t.wp ?? t.house ?? 0) / 100; c.pvWpLost += w.wpPv * (t.feed ?? 0) / 100;
      c.pvHouseSaved += (w.housePv ?? 0) * (t.house ?? 0) / 100; c.pvHouseLost += (w.housePv ?? 0) * (t.feed ?? 0) / 100;
      c.advance += months * (t.advance ?? 0);
      c.hasAdvance ||= t.advance != null; c.hasFeed ||= t.feed != null;
    });
  }
  c.total = c.house + c.wp + c.base;
  c.balance = c.advance - c.total;
  return c;
}

export function months(ivs, count = 12) {
  if (!ivs.length) return [];
  const first = ivs[0].start, last = ivs.at(-1).end, out = [], e = new Date(last - 1);
  for (let i = count - 1; i >= 0; i--) {
    const a = new Date(e.getFullYear(), e.getMonth() - i, 1).getTime(), b = new Date(e.getFullYear(), e.getMonth() - i + 1, 1).getTime();
    if (b <= first) continue;
    const s = windowSum(ivs, a, b);
    if (i === 0 && s.days < 1 && out.length) continue; // Ablesung am Monatsersten: noch nichts zu zeigen
    out.push({ start: a, full: s.days > (b - a) / DAY - 1, ...derive(s) });
  }
  return out;
}

// Anteil des Heizbedarfs je Monat (Gradtagzahlen nach VDI 2067, in Promille).
const HEAT = [170, 150, 130, 80, 40, 40 / 3, 40 / 3, 40 / 3, 30, 80, 120, 160];
// Typische Verteilung des PV-Ertrags in Deutschland, in Promille. Nur für grobe Schätzungen.
const SUN = [25, 50, 90, 120, 135, 135, 135, 120, 90, 55, 30, 15];
export const heatShare = (start, end) => seasonShare(HEAT, start, end);
export const sunShare = (start, end) => seasonShare(SUN, start, end);
function seasonShare(table, start, end) {
  let sum = 0;
  for (let d = new Date(start), a = start; a < end;) {
    const next = new Date(d.getFullYear(), d.getMonth() + 1, 1), first = new Date(d.getFullYear(), d.getMonth(), 1);
    const b = Math.min(end, next.getTime());
    sum += table[d.getMonth()] / 1000 * (b - a) / (next - first);
    a = b; d = next;
  }
  return sum;
}

// Hochrechnung auf 365 Tage. Ab einem Jahr Daten zählen die letzten 365 Tage, vorher wird
// der Haushalt nach Tagen und die Wärmepumpe nach Heizbedarf hochgerechnet.
export function forecast(ivs, tariffs) {
  if (!ivs.length) return null;
  const end = ivs.at(-1).end, start = end - 365 * DAY, d = derive(windowSum(ivs, start, end));
  if (d.days < 21) return { ready: false, days: d.days };
  const fullYear = d.days >= 360;
  let share = 0;
  for (const iv of ivs) { const a = Math.max(start, iv.start), b = Math.min(end, iv.end); if (b > a) share += heatShare(a, b); }
  if (!fullYear && share < 0.05) return { ready: false, days: d.days, summer: true };
  const f = 365 / d.days, r = { ready: true, fullYear, days: d.days, houseGrid: d.houseGrid * f, wpGrid: fullYear ? d.wpGrid * f : d.wpGrid / share };
  const t = tariffs.filter(x => dayStart(x.from) <= end).sort((a, b) => dayStart(b.from) - dayStart(a.from))[0];
  if (t) {
    r.cost = (r.houseGrid * (t.house ?? 0) + r.wpGrid * (t.wp ?? t.house ?? 0)) / 100 + 12 * ((t.baseHouse ?? 0) + (t.baseWp ?? 0));
    if (t.advance != null) { r.advance = 12 * t.advance; r.balance = r.advance - r.cost; }
  }
  return r;
}

// Plausibilität einer Ablesung gegen ihre zeitlichen Nachbarn. Meldet nur, sperrt nichts.
export function check(cur, readings) {
  const others = sortReadings(readings.filter(r => r.id !== cur.id)), out = [];
  const prev = cur.reset ? null : others.filter(r => r.t < cur.t).at(-1), next = others.find(r => r.t > cur.t && !r.reset);
  const nm = s => `${s.meter} ${s.reg}`, n = v => v.toLocaleString('de-DE');
  if (others.some(r => r.t === cur.t)) out.push({ text: 'Für genau diesen Zeitpunkt gibt es schon eine Ablesung.' });
  const compare = (a, b, isPrev) => {
    const days = (b.t - a.t) / DAY;
    for (const s of SLOTS) {
      const x = a[s.key], y = b[s.key];
      if (x == null || y == null) continue;
      if (y < x) out.push({ slot: s.key, text: isPrev ? `${nm(s)}: ${n(y)} ist weniger als bei der letzten Ablesung (${n(x)}).` : `${nm(s)}: ${n(x)} ist mehr als bei der folgenden Ablesung (${n(y)}).` });
      else if ((y - x) / Math.max(1, days) > 250) out.push({ slot: s.key, text: `${nm(s)}: ${n(Math.round(y - x))} kWh in ${days < 1.5 ? 'einem Tag' : Math.round(days) + ' Tagen'} ist ungewöhnlich viel.` });
    }
    if (KEYS.every(k => a[k] != null && b[k] != null && b[k] >= a[k])) {
      if (b.z1b - a.z1b < b.z2b - a.z2b - TOLERANCE) out.push({ text: 'Z2 hat mehr Bezug gezählt als Z1. Das geht bei dieser Schaltung nicht: Sind Z1 und Z2 vertauscht?' });
      if (b.z2l - a.z2l < b.z1l - a.z1l - TOLERANCE) out.push({ text: 'Z1 hat mehr eingespeist als Z2. Das geht bei dieser Schaltung nicht: Sind Z1 und Z2 vertauscht?' });
    }
    if (a.pv != null && b.pv != null && b.pv < a.pv) out.push({ slot: 'pv', text: 'Der PV-Ertrag ist kleiner als bei der Ablesung davor.' });
    if (a.heat != null && b.heat != null && b.heat < a.heat) out.push({ slot: 'heat', text: 'Die Wärmemenge ist kleiner als bei der Ablesung davor.' });
  };
  if (prev) compare(prev, cur, true);
  if (next) compare(cur, next, false);
  return out;
}

// "1.028,5" und "1028.5" -> 1028.5, leer -> null, Unsinn -> NaN
export function parseNum(v) {
  let s = String(v ?? '').replace(/[\s€]/g, '');
  if (!s) return null;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  return /^\d+(\.\d*)?$/.test(s) ? Number(s) : NaN;
}
