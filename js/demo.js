// Erfundene Beispieldaten für gut zwei Jahre, damit man die App ausprobieren kann.
export const DEMO_VERSION = 2;
const HEAT = [170, 150, 130, 80, 40, 14, 13, 13, 30, 80, 120, 160], SUN = [25, 50, 90, 120, 135, 135, 135, 120, 90, 55, 30, 15];
const SHARE = [.12, .22, .34, .45, .52, .55, .55, .52, .44, .3, .16, .09], TEMP = [1.2, 2, 5.6, 9.8, 14.1, 17.6, 19.4, 19, 14.6, 9.9, 5, 1.9], COP = [3, 3.1, 3.4, 3.7, 4, 3.8, 3.7, 3.7, 3.9, 3.7, 3.3, 3.1];

export function demoData(now = Date.now()) {
  const d = new Date(now), readings = [], z = { z1b: 214, z1l: 96, z2b: 131, z2l: 143, pv: 310, heat: 420 };
  for (let i = 26; i >= 0; i--) {
    const t = new Date(d.getFullYear(), d.getMonth() - i, 1, 18, 5 + i), m = (t.getMonth() + 11) % 12, old = i >= 12;
    if (i < 26) {
      const pv = 8.2 * SUN[m] * (old ? .95 : 1), house = (old ? 292 : 265) + (i * 37 % 40), wp = 3.4 * HEAT[m] * (old ? 1.09 : 1) + 28, housePv = Math.min(house * (.2 + SHARE[m]), pv * .7), wpPv = Math.min(wp * SHARE[m] * .8, (pv - housePv) * .6);
      z.z2b += house - housePv; z.z2l += pv - housePv; z.z1b += house - housePv + wp - wpPv; z.z1l += pv - housePv - wpPv; z.pv += pv; z.heat += wp * COP[m];
    }
    if (t.getTime() < now) readings.push({ id: 'demo-' + i, t: t.getTime(), ...Object.fromEntries(Object.entries(z).map(([k, v]) => [k, Math.floor(v)])), note: '', reset: false, demo: DEMO_VERSION });
  }
  return { readings, tariffs: [{ id: 'demo-t', from: `${d.getFullYear() - 3}-01-01`, house: 32, wp: 24.5, baseHouse: 11, baseWp: 7, feed: 8, advance: 145, demo: true }] };
}

// Beispielangaben für die Analyse. Sie gelten nur, solange Beispieldaten geladen sind, und werden nie gespeichert.
export function demoX(readings) {
  const end = new Date(readings.at(-1).t), temps = {};
  for (let i = 1; i <= 26; i++) { const d = new Date(end.getFullYear(), end.getMonth() - i, 1), m = d.getMonth(); temps[`${d.getFullYear()}-${String(m + 1).padStart(2, '0')}`] = Math.round((TEMP[m] - (i > 12 ? .6 : 0) + (i * 7 % 5 - 2) * .1) * 10) / 10; }
  return { billStart: `${end.getFullYear()}-04-01`, fuelKind: 'gas', fuelPrice: 11.5, fuelEff: 90, fuelBase: 320, watt: 180, pvCost: 14500, pvStart: `${end.getFullYear() - 2}-09-01`, pvRun: 120, batCap: 7, batCost: 5200, netAP: 9.8, mod1: 150, temps };
}
