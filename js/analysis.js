// Seite „Analyse“: Auswertungen aus insight.js als Text und Zahlen, dazu die Eingaben dafür.
import * as I from './insight.js';
import { months } from './calc.js';
import { esc, num, kwh, SERIES, monthName } from './draw.js';

const eur0 = v => Math.round(v).toLocaleString('de-DE', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
const eur = v => v.toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
const day = t => new Date(t).toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' });
const pct = v => `${v > 0 ? '+' : v < 0 ? '−' : ''}${num(Math.abs(v) * 100)} %`;
const row = (k, v, c = '') => `<div class="${c}"><dt>${k}</dt><dd>${v}</dd></div>`;
const big = (label, value) => `<p class="verdict">${label}<b>${value}</b></p>`;
const small = t => `<p><small>${t}</small></p>`;
const need = t => `<p class="need">Dafür braucht die App ${esc(t)}.</p>`;
const span = d => d >= 360 ? 'in 12 Monaten' : `in ${num(d)} Tagen`;
const years = v => v > 99 ? 'über 99 Jahre' : `${num(v, v < 10 ? 1 : 0)} Jahre`;

// Alle Ergebnisse auf einmal, damit Kopfzeile und Abschnitte dieselben Zahlen zeigen
export function compute({ ivs, tariffs, x, cmpMonths }) {
  return { warn: I.anomalies(ivs), pv: I.pvSavings(ivs, tariffs), tarif: I.tariffCompare(ivs, tariffs, x), adv: I.advance(ivs, tariffs, x), year: I.yearCompare(ivs, cmpMonths), cop: I.heatPump(ivs), fuel: I.fuelCompare(ivs, tariffs, x), weather: I.weather(ivs, x.temps), base: I.baseLoad(ivs, tariffs, x), pay: I.pvPayback(ivs, tariffs, x), bat: I.battery(ivs, tariffs, x), grid: I.grid14a(ivs, tariffs, x) };
}

export function warnings(w, wp) {
  return (w.items || []).map(i => i.kind === 'wp' ? `${wp}: ${kwh(i.actual)} seit der vorletzten Ablesung, üblich wären etwa ${kwh(i.expected)}${i.vsYear ? ' wie im Vorjahr' : ''}. Mögliche Gründe: starke Kälte, der Heizstab oder geänderte Einstellungen.`
    : i.kind === 'house' ? `Haushalt: ${num(i.actual, 1)} kWh am Tag statt sonst ${num(i.expected, 1)} kWh. Läuft ein neues oder defektes Gerät?`
    : `PV-Anlage: ${kwh(i.actual)} Ertrag, typisch wären etwa ${kwh(i.expected)}. Mögliche Gründe: trübes Wetter, Schnee, Verschattung oder ein Fehler am Wechselrichter.`);
}

const F = {
  cmpPrice: ['Vergleichspreis', 'ct/kWh'], cmpBase: ['Vergleich, Grundpreis', '€/Monat'], billStart: ['Abrechnungsjahr beginnt am', 'date'],
  jaz: ['Arbeitszahl, geschätzt', ''], fuelKind: ['Vergleichen mit', { gas: 'Gas', oil: 'Heizöl' }], fuelPrice: ['Preis', x => x.fuelKind === 'oil' ? '€/Liter' : 'ct/kWh'], fuelEff: ['Wirkungsgrad Kessel', '%', '90'], fuelBase: ['Grundpreis und Wartung', '€/Jahr'],
  watt: ['Leistung an Z2 bei Nacht', 'W'], pvCost: ['Kaufpreis', '€'], pvStart: ['In Betrieb seit', 'date'], pvRun: ['Laufende Kosten', '€/Jahr'],
  batCap: ['Nutzbare Größe', 'kWh'], batCost: ['Kaufpreis', '€'], netAP: ['Netzentgelt Arbeitspreis', 'ct/kWh'], mod1: ['Modul 1, Rabatt', '€/Jahr'], mod2Extra: ['Mehrkosten Modul 2', '€/Jahr'],
};
export const NUMERIC = Object.keys(F).filter(k => typeof F[k][1] !== 'object' && F[k][1] !== 'date');
const val = v => v == null ? '' : String(v).replace('.', ',');
const field = (k, x) => {
  const [label, unit, ph = ''] = F[k], L = `<span>${label}</span>`;
  if (unit === 'date') return `<label>${L}<input type="date" id="x-${k}" value="${esc(x[k] || '')}"></label>`;
  if (typeof unit === 'object') return `<label>${L}<select id="x-${k}">${Object.entries(unit).map(([v, n]) => `<option value="${v}" ${x[k] === v ? 'selected' : ''}>${n}</option>`).join('')}</select></label>`;
  return `<label>${L}<span class="unit"><input id="x-${k}" inputmode="decimal" autocomplete="off" placeholder="${ph}" value="${esc(val(x[k]))}"><em id="u-${k}">${typeof unit === 'function' ? unit(x) : unit}</em></span></label>`;
};
export const fuelUnit = x => F.fuelPrice[1](x);

const S = wp => [
  { id: 'warn', title: 'Auffälligkeiten', brief: r => r.need ? null : r.items.length ? `${r.items.length} Hinweis${r.items.length > 1 ? 'e' : ''}` : 'keine',
    out: r => r.short ? '<p>Der letzte Abschnitt ist kürzer als fünf Tage. Für einen Vergleich ist das zu wenig.</p>' : r.items.length ? `<div class="warnbox">${warnings(r, wp).map(t => `<p>${esc(t)}</p>`).join('')}</div>` : `<p>Zwischen ${day(r.from)} und ${day(r.to)} liegt alles im üblichen Rahmen.</p>` },

  { id: 'pv', title: 'Das bringt deine PV', brief: r => r.need ? null : eur0(r.total),
    out: r => `${big(`${r.houseSaved == null ? 'Erfasster Nutzen' : 'Nutzen'} ${span(r.days)}`, eur0(r.total))}<dl>${row(`${esc(wp)}: gesparter Netzstrom`, eur(r.wpSaved))}${r.houseSaved != null ? row('Haushalt: gesparter Netzstrom', eur(r.houseSaved)) : ''}${row('Einspeisevergütung', r.hasFeed ? eur(r.feed) : 'kein Preis')}</dl>
      <p>PV-Strom in der Wärmepumpe lohnt sich gegenüber dem Einspeisen um <strong>${eur(r.wpNet)}</strong>: ${kwh(r.wpPv)} sparen ${eur(r.wpSaved)} Netzstrom, dafür entgehen dir ${eur(r.wpLost)} Vergütung.</p>${r.houseSaved == null ? small('Ohne PV-Ertrag fehlt hier der Anteil, den dein Haushalt direkt verbraucht. Trag den Ertrag beim Ablesen mit ein.') : ''}` },

  { id: 'tarif', title: wp === 'Wärmepumpe' ? 'Lohnt sich der Wärmepumpentarif?' : `Lohnt sich der eigene Tarif für ${esc(wp)}?`, brief: r => r.need ? null : r.diff >= 0 ? `spart ${eur0(r.diff)}` : `kostet ${eur0(-r.diff)} mehr`, fields: ['cmpPrice', 'cmpBase'], hint: 'Leer heißt: dein Haushaltstarif für alles. Oder trag ein Angebot ein, das du prüfen willst.',
    out: r => `${big(r.diff >= 0 ? 'Zwei Tarife sparen im Jahr' : 'Ein Tarif für alles wäre günstiger um', eur0(Math.abs(r.diff)))}<dl>${row('Jetzt, zwei Preise', eur0(r.now))}${row(`Ein Tarif zu ${num(r.price, 2)} ct und ${eur(r.base)} im Monat`, eur0(r.single))}</dl>
      ${r.breakEven != null ? `<p>${r.breakEven > 0 ? `Der eigene Tarif lohnt sich ab etwa <strong>${kwh(r.breakEven)}</strong> Netzstrom im Jahr. Deine Wärmepumpe liegt bei ${kwh(r.wpGrid)}.` : 'Der eigene Tarif lohnt sich ab der ersten Kilowattstunde.'}</p>` : '<p>Der Vergleichspreis ist nicht höher als dein Wärmepumpenpreis. Der eigene Tarif kann sich so nur über den Grundpreis lohnen.</p>'}${r.fullYear ? '' : small('Grundlage ist eine Hochrechnung aufs Jahr. Mit zwölf Monaten Daten wird sie genauer.')}` },

  { id: 'adv', title: 'Welcher Abschlag passt?', brief: r => r.need ? null : `${eur0(Math.ceil(r.fit))} im Monat`, fields: ['billStart'], hint: 'Das Datum steht auf deiner letzten Jahresabrechnung.',
    out: r => `${big('Passender Abschlag im Monat', eur0(Math.ceil(r.fit)))}<p>Das ist ein Zwölftel deiner erwarteten Stromkosten von ${eur0(r.yearly)} im Jahr.${r.current != null ? ` Du zahlst ${eur(r.current)}, ${Math.abs(r.current - r.fit) < 3 ? 'das passt.' : `also ${eur0(Math.abs(r.current - Math.ceil(r.fit)))} ${r.current > r.fit ? 'mehr als nötig.' : 'zu wenig.'}`}` : ''} Bucht dein Anbieter nur elfmal ab, sind es ${eur0(Math.ceil(r.fit11))}.</p>
      ${r.bill ? `<h3>Abrechnungsjahr bis ${day(r.bill.to)}</h3><dl>${row('Erwartete Kosten', eur0(r.bill.total))}${row('Schon gezahlt, anteilig', eur0(r.bill.paid))}${r.bill.keep != null ? row(r.bill.keep >= 0 ? 'Guthaben am Ende' : 'Nachzahlung am Ende', eur0(Math.abs(r.bill.keep)), 'sum') : ''}</dl>${r.bill.better != null ? `<p>Mit <strong>${eur0(Math.ceil(r.bill.better))}</strong> im Monat ab jetzt käme es auf null heraus.</p>` : ''}${r.bill.guessed > 1 ? small(`${num(r.bill.guessed)} Tage davon sind geschätzt, weil dort Ablesungen fehlen.`) : ''}` : ''}${r.billNote ? small(r.billNote) : ''}` },

  { id: 'year', title: 'Vergleich mit dem Vorjahr', brief: r => r.need ? null : `${esc(wp)} ${pct(r.now.wp / r.then.wp - 1)}`,
    out: r => { const y = t => new Date(t).getFullYear(), rows = [['wp', wp, 'var(--s2)'], ['houseGrid', 'Haushalt aus dem Netz', 'var(--s1)'], ...(r.now.pv != null && r.then.pv != null ? [['pv', 'PV-Ertrag', 'var(--s4)']] : []), ['gridOut', 'Einspeisung ins Netz', 'var(--s5)']], max = Math.max(...rows.flatMap(([k]) => [r.now[k], r.then[k]]), 1);
      const bar = (t, v, c) => `<div class="hb"><span>${t}</span><i style="width:${Math.max(0.5, v / max * 100)}%;background:${c}"></i><b>${num(v)}</b></div>`;
      return `${r.can.length > 1 ? `<div class="seg" role="group" aria-label="Zeitraum">${r.can.map(n => `<button data-do="cmp" data-n="${n}" aria-pressed="${n === r.n}">${n === 1 ? '1 Monat' : n + ' Monate'}</button>`).join('')}</div>` : ''}<p style="margin-top:12px">${day(r.from)} bis ${day(r.to)} und derselbe Zeitraum ein Jahr früher, in kWh.</p>${rows.map(([k, n, c]) => `<div class="hbs"><h3>${esc(n)} <span>${r.then[k] > 0 ? pct(r.now[k] / r.then[k] - 1) : ''}</span></h3>${bar(y(r.to) === y(r.from) ? y(r.to) : 'Jetzt', r.now[k], c)}${bar(y(r.to) === y(r.from) ? y(r.to) - 1 : 'Vorjahr', r.then[k], 'var(--past)')}</div>`).join('')}`; } },

  { id: 'cop', title: 'Arbeitszahl der Wärmepumpe', brief: r => r.need ? null : num(r.cop, 1), help: 'Trag beim Ablesen unter „Wärmemenge gesamt“ den Zählerstand aus dem Menü der Wärmepumpe ein.',
    out: r => `${big(r.full ? 'Jahresarbeitszahl' : `Arbeitszahl ${span(r.days)}`, num(r.cop, 1))}<p>Aus 1 kWh Strom wurden ${num(r.cop, 1)} kWh Wärme: ${kwh(r.wp)} Strom, ${kwh(r.heat)} Wärme.</p>${r.odd ? '<div class="warnbox"><p>Dieser Wert ist unplausibel. Zeigt deine Wärmepumpe die Wärme in MWh? Dann trag das Tausendfache ein, also kWh.</p></div>' : ''}
      ${small(`Zum Vergleich: In einer Feldmessung des Fraunhofer ISE in Bestandsgebäuden (2025) kamen Luft-Wärmepumpen im Mittel auf 3,4 und Erdwärmepumpen auf 4,3 im Jahr.${r.full ? '' : ' Im Winter ist der Wert niedriger, im Sommer höher. Vergleichbar wird er nach zwölf Monaten.'}`)}` },

  { id: 'fuel', title: 'Heizkosten gegen Gas oder Öl', brief: r => r.need ? null : r.diff >= 0 ? `spart ${eur0(r.diff)}` : `kostet ${eur0(-r.diff)} mehr`, fields: ['fuelKind', 'fuelPrice', 'fuelEff', 'fuelBase', 'jaz'], hint: 'Die geschätzte Arbeitszahl zählt nur, solange du keine Wärmemenge erfasst.',
    out: (r, x) => { const n = x.fuelKind === 'oil' ? 'Ölheizung' : 'Gasheizung'; return `${big(`Die Wärmepumpe ${r.diff >= 0 ? 'spart' : 'kostet mehr'} ${span(r.days)}`, eur0(Math.abs(r.diff)))}<dl>${row(`${esc(wp)}, ${num(r.wpCt, 1)} ct je kWh Wärme`, eur0(r.wp))}${row(`${n}, ${num(r.fuelCt, 1)} ct je kWh Wärme`, eur0(r.fuel))}</dl>${small(`Für ${kwh(r.heat)} Wärme${r.measured ? '' : ', geschätzt aus dem Strom'}.${r.lost > 0 ? ` PV-Strom ist mit der entgangenen Vergütung angesetzt (${eur0(r.lost)}).` : ''}${r.full ? '' : ' Der Zeitraum ist kürzer als ein Jahr, die Bilanz schwankt mit der Jahreszeit.'}`)}`; } },

  { id: 'weather', title: 'Verbrauch ohne Wettereinfluss', brief: r => r.need ? null : `${pct(r.perDegree)} je Grad`, temps: true,
    out: r => { const p = r.perDegree; return `${big('Strom je Grad Heizbedarf gegenüber dem Vorjahr', pct(p))}<p>${r.n} Heizmonate im Vergleich: Es war ${Math.abs(r.cold) < .02 ? 'etwa gleich kalt' : `${num(Math.abs(r.cold) * 100)} % ${r.cold > 0 ? 'kälter' : 'milder'}`}, die Wärmepumpe brauchte ${Math.abs(r.use) < .02 ? 'etwa gleich viel' : `${num(Math.abs(r.use) * 100)} % ${r.use > 0 ? 'mehr' : 'weniger'}`} Strom. ${Math.abs(p) <= .07 ? 'Das Wetter erklärt den Unterschied, an der Anlage hat sich nichts Wesentliches geändert.' : p > 0 ? 'Das Wetter allein erklärt das nicht. Prüf Heizkurve, Raumtemperatur und Filter.' : 'Die Anlage läuft sparsamer als im Vorjahr.'}</p>`; } },

  { id: 'base', title: 'Dauerverbrauch im Haushalt', brief: r => r.need ? null : r.cost != null ? `${eur0(r.cost)} im Jahr` : kwh(r.kwh), fields: ['watt'], hint: 'Lies die Watt-Anzeige an Z2 spät am Abend ab, wenn die PV nichts liefert und keine großen Geräte laufen.',
    out: r => `${big(`${num(r.watt)} W rund um die Uhr sind im Jahr`, r.cost != null ? eur0(r.cost) : kwh(r.kwh))}<p>${kwh(r.kwh)} laufen durch, egal ob jemand zu Hause ist.${r.share != null ? ` Das sind ${num(Math.min(1, r.share) * 100)} % deines Haushaltsstroms.` : ''}${r.per100 ? ` Jede 100 W weniger sparen bis zu ${eur0(r.per100)} im Jahr.` : ''}</p>${small('Gerechnet, als käme alles aus dem Netz. Was tagsüber die PV deckt, kostet weniger.')}` },

  { id: 'pay', title: 'Wann hat sich die PV bezahlt?', brief: r => r.need ? null : `nach ${years(r.years)}n`, fields: ['pvCost', 'pvStart', 'pvRun'], hint: 'Laufende Kosten sind zum Beispiel Versicherung, Zählermiete und Wartung.',
    out: r => `${big('Bezahlt nach', years(r.years) + 'n')}<p>Im Jahr bringt die Anlage ${eur0(r.yearly)} nach laufenden Kosten.${r.date ? ` Bei gleichem Nutzen ist sie im ${new Date(r.date).toLocaleDateString('de-DE', { month: 'long', year: 'numeric' })} abbezahlt.` : ''}</p>${r.back != null ? `<div class="meter" role="img" aria-label="${num(r.back / (r.years * r.yearly) * 100)} % sind zurück"><i style="width:${Math.min(100, r.back / (r.years * r.yearly) * 100)}%"></i></div><p>Etwa ${eur0(r.back)} sind schon zurück.</p>` : ''}${small(`${r.full ? 'Hochgerechnet aus deinen letzten zwölf Monaten' : 'Grob geschätzt aus wenigen Monaten und der typischen Sonne im Jahreslauf'}. Künftige Preise, Alterung der Module und Zinsen sind nicht berücksichtigt.`)}` },

  { id: 'bat', title: 'Würde sich ein Batteriespeicher lohnen?', brief: r => r.need ? null : r.years ? `frühestens nach ${years(r.years)}n` : r.yearly != null ? `höchstens ${eur0(r.yearly)} im Jahr` : `höchstens ${eur0(r.saving)}`, fields: ['batCap', 'batCost'], hint: 'Hast du schon einen Speicher, zeigt die Rechnung den Nutzen eines weiteren.',
    out: r => `${big(`Ersparnis ${span(r.days)}, höchstens`, eur0(r.saving))}<p>Er könnte bis zu ${kwh(r.kwh)} Überschuss in den Abend verschieben.${r.years ? ` Damit wäre er frühestens nach <strong>${years(r.years)}n</strong> bezahlt.` : r.full ? '' : ' Eine Aussage fürs Jahr gibt es nach zwölf Monaten.'}</p>${small(`${r.daily ? 'Du liest fast täglich ab, die Schätzung ist also brauchbar.' : 'Das ist eine Obergrenze. Zwischen deinen Ablesungen ist nicht jeden Tag genug Sonne und Bedarf da. Mit täglichen Ablesungen wird sie genauer.'} Verluste sind mit 10 % eingerechnet.`)}` },

  { id: 'grid', title: 'Rabatt auf Netzentgelte (§ 14a)', brief: r => r.need ? null : `Modul ${r.m2 > r.m1 ? 2 : 1}`, fields: ['netAP', 'mod1', 'mod2Extra'], hint: 'Such auf der Seite deines Netzbetreibers nach „Preisblatt Netzentgelte § 14a“ und nimm die Bruttowerte.',
    out: r => `${big('Günstiger für dich', `Modul ${r.m2 > r.m1 ? 2 : 1}`)}<dl>${row('Modul 1, fester Rabatt', `${eur0(r.m1)} im Jahr`)}${row('Modul 2, Arbeitspreis auf 40 %', `${eur0(r.m2)} im Jahr`)}</dl>${r.breakEven != null ? `<p>Modul 2 ist ab etwa ${kwh(r.breakEven)} Netzstrom im Jahr besser. Deine Wärmepumpe liegt bei ${kwh(r.wpGrid)}.</p>` : ''}${small(`Gilt für steuerbare Geräte wie Wärmepumpen, die beim Netzbetreiber nach § 14a angemeldet sind. Modul 2 setzt voraus, dass ihr Verbrauch getrennt gemessen wird. Ob deine Kaskade dafür anerkannt ist, sagt dir der Netzbetreiber.${r.fullYear ? '' : ' Die Strommenge ist aufs Jahr hochgerechnet.'}`)}` },
];

function tempFields(ivs, x) {
  const M = months(ivs, 26).filter(m => m.full).reverse(); if (!M.length) return '';
  return `<p><small>Durchschnittstemperatur des Monats an deinem Ort. Du findest sie in Wetterrückblicken, zum Beispiel beim Deutschen Wetterdienst.</small></p><div class="temps">${M.map(m => { const d = new Date(m.start), k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; return `<label><span>${monthName(m.start)}</span><span class="unit"><input id="tmp-${k}" data-temp="${k}" autocomplete="off" value="${esc(val(x.temps?.[k]))}"><em>°C</em></span></label>`; }).join('')}</div>`;
}

export function page(ctx) {
  const R = compute(ctx), { x, wp, ivs } = ctx;
  return `<section class="seal"><div class="in wideish"><h1>Analyse</h1><p class="when">Aus deinen Ablesungen, höchstens die letzten 12 Monate.</p><ul class="finds" id="a-finds">${finds(R, wp)}</ul></div></section>
    ${ctx.demo ? '<div class="sect" style="padding-bottom:0"><div class="note"><p><strong>Das sind Beispieldaten,</strong> auch die Angaben in den Feldern. Mit deiner ersten eigenen Ablesung verschwinden sie.</p></div></div>' : ''}${S(wp).map(s => `<section class="sect" id="a-${s.id}"><h2>${s.title}</h2><div id="o-${s.id}">${output(s, R, x)}</div>${s.fields || s.temps ? `<details class="inputs" ${R[s.id].need && s.id !== 'weather' ? 'open' : ''}><summary>${s.temps ? 'Temperaturen eintragen' : 'Angaben dazu'}</summary>${s.temps ? tempFields(ivs, x) || '<p>Dafür muss mindestens ein ganzer Monat erfasst sein.</p>' : `<div class="two">${s.fields.map(k => field(k, x)).join('')}</div><p style="margin-top:10px"><small>${s.hint}</small></p>`}</details>` : ''}</section>`).join('')}`;
}
const output = (s, R, x) => R[s.id].need ? need(R[s.id].need) + (s.help ? small(s.help) : '') + (R[s.id].need.includes('reis') && ['pv', 'tarif', 'adv', 'fuel', 'pay', 'bat'].includes(s.id) && !/Gas|Öl|Kauf/.test(R[s.id].need) ? '<a class="btn" href="#mehr" style="margin-bottom:14px">Preise eintragen</a>' : '') : s.out(R[s.id], x);
const finds = (R, wp) => S(wp).map(s => { const b = s.brief(R[s.id]); return `<li><button data-do="jump" data-k="${s.id}"><span>${s.title}</span><b ${b == null ? 'class="open"' : ''}>${b == null ? 'noch offen' : b}</b></button></li>`; }).join('');

// Nur Ergebnisse neu zeichnen, damit Eingabefelder ihren Fokus behalten
export function refresh(ctx) {
  const R = compute(ctx); document.querySelector('#a-finds').innerHTML = finds(R, ctx.wp);
  for (const s of S(ctx.wp)) document.querySelector('#o-' + s.id).innerHTML = output(s, R, ctx.x);
  const u = document.querySelector('#u-fuelPrice'); if (u) u.textContent = fuelUnit(ctx.x);
}
