// Zeichnungen: Siebensegment-Anzeige, Messkonzept, Monatsdiagramm. Liefert SVG-Text.
import { SLOTS } from './calc.js';
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
export const num = (v, d = 0) => v == null || !isFinite(v) ? '–' : v.toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d });
export const kwh = v => `${num(v)} kWh`;

const ON = ['abcdef', 'bc', 'abdeg', 'abcdg', 'bcfg', 'acdfg', 'acdefg', 'abc', 'abcdefg', 'abcdfg'];
function segPath(k, x, y, w, h) {
  const t = w * 0.24, a = t / 2, g = t * 0.14, m = h / 2;
  const H = cy => [[a + g, cy], [t + g, cy - a], [w - t - g, cy - a], [w - a - g, cy], [w - t - g, cy + a], [t + g, cy + a]];
  const V = (cx, y0, y1) => [[cx, y0 + g], [cx + a, y0 + a + g], [cx + a, y1 - a - g], [cx, y1 - g], [cx - a, y1 - a - g], [cx - a, y0 + a + g]];
  const p = { a: H(a), g: H(m), d: H(h - a), f: V(a, a, m), b: V(w - a, a, m), e: V(a, m, h - a), c: V(w - a, m, h - a) }[k];
  return 'M' + p.map(([u, v]) => `${(x + u + (h - v) * 0.09).toFixed(1)} ${(y + v).toFixed(1)}`).join('L') + 'Z';
}
// text: Ziffern, "-" = Strich, " " = leer
export function seg7(text, x, y, w, h, gap = w * 0.42) {
  let on = '', off = '';
  [...text].forEach((c, i) => { for (const k of 'abcdefg') { const p = segPath(k, x + i * (w + gap), y, w, h); (c === '-' ? k === 'g' : c !== ' ' && ON[c]?.includes(k)) ? on += p : off += p; } });
  return `<path d="${off}" class="off"/><path d="${on}" class="on"/>`;
}
export const lcdText = v => v == null ? '------' : String(Math.floor(v)).padStart(6, '0').slice(-6);

export function lcdRow(v, label) { // einzelne Anzeige, z. B. im Archiv
  return `<svg class="lcd" viewBox="0 0 176 34" role="img" aria-label="${esc(label)}: ${v == null ? 'kein Wert' : kwh(v)}"><rect width="176" height="34" rx="3"/>${seg7(lcdText(v), 12, 6, 13, 22)}<text x="138" y="27">kWh</text></svg>`;
}

function meter(x, y, name, sub, b, l) {
  return `<g transform="translate(${x} ${y})"><rect width="206" height="92" rx="7" class="case"/><rect x="1" y="80" width="204" height="11" rx="5" class="lip"/>
    <text x="12" y="19" class="b">${name}</text><text x="194" y="19" text-anchor="end" class="s">${esc(sub)}</text>
    <rect x="10" y="26" width="186" height="52" rx="2.5" class="lcdbg"/>
    <text x="17" y="46" class="l">1.8.0</text>${seg7(lcdText(b), 58, 31, 10.5, 18)}<text x="158" y="49" class="l">kWh</text>
    <text x="17" y="70" class="l">2.8.0</text>${seg7(lcdText(l), 58, 55, 10.5, 18)}<text x="158" y="73" class="l">kWh</text></g>`;
}
const arrow = (x, y, up) => `<path d="M${x - 5} ${y + (up ? 4 : -4)}h10l-5 ${up ? -9 : 9}z" class="ink"/>`;

// d: Ergebnis aus derive() oder null, r: Ablesung am Ende des Zeitraums oder null
// Bezug minus Einspeisung in Worten
export const diffText = n => Math.round(n) === 0 ? 'ausgeglichen' : `${kwh(Math.abs(n))} mehr ${n > 0 ? 'Bezug' : 'Einspeisung'}`;

export function flow(d, r, names) {
  const e = d ? 24 : 0; // Platz für die Zeile mit der Differenz
  const f = (y, down, up) => d ? `${arrow(122, y, false)}<text x="133" y="${y + 5}"><tspan class="b">${kwh(down)}</tspan> Bezug</text>${arrow(122, y + 21, true)}<text x="133" y="${y + 26}"><tspan class="b">${kwh(up)}</tspan> Einspeisung</text><text x="122" y="${y + 48}" text-anchor="middle" class="b">=</text><text x="133" y="${y + 48}" class="b">${diffText(down - up)}</text>` : '';
  const label = d ? `Messkonzept mit Energiemengen: Netzbezug ${kwh(d.gridIn)}, Einspeisung ${kwh(d.gridOut)}, Differenz an Z1 ${diffText(d.net1)}, Differenz an Z2 ${diffText(d.net2)}, ${names.wp} ${kwh(d.wp)}, Haushalt aus dem Netz ${kwh(d.houseGrid)}` : 'Messkonzept: Netz, Zähler Z1, Wärmepumpe, Zähler Z2, dahinter PV und Haushalt';
  const wp = names.wp.length > 14 ? names.wp.slice(0, 13) + '…' : names.wp;
  return `<svg class="flow" viewBox="0 0 372 ${474 + 2 * e}" role="img" aria-label="${esc(label)}">
    <path class="wire" d="M110 14V${80 + e}M110 ${172 + e}V${256 + 2 * e}M110 ${192 + e}H246M110 ${348 + 2 * e}V${366 + 2 * e}M56 ${392 + 2 * e}V${366 + 2 * e}H276V${392 + 2 * e}"/>
    <path class="bus" d="M58 14H162"/><text x="172" y="19" class="b">Netz</text>
    ${f(38, d?.gridIn, d?.gridOut)}
    ${meter(7, 80 + e, 'Z1', names.z1 || 'am Netz', r?.z1b, r?.z1l)}
    <circle cx="110" cy="${192 + e}" r="5" class="ink"/>
    <g transform="translate(246 ${100 + e})"><rect width="120" height="112" rx="7" class="dark"/>
      <text x="13" y="24" class="inv">${esc(wp)}</text>
      ${d ? `<text x="13" y="54" class="inv big">${num(d.wp)}</text><text x="13" y="71" class="inv">kWh</text><text x="13" y="92" class="inv">${num(d.wpGrid)} Netz</text><text x="13" y="107" class="inv">${num(d.wpPv)} PV</text>` : `<circle cx="60" cy="68" r="25" class="fan"/><path class="fan" d="M60 68c-2-12 4-19 12-18M60 68c11-5 19 0 20 9M60 68c9 8 8 17 0 22M60 68c-5 11-14 13-21 8M60 68c-12 0-17-8-14-16"/>`}</g>
    ${d ? f(220 + e, d.z2In, d.z2Out) : ''}
    ${meter(7, 256 + 2 * e, 'Z2', names.z2 || 'Haushalt', r?.z2b, r?.z2l)}
    <circle cx="110" cy="${366 + 2 * e}" r="5" class="ink"/>
    <g transform="translate(12 ${392 + 2 * e})"><path class="dark" d="M12 0H88L76 42H0Z"/><path class="grid" d="M9 10.5H85M6 21H82M3 31.5H79M31 0L19 42M50 0L38 42M69 0L57 42"/>
      <text x="0" y="60" class="b">PV-Anlage</text><text x="0" y="77">${d ? d.pv != null ? kwh(d.pv) + ' Ertrag' : 'Ertrag nicht erfasst' : ''}</text></g>
    <g transform="translate(236 ${386 + 2 * e})"><path class="case" d="M8 20V48H72V20"/><path class="dark" d="M40 -6L-4 25H84Z"/><rect x="34" y="31" width="12" height="17" class="dark"/>
      <text x="0" y="66" class="b">Haushalt</text><text x="0" y="83">${d ? d.house != null ? kwh(d.house) + ' gesamt' : kwh(d.houseGrid) + ' Netz' : ''}</text></g></svg>`;
}

export const SERIES = {
  houseGrid: { c: 'var(--s1)', name: () => 'Haushalt aus dem Netz' }, wpGrid: { c: 'var(--s2)', name: n => `${n.wp} aus dem Netz` },
  wpPv: { c: 'var(--s3)', name: n => `${n.wp} aus PV` }, housePv: { c: 'var(--s4)', name: () => 'Haushalt aus PV' }, gridOut: { c: 'var(--s5)', name: () => 'Einspeisung ins Netz' },
};
export const legend = (keys, names) => `<ul class="legend">${keys.map(k => `<li><i style="background:${SERIES[k].c}"></i>${esc(SERIES[k].name(names))}</li>`).join('')}</ul>`;

const nice = v => { const p = 10 ** Math.floor(Math.log10(v || 1)); return [1, 2, 2.5, 5, 10].map(m => m * p).find(x => x >= v); };
const mon = t => new Date(t).toLocaleDateString('de-DE', { month: 'short' }).replace('.', '');
export function columns(W, data, keys, names, H = 200) {
  const L = 44, B = 24, T = 14, h = H - B - T, step = nice(Math.max(1, ...data.map(m => keys.reduce((s, k) => s + Math.max(0, m[k] || 0), 0))) / 3.0001), top = step * 3;
  const slot = (W - L) / data.length, bw = Math.min(24, slot * 0.62), y = v => T + h - v / top * h;
  let g = '';
  for (let i = 0; i <= 3; i++) g += `<line x1="${L}" x2="${W}" y1="${y(i * step)}" y2="${y(i * step)}"/><text x="${L - 8}" y="${y(i * step) + 4}" text-anchor="end">${num(i * step)}</text>`;
  const cols = data.map((m, i) => {
    const x = L + i * slot + (slot - bw) / 2, parts = keys.filter(k => m[k] > 0); let base = 0;
    const bars = parts.map((k, j) => {
      const y1 = y(base), y0 = y(base += m[k]) + (j < parts.length - 1 ? 2 : 0), r = j === parts.length - 1 ? Math.min(4, Math.max(0, y1 - y0)) : 0;
      return y1 - y0 < 0.3 ? '' : `<path fill="${SERIES[k].c}" d="M${x} ${y1}V${y0 + r}q0 ${-r} ${r} ${-r}h${bw - 2 * r}q${r} 0 ${r} ${r}V${y1}z"/>`;
    }).join('');
    const every = slot < 30 ? 2 : 1, lab = (data.length - 1 - i) % every === 0 ? `<text x="${x + bw / 2}" y="${H - 6}" text-anchor="middle">${mon(m.start)}</text>` : '';
    return `<g class="col" tabindex="0" data-i="${i}" role="img" aria-label="${esc(tipText(m, keys, names))}"><rect x="${L + i * slot}" y="0" width="${slot}" height="${H}" fill="transparent"/>${bars}${lab}</g>`;
  }).join('');
  return `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><g class="grid">${g}</g>${cols}</svg>`;
}
export const monthName = t => new Date(t).toLocaleDateString('de-DE', { month: 'long', year: 'numeric' });
export const tipText = (m, keys, n) => `${monthName(m.start)}${m.full ? '' : ' (unvollständig)'}: ` + keys.map(k => `${SERIES[k].name(n)} ${kwh(m[k])}`).join(', ');
export { SLOTS };
