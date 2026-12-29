import * as db from './db.js';
import * as C from './calc.js';
import { SLOTS } from './calc.js';
import { esc, num, kwh, flow, lcdRow, columns, legend, SERIES, monthName } from './draw.js';
import { importPhoto, rereadPhoto } from './photo.js';
import { assign, placeOf } from './label.js';
import { makeZip, readZip } from './zip.js';
import { anomalies } from './insight.js';
import { demoData, DEMO_VERSION, demoX } from './demo.js';
import * as A from './analysis.js';

export const VERSION = '1.4';
const $ = s => document.querySelector(s), view = $('#view'), dlg = $('#dlg');
const PREVIEW = !!window.claude || /(^|\.)claude(usercontent)?\.(ai|com)$/.test(location.hostname);
const IOS = /iP(hone|ad|od)/.test(navigator.userAgent), INSTALLED = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const eur = v => v == null ? '–' : v.toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
const day = t => new Date(t).toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' });
const short = t => new Date(t).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
const clock = t => new Date(t).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
const pad = n => String(n).padStart(2, '0');
const localISO = t => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const inp = v => v == null ? '' : String(v).replace('.', ',');
const plural = (n, a, b) => `${num(n)} ${Math.round(n) === 1 ? a : b}`;

let readings = [], tariffs = [], settings = { wp: 'Wärmepumpe', z1: '', z2: '', lastBackup: 0, x: {} };
let cmpMonths = 12;
let waiting = null, applyUpdate = null; // bereitliegende neue Version
let draft = null, edit = null, current = null, period = { mode: 'last', from: null, to: null };

/* ---------- Kleine Helfer für die Oberfläche ---------- */
let toastTimer;
function toast(text, action) {
  const t = $('#toast'); t.textContent = text; clearTimeout(toastTimer);
  if (action) { const b = document.createElement('button'); b.textContent = action.label; b.onclick = action.run; t.append(b); }
  t.classList.add('show'); if (!action) toastTimer = setTimeout(() => t.classList.remove('show'), 3800);
}
function openDialog(html, full) { dlg.className = full ? 'full' : ''; dlg.innerHTML = html; if (!dlg.open) dlg.showModal(); }
function ask(title, text, yes, danger) {
  return new Promise(ok => {
    openDialog(`<form method="dialog"><h2>${esc(title)}</h2><p>${esc(text)}</p><div class="row"><button class="${danger ? 'bad' : 'pri'}" value="ja">${esc(yes)}</button><button value="nein">Abbrechen</button></div></form>`);
    dlg.onclose = () => { dlg.onclose = null; ok(dlg.returnValue === 'ja'); }; dlg.returnValue = '';
  });
}
const fail = e => { console.error(e); toast(e?.name === 'QuotaExceededError' ? 'Der Speicher ist voll. Bitte Sicherung erstellen und alte Ablesungen löschen.' : e?.message || 'Das hat nicht geklappt.'); };
const go = h => { if (location.hash === '#' + h) render(); else location.hash = h; };

/* ---------- Übersicht ---------- */
function windowOf(p) {
  const first = readings[0], last = readings.at(-1);
  if (p.mode === 'all') return [first.t, last.t];
  if (p.mode === 'year') return [Math.max(first.t, last.t - 365 * C.DAY), last.t];
  if (p.mode === 'own') { const a = readings.find(r => r.id === p.from) || first, b = readings.find(r => r.id === p.to) || last; return a.t < b.t ? [a.t, b.t] : [b.t, a.t]; }
  const ivs = C.intervals(readings); return ivs.length ? [ivs.at(-1).start, ivs.at(-1).end] : [last.t, last.t];
}

// Die angefangene Ablesung: Was fehlt noch, und was kommt schon heraus?
const valid = v => v != null && !isNaN(v);
const missing = r => SLOTS.filter(s => !valid(r[s.key])).map(s => `${s.meter} ${s.reg}`);
const list = a => a.length > 1 ? `${a.slice(0, -1).join(', ')} und ${a.at(-1)}` : a[0];
const started = () => draft && (Object.keys(draft.photos).length || SLOTS.some(s => draft.v[s.key].trim())) ? toReading(draft) : null;
function draftNote(r) {
  const m = missing(r);
  return m.length ? `<div class="warnbox"><p><strong>Deine Ablesung ist noch nicht vollständig.</strong> Es fehlt ${list(m)}.</p><p><a class="btn" href="#ablesen">Ablesung ergänzen</a></p></div>`
    : `<div class="warnbox"><p><strong>Noch nicht gespeichert.</strong> Vergleiche die Zahlen mit deinen Fotos und speichere dann.</p><p><a class="btn" href="#ablesen">Prüfen und speichern</a></p></div>`;
}
function updateNote() { return waiting ? '<div class="note"><p><strong>Eine neue Version ist da.</strong> Deine Daten bleiben erhalten.</p><button data-do="update">Jetzt aktualisieren</button></div>' : ''; }
const topBox = h => h ? `<div class="sect" style="padding-bottom:0">${h}</div>` : '';

function pageOverview() {
  const dr = started();
  if (dr && !own().length && !missing(dr).length) { // erste Ablesung, noch ungespeichert: Ergebnis trotzdem zeigen
    const clash = C.zeroConflict(dr), d = clash ? null : C.sinceZero(dr, settings.sameStart);
    return `<div class="over"><section class="seal"><div class="in"><h1>Stromzähler</h1><p class="when">Seit Einbau der Zähler, Stand vom ${day(dr.t)}</p>${flow(d, dr, settings)}</div></section>
      <div class="rest">${topBox(updateNote() + draftNote(dr))}${firstOnly(dr, d, clash, true)}</div></div>`;
  }
  if (!readings.length) return pageEmpty(dr);
  const ivs = C.intervals(readings), [a, b] = windowOf(period), end = [...readings].reverse().find(r => r.t <= b);
  const s = C.windowSum(ivs, a, b), one = !s.days, clash = one && C.zeroConflict(end), d = one ? (clash || hasStart() ? null : C.sinceZero(end, settings.sameStart)) : C.derive(s);
  const demo = readings.some(r => r.demo) ? `<div class="note"><p><strong>Das sind Beispieldaten.</strong> Sie verschwinden, sobald du deine erste eigene Ablesung speicherst.</p><button class="link" data-do="demo-off">Beispiel jetzt entfernen</button></div>` : '';
  const seg = [['last', 'Zuletzt'], ['year', '12 Monate'], ['all', 'Gesamt'], ['own', 'Auswahl']];
  const pick = id => `<select id="p-${id}" aria-label="${id === 'from' ? 'Von' : 'Bis'}">${readings.map(r => `<option value="${esc(r.id)}" ${(id === 'from' ? a : b) === r.t ? 'selected' : ''}>${id === 'from' ? 'von' : 'bis'} ${short(r.t)}</option>`).join('')}</select>`;
  return `<div class="over"><section class="seal"><div class="in"><h1>Stromzähler</h1>
    <p class="when">${one ? `${hasStart() ? 'Startstand' : 'Seit Einbau der Zähler, Stand'} vom ${day(b)}` : `${day(a)} bis ${day(b)}, ${plural(s.days, 'Tag', 'Tage')}`}</p>
    ${readings.length > 1 ? `<div class="seg" role="group" aria-label="Zeitraum">${seg.map(([k, n]) => `<button data-do="period" data-v="${k}" aria-pressed="${period.mode === k}">${n}</button>`).join('')}</div>` : ''}
    ${period.mode === 'own' && readings.length > 1 ? `<div class="range">${pick('from')}${pick('to')}</div>` : ''}
    ${flow(d, end, settings)}</div></section>
    <div class="rest">${topBox(updateNote() + (dr ? draftNote(dr) : '') + demo)}${one ? firstOnly(end, d, clash) : results(ivs, d, a, b) + yearSection(ivs) + laterStart()}</div></div>`;
}

function pageEmpty(dr) {
  const hint = IOS && !INSTALLED && !PREVIEW ? `<div class="warnbox"><p><strong>Erst installieren, dann eintragen.</strong> Tippe in Safari auf „Teilen“ und „Zum Home-Bildschirm“. Die installierte App hat einen eigenen Speicher und übernimmt nichts, was du hier im Browser einträgst.</p></div>` : '';
  return `<div class="over"><section class="seal"><div class="in"><h1>Stromzähler</h1><p class="when">Z1 und Z2 ablesen, der Rest wird berechnet.</p>${flow(null, null, settings)}</div></section>
    <div class="rest">${topBox(updateNote() + (dr ? draftNote(dr) : ''))}<div class="sect">${hint}<h2>${dr ? 'So geht es weiter' : 'Noch keine Ablesung'}</h2><p>Fotografiere an beiden Zählern die Werte 1.8.0 und 2.8.0, jeweils mit dem Aufkleber Z1 oder Z2 im Bild. Die App liest die Zahlen aus und ordnet die Fotos zu, du prüfst sie und speicherst. Ergebnisse siehst du schon nach der ersten Ablesung.</p>
    <div class="row"><a class="btn pri" href="#ablesen">${dr ? 'Ablesung ergänzen' : 'Erste Ablesung eintragen'}</a><button data-do="demo-on">Beispiel ansehen</button></div></div></div></div>`;
}

// Eine einzige Ablesung: Die Zähler haben beim Einbau bei 0 begonnen, also ist ihr Stand der Verbrauch seitdem.
function firstOnly(r, d, clash, preview) {
  if (!preview && hasStart()) return `<div class="sect"><h2>Startstand gespeichert</h2><p>Ab ${day(r.t)} wird gerechnet. Mit der nächsten Ablesung erscheinen hier alle Ergebnisse.</p><a class="btn pri" href="#ablesen">Ablesung eintragen</a></div>`;
  if (clash) {
    const n = r.z1b - r.z2b, p = r.z2l - r.z1l;
    return `<div class="sect"><div class="warnbox"><p><strong>Diese Stände passen nicht zusammen.</strong> ${esc(clash)} Haben beide Zähler gleichzeitig bei 0 begonnen, geht das nicht.</p><p>Meist ist eine Zahl falsch gelesen oder zwei Fotos sind vertauscht. Hatte ein Zähler beim Einbau schon einen Stand, trag ihn ${preview ? 'nach dem Speichern' : 'unten'} ein.</p>${preview ? '' : '<p><button data-do="fix">Ablesung prüfen</button></p>'}</div>
      <h2>Was trotzdem feststeht</h2><dl>${row('Netzbezug gesamt', kwh(r.z1b))}${row('Einspeisung ins Netz', kwh(r.z1l))}${row('Haushalt aus dem Netz', kwh(r.z2b))}${n >= 0 ? row(`${esc(settings.wp)} aus dem Netz`, kwh(n)) : ''}${p >= 0 ? row(`${esc(settings.wp)} aus PV`, kwh(p)) : ''}${row('Differenz Z1', diffText(r.z1b - r.z1l))}${row('Differenz Z2', diffText(r.z2b - r.z2l))}</dl><p><small>Direkt von den Zählern, also seit deren Einbau.</small></p></div>${preview ? '' : `<div class="sect">${startForm(true)}</div>`}`;
  }
  const t = [...tariffs].sort((a, b) => b.from.localeCompare(a.from)).find(x => C.dayStart(x.from) <= r.t) || tariffs[0];
  const h = t && d.houseGrid * (t.house ?? 0) / 100, w = t && d.wpGrid * (t.wp ?? t.house ?? 0) / 100;
  return `<div class="sect"><h2>${esc(settings.wp)}</h2><p class="figure"><b>${num(d.wp)}</b> kWh</p>${splitBar(d)}
      <p>Davon ${kwh(d.wpGrid)} aus dem Netz und ${kwh(d.wpPv)} aus PV.${d.cop != null ? ` Arbeitszahl ${num(d.cop, 1)}.` : ''}</p>
      <p><small>Gerechnet ab 0 kWh, also ab dem Einbau der Zähler. Mit der nächsten Ablesung siehst du auch einzelne Zeiträume.</small></p></div>
    <div class="sect"><h2>Kosten</h2>${t ? `<dl>${row('Haushalt aus dem Netz', eur(h))}${row(`${esc(settings.wp)} aus dem Netz`, eur(w))}${row('Strom ohne Grundpreis', eur(h + w), 'sum')}${t.feed != null ? row('Einspeisevergütung (extra)', eur(d.gridOut * t.feed / 100)) : ''}</dl><p><small>Mit dem Preis ab ${day(C.dayStart(t.from))}. Grundpreis und Abschlag rechnet die App mit, sobald sie das Einbaudatum kennt.</small></p>` : `<p>Trag deine Strompreise ein, dann rechnet die App die Kosten dazu.</p><a class="btn" href="#mehr">Preise eintragen</a>`}</div>
    ${meterSection(d)}
    ${houseSection(d)}
    ${preview ? '' : `<div class="sect"><h2>Mehr mit dem Einbaudatum</h2><p>Damit kommen Verbrauch je Tag und Monat, volle Kosten, die Jahresprognose und die Analyse dazu.</p>${startForm()}</div>`}`;
}
function startForm(open) {
  const r = readings[0], extra = r.pv != null || r.heat != null;
  return `<form id="zero" class="stack"><label><span>Einbaudatum der Zähler</span><input type="date" id="zero-date" max="${localISO(r.t - C.DAY).slice(0, 10)}" required></label>
    ${extra ? `<label class="check"><input type="checkbox" id="zero-same" ${settings.sameStart ? 'checked' : ''}><span>${[r.pv != null && 'PV-Ertrag', r.heat != null && 'Wärmemenge'].filter(Boolean).join(' und ')} ${r.pv != null && r.heat != null ? 'zählen' : 'zählt'} auch erst seit diesem Tag</span></label>` : ''}
    <details ${open ? 'open' : ''}><summary>Zähler begannen nicht bei 0</summary><div class="two">${SLOTS.map(x => `<label><span>${x.meter} ${x.reg}</span><span class="unit"><input id="zero-${x.key}" inputmode="decimal" autocomplete="off" placeholder="0"><em>kWh</em></span></label>`).join('')}</div><p><small>Die Anfangsstände stehen im Einbauprotokoll deines Netzbetreibers oder Elektrikers.</small></p></details>
    <div><button>Ab Einbau rechnen</button></div></form>`;
}
// Auch später lässt sich der Einbau noch als Startpunkt nachtragen
const hasStart = () => !readings.length || readings[0].note === START || SLOTS.every(x => readings[0][x.key] === 0);
const START = 'Zählereinbau';
const laterStart = () => isDemo() || hasStart() ? '' : `<div class="sect"><details><summary>Ab Einbau der Zähler rechnen</summary><p>Mit dem Einbaudatum zählt auch der Verbrauch vor deiner ersten Ablesung mit.</p>${startForm()}</details></div>`;

const row = (k, v, c = '') => `<div class="${c}"><dt>${k}</dt><dd>${v}</dd></div>`;
function splitBar(d) {
  if (!(d.wp > 0)) return '';
  const p = [['wpGrid', d.wpGrid], ['wpPv', d.wpPv]].filter(x => x[1] > 0);
  return `<div class="split" role="img" aria-label="${num(100 * d.wpGrid / d.wp)} % aus dem Netz, ${num(100 * d.wpPv / d.wp)} % aus PV">${p.map(([k, v]) => `<i style="flex:${v} 1 0;background:${SERIES[k].c}">${v / d.wp > 0.12 ? num(100 * v / d.wp) + ' %' : ''}</i>`).join('')}</div>${legend(['wpGrid', 'wpPv'], settings)}`;
}
function costRows(c) {
  const verdict = c.hasAdvance ? `<p class="verdict">${c.balance >= 0 ? 'Guthaben' : 'Nachzahlung'} für diesen Zeitraum<b>${eur(Math.abs(c.balance))}</b></p>` : '';
  return `${verdict}<dl>${row('Haushalt aus dem Netz', eur(c.house))}${row(`${esc(settings.wp)} aus dem Netz`, eur(c.wp))}${row('Grundpreise', eur(c.base))}${row('Stromkosten', eur(c.total), 'sum')}
    ${c.hasAdvance ? row('Abschläge, anteilig nach Tagen', eur(c.advance)) : ''}${c.hasFeed ? row('Einspeisevergütung (extra)', eur(c.feed)) : ''}</dl>
    ${c.missingDays > 0.5 ? `<p><small>Für ${plural(c.missingDays, 'Tag', 'Tage')} ist kein Preis hinterlegt. Diese Tage fehlen in den Kosten.</small></p>` : ''}`;
}
// Bezug und Einspeisung je Zähler gegeneinander gerechnet
const diffText = n => Math.round(n) === 0 ? 'ausgeglichen' : `${kwh(Math.abs(n))} mehr ${n > 0 ? 'Bezug' : 'Einspeisung'}`;
function meterSection(d) {
  const one = (m, extra, a, b, n) => `<h3 style="margin:16px 0 4px">${m} ${esc(extra)}</h3><dl>${row('Bezug (1.8.0)', kwh(a))}${row('Einspeisung (2.8.0)', kwh(b))}${row('Differenz', diffText(n), 'sum')}</dl>`;
  return `<div class="sect"><h2>Differenz je Zähler</h2>${one('Z1', settings.z1 || 'am Netz', d.gridIn, d.gridOut, d.net1)}${one('Z2', settings.z2 || 'Haushalt', d.z2In, d.z2Out, d.net2)}
      <p><small>Dient zum Vergleich. Abgerechnet werden Bezug und Einspeisung getrennt, jeweils mit eigenem Preis.</small></p></div>`;
}
function houseSection(d) {
  return `<div class="sect"><h2>${d.pv != null ? 'Haushalt und PV' : 'Haushalt und Netz'}</h2><dl>
      ${row('Netzbezug gesamt', kwh(d.gridIn))}${row('Einspeisung ins Netz', kwh(d.gridOut))}${row('Haushalt aus dem Netz', kwh(d.houseGrid))}
      ${d.pv != null ? row('Haushalt aus PV', kwh(d.housePv)) + row('Haushalt gesamt', kwh(d.house), 'sum') + row('PV-Ertrag', kwh(d.pv)) + row('Selbst verbraucht', `${kwh(d.self)}${d.selfRate != null ? `, ${num(100 * d.selfRate)} %` : ''}`) + (d.autarky != null ? row('Autarkie', `${num(100 * d.autarky)} %`) : '') : ''}</dl>
      ${d.pv == null ? '<p><small>Trägst du beim Ablesen auch den Gesamtertrag deiner PV-Anlage ein, kommen Eigenverbrauch, Autarkie und der gesamte Haushaltsverbrauch dazu.</small></p>' : ''}</div>`;
}
function results(ivs, d, a, b) {
  const c = C.costs(ivs, tariffs, a, b);
  const odd = d.wpGrid < 0 || d.wpPv < 0 ? `<div class="warnbox"><p>Ein Anteil ist negativ. Das kann bei dieser Schaltung nicht sein. Prüfe im Archiv, ob Z1 und Z2 vertauscht sind.</p></div>` : '';
  const w = A.warnings(anomalies(ivs), settings.wp), note = w.length ? `<div class="warnbox">${w.map(x => `<p>${esc(x)}</p>`).join('')}<p><a href="#analyse">Zur Analyse</a></p></div>` : '';
  return `<div class="sect">${odd}${note}<h2>${esc(settings.wp)}</h2><p class="figure"><b>${num(d.wp)}</b> kWh</p>${splitBar(d)}
      <p>Im Schnitt ${num(d.wp / d.days, 1)} kWh am Tag, davon ${num(d.wpGrid / d.days, 1)} kWh aus dem Netz.${d.cop != null ? ` Arbeitszahl ${num(d.cop, 1)}.` : ''}</p></div>
    <div class="sect"><h2>Kosten</h2>${tariffs.length ? costRows(c) : `<p>Trag deine Strompreise ein, dann rechnet die App Kosten, Vergütung und den Vergleich mit deinem Abschlag aus.</p><a class="btn" href="#mehr">Preise eintragen</a>`}</div>
    ${meterSection(d)}
    ${houseSection(d)}`;
}

function yearSection(ivs) {
  const m = C.months(ivs), f = C.forecast(ivs, tariffs), keys = ['houseGrid', 'wpGrid', 'wpPv', ...(m.some(x => x.housePv != null) ? ['housePv'] : [])];
  const cell = v => v == null ? '–' : num(v);
  return `<div class="sect"><h2>Verbrauch je Monat</h2>${legend(keys, settings)}<div class="chart" id="ch-use"></div>
      <h3 style="margin-top:18px">Einspeisung ins Netz je Monat</h3><div class="chart" id="ch-feed"></div>
      <p><small>In kWh, bis zu 12 Monate. Zwischen zwei Ablesungen wird gleichmäßig auf die Tage verteilt. Genauer wird es, wenn du am Monatsanfang abliest.</small></p>
      <details><summary>Als Tabelle</summary><div class="scroll"><table><thead><tr><th>Monat</th>${[...keys, 'gridOut'].map(k => `<th>${esc(SERIES[k].name(settings))}</th>`).join('')}</tr></thead><tbody>${m.map(x => `<tr><td>${monthName(x.start)}${x.full ? '' : ' *'}</td>${[...keys, 'gridOut'].map(k => `<td>${cell(x[k])}</td>`).join('')}</tr>`).join('')}</tbody></table></div>${m.some(x => !x.full) ? '<small>* Monat nicht vollständig erfasst</small>' : ''}</details></div>
    <div class="sect"><h2>Aufs Jahr gerechnet</h2>${!f?.ready ? `<p>${f?.summer ? 'Aus Sommerdaten allein lässt sich der Heizstrom fürs Jahr nicht schätzen. Ab Herbst geht es.' : 'Dafür braucht die App mindestens drei Wochen zwischen erster und letzter Ablesung.'}</p>` : `
      ${f.balance != null ? `<p class="verdict">${f.balance >= 0 ? 'Voraussichtliches Guthaben' : 'Voraussichtliche Nachzahlung'}<b>${eur(Math.abs(Math.round(f.balance)))}</b></p>` : ''}
      <dl>${row('Haushalt aus dem Netz', kwh(f.houseGrid))}${row(`${esc(settings.wp)} aus dem Netz`, kwh(f.wpGrid))}${f.cost != null ? row('Stromkosten im Jahr', eur(Math.round(f.cost)), 'sum') : ''}${f.advance != null ? row('Abschläge im Jahr', eur(f.advance)) : ''}</dl>
      <p><small>${f.fullYear ? 'Grundlage sind deine letzten 12 Monate und dein aktueller Preis.' : `Grobe Schätzung aus ${plural(f.days, 'Tag', 'Tagen')}: ${esc(settings.wp)} nach dem üblichen Heizbedarf der Monate, Haushalt gleichmäßig. Mit PV fällt der Netzbezug im Sommer niedriger aus als im Winter. Verlässlich wird der Wert nach einem Jahr.`}</small></p>`}</div>`;
}

const obs = new ResizeObserver(() => drawCharts());
function drawCharts() {
  const A = $('#ch-use'), B = $('#ch-feed'); if (!A) return;
  const m = C.months(C.intervals(readings)), keys = ['houseGrid', 'wpGrid', 'wpPv', ...(m.some(x => x.housePv != null) ? ['housePv'] : [])];
  for (const [el, k, h] of [[A, keys, 220], [B, ['gridOut'], 150]]) {
    if (!el.clientWidth || el.dataset.w === String(el.clientWidth)) continue;
    el.dataset.w = el.clientWidth; el.innerHTML = columns(el.clientWidth, m, k, settings, h);
    const tip = document.createElement('div'); tip.className = 'tip'; tip.hidden = true; el.append(tip);
    const show = g => {
      const x = m[g.dataset.i]; tip.replaceChildren();
      const t = document.createElement('strong'); t.textContent = monthName(x.start) + (x.full ? '' : ', unvollständig'); tip.append(t);
      [...k].reverse().forEach(s => { const r = document.createElement('div'), i = document.createElement('i'), b = document.createElement('b'), n = document.createElement('span'); i.style.background = SERIES[s].c; b.textContent = kwh(x[s]); n.textContent = k.length > 1 ? SERIES[s].name(settings) : ''; r.append(i, b, n); tip.append(r); });
      tip.hidden = false; const box = g.getBoundingClientRect(), o = el.getBoundingClientRect(), c = box.left - o.left + box.width / 2;
      tip.style.left = Math.max(0, Math.min(o.width - 284, c < o.width / 2 ? c + 22 : c - 306)) + 'px';
    };
    el.querySelectorAll('.col').forEach(g => { g.onpointerenter = g.onfocus = () => show(g); g.onpointerleave = g.onblur = () => { tip.hidden = true; }; });
  }
}

/* ---------- Ablesen und Bearbeiten ---------- */
const newForm = () => ({ id: uid(), t: null, auto: true, v: { z1b: '', z1l: '', z2b: '', z2l: '' }, pv: '', heat: '', note: '', reset: false, photos: {} });
const form = () => location.hash === '#bearbeiten' && edit ? edit : (draft ||= newForm());
let saveTimer;
function keepDraft() { if (form() === edit) return; clearTimeout(saveTimer); saveTimer = setTimeout(() => db.put('kv', 'draft', draft).catch(fail), 400); }
const stamp = f => f.t ?? Date.now();
function toReading(f) {
  const r = { id: f.id, t: stamp(f), note: f.note.trim(), reset: f.reset, pv: C.parseNum(f.pv), heat: C.parseNum(f.heat) };
  for (const s of SLOTS) r[s.key] = C.parseNum(f.v[s.key]);
  return r;
}
const own = () => readings.filter(r => !r.demo);

function pageForm() {
  const f = form(), isEdit = f === edit;
  return `<div class="head">${isEdit ? '<a class="back" href="#ablesung">Zurück</a>' : ''}<h1>${isEdit ? 'Ablesung bearbeiten' : 'Neue Ablesung'}</h1></div>
  <div class="pad" style="max-width:760px;margin:auto">
    <p>Vier Fotos, am besten direkt nacheinander: Z1 und Z2, jeweils 1.8.0 und 2.8.0. Nimm den Aufkleber Z1 oder Z2 mit aufs Bild, dann ordnet die App jedes Foto selbst zu.</p>
    <input type="file" id="multi" accept="image/*" multiple><label for="multi" class="btn wide">Alle 4 Fotos auf einmal wählen</label><p class="hint" id="f-read" role="status" style="margin-top:8px"></p><div id="f-top"></div>
    <div class="slots">${SLOTS.map(s => `<section class="slot" id="slot-${s.key}"></section>`).join('')}</div>
    <div class="stack">
      <label><span>Zeitpunkt</span><input type="datetime-local" id="f-t" value="${localISO(stamp(f))}"><small id="f-when"></small></label>
      <label><span>PV-Ertrag gesamt (optional)</span><span class="unit"><input id="f-pv" inputmode="decimal" autocomplete="off" value="${esc(f.pv)}" placeholder="Gesamtstand vom Wechselrichter"><em>kWh</em></span></label>
      <label><span>Wärmemenge gesamt (optional)</span><span class="unit"><input id="f-heat" inputmode="decimal" autocomplete="off" value="${esc(f.heat ?? '')}" placeholder="Zählerstand der Wärmepumpe"><em>kWh</em></span></label>
      <label><span>Notiz (optional)</span><input id="f-note" maxlength="200" autocomplete="off" value="${esc(f.note)}"></label>
      <label class="check"><input type="checkbox" id="f-reset" ${f.reset ? 'checked' : ''}><span>Neuer Startstand nach einem Zählerwechsel. Die Rechnung beginnt ab hier neu.</span></label>
    </div>
    <div id="f-check" style="margin-top:14px" aria-live="polite"></div>
    <div class="savebar"><button class="pri wide" data-do="save">Geprüft, speichern</button></div>
    <div class="row" style="padding:4px 0 24px">${isEdit ? '' : '<button class="link bad" data-do="discard">Eingaben verwerfen</button>'}</div>
  </div>`;
}
const busy = {}; let reading = 0;
const nameOf = k => { const s = SLOTS.find(x => x.key === k); return `${s.meter} ${s.reg}`; };
// Woher kommt die Zuordnung dieses Fotos? Bei Zweifeln mit einem Knopf zum Umsortieren.
function placeHint(key, p) {
  if (!p.seen || p.manual) return '';
  const s = SLOTS.find(x => x.key === key), { meter, reg } = p.seen, other = s.reg === '1.8.0' ? '2.8.0' : '1.8.0';
  const move = to => `<button class="link" data-do="move" data-k="${key}" data-to="${to}">${form().photos[to] ? 'Mit' : 'Nach'} ${nameOf(to)} ${form().photos[to] ? 'tauschen' : 'verschieben'}</button>`;
  if ((meter && meter !== s.meter) || (reg && reg !== s.reg)) { const to = placeOf(meter || s.meter, reg || s.reg); return `<p class="hint w">Auf dem Foto steht ${[meter, reg].filter(Boolean).join(' und ')}.</p><div>${move(to)}</div>`; }
  if (meter && reg) return `<p class="hint">${meter} und ${reg} auf dem Foto erkannt.</p>`;
  const twin = form().photos[placeOf(s.meter, other)]?.seen;
  if (meter && twin?.meter === meter && twin.reg === other) return `<p class="hint">${meter} erkannt. Das andere Foto zeigt ${other}, also gehört dieses zu ${s.reg}.</p>`;
  if (meter) return `<p class="hint w">${meter} erkannt, 1.8.0 oder 2.8.0 aber nicht lesbar. Bitte prüfen.</p><div>${move(placeOf(s.meter, other))}</div>`;
  return `<p class="hint w">${reg ? `${reg} erkannt, der` : 'Der'} Aufkleber Z1 oder Z2 ist nicht lesbar. Bitte prüfen.</p><div>${move(placeOf(s.meter === 'Z1' ? 'Z2' : 'Z1', s.reg))}</div>`;
}
function swapPhotos(a, b) {
  const f = form(); [f.photos[a], f.photos[b]] = [f.photos[b], f.photos[a]]; [f.v[a], f.v[b]] = [f.v[b], f.v[a]];
  for (const k of [a, b]) if (!f.photos[k]) delete f.photos[k];
  if (f.photos[b]) f.photos[b].manual = true; // von Hand zugeordnet, nicht mehr nachfragen
}
function paintSlot(key) {
  const el = $('#slot-' + key); if (!el) return;
  const s = SLOTS.find(x => x.key === key), f = form(), p = f.photos[key], active = document.activeElement?.id === 'v-' + key;
  if (active && !busy[key] && el.querySelector('input')) el.querySelector('input').blur();
  let hint = '';
  if (p) hint = !p.read ? '<p class="hint w">Zahl nicht erkannt. Tippe auf das Bild und stell den Ausschnitt ein, oder trag den Wert ein.</p>' : p.read.sure ? '<p class="hint">Zahl automatisch gelesen. Bitte mit dem Bild vergleichen.</p>' : '<p class="hint w">Zahl unsicher gelesen. Bitte genau vergleichen.</p>';
  if (p) hint = placeHint(key, p) + hint;
  el.innerHTML = `<header><b>${s.meter}</b><span>${s.reg} ${s.name}</span></header>
    ${busy[key] ? '<div class="shot busy">Zählerstand wird gelesen …</div>' : p ? `<button class="shot" data-do="photo" data-k="${key}" aria-label="Foto ${s.meter} ${s.reg} öffnen und Ausschnitt einstellen"><img alt="" src="${esc(p.crop || urlOf(p))}"></button>` : ''}
    <div class="body"><span class="unit"><input id="v-${key}" data-k="${key}" inputmode="decimal" autocomplete="off" aria-label="Zählerstand ${s.meter} ${s.reg} ${s.name}" placeholder="Zählerstand" value="${esc(f.v[key])}"><em>kWh</em></span>${hint}
    <div><input type="file" id="p-${key}" data-k="${key}" class="one" accept="image/*"><label for="p-${key}" class="btn wide">${p ? 'Anderes Foto' : 'Foto aufnehmen oder wählen'}</label></div></div>`;
}
const urls = new WeakMap();
function urlOf(p) { if (!urls.has(p)) urls.set(p, URL.createObjectURL(new Blob([p.bytes], { type: p.type }))); return urls.get(p); }

function paintCheck() {
  const el = $('#f-check'); if (!el) return;
  const shots = Object.values(form().photos), when = $('#f-when');
  when.textContent = !form().auto || !shots.length ? '' : shots.some(p => p.taken) ? 'Aus dem Foto übernommen.' : 'Im Foto steht keine Aufnahmezeit. Bitte prüfen, ob der Zeitpunkt stimmt.';
  const f = form(), r = toReading(f), base = own(), out = [];
  const warn = C.check(r, base).map(w => w.text);
  if (warn.length) out.push(`<div class="warnbox">${warn.map(w => `<p>${esc(w)}</p>`).join('')}</div>`);
  const prev = r.reset ? null : base.filter(x => x.t < r.t && x.id !== r.id).at(-1), clash = !prev && !warn.length ? C.zeroConflict(r) : null, m = missing(r), rows = [];
  if (!warn.length) { // so viel rechnen, wie die bisherigen Zahlen hergeben
    const v = k => valid(r[k]) ? r[k] - (prev ? prev[k] : 0) : null, two = (a, b) => v(a) != null && v(b) != null && v(a) - v(b) >= -C.TOLERANCE ? Math.max(0, v(a) - v(b)) : null, add = (n, x, c) => x != null && rows.push(row(n, kwh(x), c));
    const net = two('z1b', 'z2b'), pv = two('z2l', 'z1l');
    if (net != null && pv != null) add(esc(settings.wp), net + pv, 'sum');
    add(`${esc(settings.wp)} aus dem Netz`, net); add(`${esc(settings.wp)} aus PV`, pv); add('Haushalt aus dem Netz', v('z2b')); add('Netzbezug gesamt', v('z1b')); add('Einspeisung ins Netz', v('z1l'));
    for (const m of ['z1', 'z2']) if (v(m + 'b') != null && v(m + 'l') != null) rows.push(row(`Differenz ${m.toUpperCase()}`, diffText(v(m + 'b') - v(m + 'l'))));
  }
  if (clash) {
    const swap = !m.length && !C.zeroConflict({ z1b: r.z2b, z1l: r.z2l, z2b: r.z1b, z2l: r.z1l });
    out.push(`<div class="warnbox"><p>${esc(clash)} Haben beide Zähler gleichzeitig bei 0 begonnen, geht das nicht. Bitte vergleiche die Zahlen mit den Fotos.</p>${swap ? '<p>Mit vertauschten Zählern würde es passen.</p><p><button data-do="swap">Z1 und Z2 tauschen</button></p>' : ''}</div>`);
  }
  const top = $('#f-top');
  if (top) top.innerHTML = !rows.length && !out.length ? '' : `<div class="note"><h3 style="margin:0 0 4px">${prev ? `Seit ${day(prev.t)}` : 'Ergebnis seit Einbau der Zähler'}</h3>${rows.length ? `<dl>${rows.join('')}</dl>` : ''}<p style="margin-top:10px">${warn.length || clash ? '<strong>Etwas passt noch nicht.</strong> Der Hinweis steht unten über „Geprüft, speichern“.' : m.length ? `<strong>Es fehlt noch ${list(m)}.</strong> Danach ist das Ergebnis vollständig.` : f === edit ? 'Änderungen gelten erst nach dem Speichern.' : '<strong>Noch nicht gespeichert.</strong> Zahlen mit den Fotos vergleichen, dann unten auf „Geprüft, speichern“ tippen.'}</p></div>`;
  el.innerHTML = out.join('');
}

// chosen: Platz, an dem das Foto aufgenommen wurde. Ohne ihn sucht die App für alle Fotos den Platz.
async function takePhotos(files, chosen) {
  const f = form(), here = () => form() === f, say = t => { const el = $('#f-read'); if (el && here()) el.textContent = t; }, got = [];
  reading++; if (chosen) { busy[chosen] = true; paintSlot(chosen); }
  for (const [i, file] of files.entries()) {
    if (!chosen) say(files.length > 1 ? `Foto ${i + 1} von ${files.length} wird gelesen …` : 'Foto wird gelesen …');
    try { got.push(await importPhoto(file)); } catch (e) { fail(e); }
  }
  const full = SLOTS.map(s => s.key).filter(k => f.photos[k]), times = got.map(p => p.taken).filter(Boolean), now = times.length ? Math.max(...times) : stamp(f);
  const prev = f.reset ? null : own().filter(r => r.t < now && r.id !== f.id).at(-1), said = [];
  let to;
  if (chosen) {
    const p = got[0], s = SLOTS.find(x => x.key === chosen), at = p?.seen && placeOf(p.seen.meter || s.meter, p.seen.reg || s.reg);
    to = [at && at !== chosen && !f.photos[at] ? at : chosen];
    if (p && to[0] !== chosen) said.push(`Auf dem Foto steht ${nameOf(at)}. Es liegt jetzt dort.`);
  } else to = assign(got.map(p => ({ seen: p.seen, value: p.read?.value, sure: p.read?.sure })), { occupied: got.length > 4 - full.length ? [] : full, prev, now });
  got.forEach((p, i) => {
    const k = to[i];
    if (!k) { const x = p.seen || {}; said.push(x.meter && x.reg ? `${x.meter} ${x.reg} ist doppelt dabei. Ein Foto wurde ausgelassen.` : 'Ein Foto ließ sich nicht zuordnen und wurde ausgelassen.'); return; }
    f.photos[k] = p; f.v[k] = p.read ? String(p.read.value) : '';
  });
  if (f.auto) { const all = Object.values(f.photos).map(x => x.taken).filter(Boolean); if (all.length) { f.t = Math.max(...all); const i = $('#f-t'); if (i && here()) i.value = localISO(f.t); } }
  reading--; if (chosen) busy[chosen] = false;
  if (!chosen) say(got.length ? said.join(' ') || 'Fertig gelesen.' : '');
  if (here()) { SLOTS.forEach(s => paintSlot(s.key)); paintCheck(); }
  if (said.length) toast(said.join(' ')); keepDraft();
}

async function save() {
  const f = form(), isEdit = f === edit, r = toReading(f);
  const bad = SLOTS.find(s => r[s.key] == null || isNaN(r[s.key]));
  if (reading) return toast('Einen Moment, die Fotos werden noch gelesen.');
  if (bad) { toast(`${bad.meter} ${bad.reg}: Bitte einen Zählerstand eintragen.`); $('#v-' + bad.key)?.focus(); return; }
  if (isNaN(r.pv)) { toast('Der PV-Ertrag ist keine gültige Zahl.'); $('#f-pv')?.focus(); return; }
  if (isNaN(r.heat)) { toast('Die Wärmemenge ist keine gültige Zahl.'); $('#f-heat')?.focus(); return; }
  const warn = C.check(r, own());
  if (warn.length && !await ask('Trotzdem speichern?', warn.map(w => w.text).join(' '), 'Trotzdem speichern')) return;
  const ops = [['readings', r.id, r]];
  for (const s of SLOTS) { const p = f.photos[s.key]; ops.push(['photos', `${r.id}:${s.key}`, p ? { bytes: p.bytes, type: p.type, crop: p.crop, quad: p.quad, read: p.read } : undefined]); }
  if (!isEdit) { ops.push(['kv', 'draft', undefined]); clearTimeout(saveTimer); ops.push(...demoOff()); }
  await db.write(ops);
  if (!isEdit) navigator.storage?.persist?.().catch(() => {});
  if (isEdit) edit = null; else draft = null;
  await load(); current = r.id; period = { mode: 'last' };
  toast('Gespeichert'); go(isEdit ? 'ablesung' : 'uebersicht');
}
const demoOff = () => [...readings.filter(r => r.demo).map(r => ['readings', r.id, undefined]), ...tariffs.filter(t => t.demo).map(t => ['tariffs', t.id, undefined])];

/* Foto-Dialog: Ausschnitt mit vier Griffen einstellen, Foto umsortieren oder entfernen */
async function photoDialog(key) {
  const f = form(); let p = f.photos[key], q = (p.quad || [[.2, .42], [.8, .42], [.8, .56], [.2, .56]]).map(c => c.slice()), dirty = !p.quad;
  const s = SLOTS.find(x => x.key === key);
  openDialog(`<h2 style="margin:0">${s.meter} ${s.reg} ${s.name}</h2><p>Zieh die vier Punkte genau auf die Ecken des Displays.</p>
    <div class="edit"><div class="pic"><img alt="Foto" src="${urlOf(p)}"><svg viewBox="0 0 100 100" preserveAspectRatio="none"><polygon/></svg>${[0, 1, 2, 3].map(i => `<button class="grip" data-i="${i}" aria-label="Ecke ${['oben links', 'oben rechts', 'unten rechts', 'unten links'][i]}, mit Pfeiltasten verschieben"></button>`).join('')}</div></div>
    <div class="result" id="pd-res"></div>
    <div class="row"><button class="pri" id="pd-read">Neu lesen</button><button id="pd-ok">Fertig</button></div>
    <div class="row"><label style="flex:1 1 200px"><span>Gehört zu</span><select id="pd-move">${SLOTS.map(x => `<option value="${x.key}" ${x.key === key ? 'selected' : ''}>${x.meter} ${x.reg} ${x.name}</option>`).join('')}</select></label><button class="link bad" id="pd-del" style="align-self:end">Foto entfernen</button></div>`, true);
  const pic = $('.pic'), box = $('.edit'), img = pic.querySelector('img');
  const place = () => { dlg.querySelector('polygon').setAttribute('points', q.map(c => c.map(v => v * 100).join()).join(' ')); dlg.querySelectorAll('.grip').forEach((g, i) => { g.style.left = q[i][0] * 100 + '%'; g.style.top = q[i][1] * 100 + '%'; }); };
  // Auf das Display zoomen, damit sich die Ecken mit dem Finger treffen lassen
  const fit = () => {
    const W = box.clientWidth, H = box.clientHeight, iw = img.naturalWidth, ih = img.naturalHeight; if (!iw) return;
    const xs = q.map(c => c[0] * iw), ys = q.map(c => c[1] * ih), w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
    const z = Math.max(Math.min(W / iw, H / ih), Math.min((W - 70) / w, (H - 70) / h)), cx = (Math.max(...xs) + Math.min(...xs)) / 2, cy = (Math.max(...ys) + Math.min(...ys)) / 2;
    const clampPos = (c, size, full) => full <= size ? (size - full) / 2 : Math.min(0, Math.max(size - full, size / 2 - c));
    pic.style.cssText = `position:absolute;width:${iw * z}px;height:${ih * z}px;left:${clampPos(cx * z, W, iw * z)}px;top:${clampPos(cy * z, H, ih * z)}px`; place();
  };
  const res = () => { $('#pd-res').innerHTML = p.crop ? `<img alt="Gerade gezogenes Display" src="${esc(p.crop)}"><div>${p.read ? `Gelesen: <b>${num(p.read.value)}</b>` : 'Keine Zahl erkannt'}</div>` : '<div>Kein Display gefunden</div>'; };
  if (img.complete) fit(); else img.onload = fit; res();
  dlg.querySelectorAll('.grip').forEach(g => {
    const i = +g.dataset.i;
    const move = (x, y) => { q[i] = [Math.min(1, Math.max(0, x)), Math.min(1, Math.max(0, y))]; dirty = true; place(); };
    g.onpointerdown = e => { e.preventDefault(); g.setPointerCapture(e.pointerId); const r = pic.getBoundingClientRect(), ox = q[i][0] - (e.clientX - r.left) / r.width, oy = q[i][1] - (e.clientY - r.top) / r.height; g.onpointermove = m => move((m.clientX - r.left) / r.width + ox, (m.clientY - r.top) / r.height + oy); };
    g.onpointerup = g.onpointercancel = () => { g.onpointermove = null; };
    g.onkeydown = e => { const v = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (v) { e.preventDefault(); move(q[i][0] + v[0] * .002, q[i][1] + v[1] * .002); } };
  });
  const read = async () => {
    $('#pd-read').disabled = true; $('#pd-res').textContent = 'Wird gelesen …';
    try { p = await rereadPhoto(p, q); f.photos[key] = p; if (p.read) f.v[key] = String(p.read.value); dirty = false; res(); } catch (e) { fail(e); }
    if ($('#pd-read')) $('#pd-read').disabled = false; keepDraft();
  };
  $('#pd-read').onclick = read;
  $('#pd-ok').onclick = async () => {
    if (dirty && p.quad) await read();
    const to = $('#pd-move').value;
    if (to !== key) swapPhotos(key, to);
    dlg.close();
  };
  $('#pd-del').onclick = () => { delete f.photos[key]; dlg.close(); };
  dlg.onclose = () => { dlg.onclose = null; SLOTS.forEach(x => paintSlot(x.key)); paintCheck(); keepDraft(); };
}

/* ---------- Archiv ---------- */
function pageArchive() {
  const ivs = C.intervals(readings);
  return `<div class="head"><h1>Archiv</h1></div><div class="pad" style="max-width:760px;margin:auto">${!readings.length ? '<p>Hier liegen später alle Ablesungen mit Fotos, Zählerständen und Ergebnissen.</p><a class="btn pri" href="#ablesen">Erste Ablesung eintragen</a>' : `
    <p class="mute">${plural(readings.length, 'Ablesung', 'Ablesungen')}, neueste zuerst</p><ul class="list">${[...readings].reverse().map(r => {
    const iv = ivs.find(i => i.end === r.t), d = iv ? C.derive(C.windowSum([iv], iv.start, iv.end)) : fromZero(r);
    return `<li><a class="entry" href="#ablesung" data-open="${esc(r.id)}"><b>${day(r.t)}${r.demo ? '<span class="tag">Beispiel</span>' : ''}${r.reset ? '<span class="tag">Neustart</span>' : ''}</b>${d ? `<span class="r" style="grid-row:span 2">${kwh(d.wp)}<small>${esc(settings.wp)}${iv ? '' : ' seit Einbau'}</small></span>` : '<span class="r" style="grid-row:span 2"><small>Startstand</small></span>'}<small>Z1 ${num(r.z1b)} / ${num(r.z1l)} · Z2 ${num(r.z2b)} / ${num(r.z2l)}${r.note ? ' · ' + esc(r.note) : ''}</small></a></li>`;
  }).join('')}</ul>`}</div>`;
}
// Ergebnis der ersten Ablesung, gerechnet ab dem Einbau. Nur sinnvoll, wenn davor nichts erfasst ist.
const fromZero = r => r === readings[0] && !r.demo && !hasStart() && !C.zeroConflict(r) ? C.sinceZero(r, settings.sameStart) : null;
let shown = {};
function pageReading() {
  const r = readings.find(x => x.id === current); if (!r) return pageArchive();
  const iv = C.intervals(readings).find(i => i.end === r.t), d = iv ? C.derive(C.windowSum([iv], iv.start, iv.end)) : fromZero(r), c = iv && tariffs.length ? C.costs([iv], tariffs, iv.start, iv.end) : null;
  shown = {};
  Promise.all(SLOTS.map(async s => { const p = await db.get('photos', `${r.id}:${s.key}`); if (!p) return; shown[s.key] = p; const el = $('#shot-' + s.key); if (el && current === r.id) el.innerHTML = `<button data-do="view" data-k="${s.key}" aria-label="Foto ${s.meter} ${s.reg} groß ansehen"><img alt="" src="${esc(p.crop || urlOf(p))}"></button>`; })).catch(fail);
  return `<div class="head"><a class="back" href="#archiv">Zurück zum Archiv</a><h1>${day(r.t)}</h1><p class="mute" style="margin:4px 0 0">${clock(r.t)} Uhr${r.note ? ', ' + esc(r.note) : ''}</p></div>
    <div class="sect" style="padding-top:12px"><h2>Eingabe</h2><div class="reads">${SLOTS.map(s => `<figure><figcaption>${s.meter} ${s.reg} ${s.name}</figcaption>${lcdRow(r[s.key], `${s.meter} ${s.reg}`)}<div id="shot-${s.key}"></div></figure>`).join('')}</div>${r.pv != null || r.heat != null ? `<dl>${r.pv != null ? row('PV-Ertrag gesamt', kwh(r.pv)) : ''}${r.heat != null ? row('Wärmemenge gesamt', kwh(r.heat)) : ''}</dl>` : ''}</div>
    <div class="sect"><h2>Ergebnis</h2>${d ? `<p class="mute">${iv ? `Seit ${day(iv.start)}, ${plural(d.days, 'Tag', 'Tage')}` : 'Seit Einbau der Zähler, gerechnet ab 0 kWh'}</p><dl>${row(esc(settings.wp), kwh(d.wp), 'sum')}${row('davon aus dem Netz', kwh(d.wpGrid))}${row('davon aus PV', kwh(d.wpPv))}${row('Haushalt aus dem Netz', kwh(d.houseGrid))}${row('Netzbezug gesamt', kwh(d.gridIn))}${row('Einspeisung ins Netz', kwh(d.gridOut))}${row('Differenz Z1', diffText(d.net1))}${row('Differenz Z2', diffText(d.net2))}${d.pv != null ? row('PV-Ertrag', kwh(d.pv)) + row('Haushalt gesamt', kwh(d.house)) : ''}${d.cop != null ? row('Erzeugte Wärme', kwh(d.heat)) + row('Arbeitszahl', num(d.cop, 1)) : ''}</dl>${c ? `<h3 style="margin:18px 0 10px">Kosten</h3>${costRows(c)}` : ''}` : `<p>${r.reset ? 'Neuer Startstand. Ab hier wird neu gerechnet.' : 'Das ist der Startwert für alle weiteren Ablesungen.'}</p>`}</div>
    <div class="sect"><div class="row">${r.demo ? '' : '<button data-do="edit">Bearbeiten</button>'}<button class="bad" data-do="delete">Löschen</button></div></div>`;
}
async function startEdit() {
  const r = readings.find(x => x.id === current), photos = {};
  for (const s of SLOTS) { const p = await db.get('photos', `${r.id}:${s.key}`); if (p) photos[s.key] = p; }
  edit = { id: r.id, t: r.t, auto: false, v: Object.fromEntries(SLOTS.map(s => [s.key, inp(r[s.key])])), pv: inp(r.pv), heat: inp(r.heat), note: r.note || '', reset: !!r.reset, photos };
  go('bearbeiten');
}

/* ---------- Analyse ---------- */
const isDemo = () => readings.some(r => r.demo);
const ctx = () => ({ ivs: C.intervals(readings), tariffs, wp: settings.wp, cmpMonths, demo: isDemo(), x: isDemo() ? { ...demoX(readings), ...settings.x } : settings.x });
function pageAnalysis() {
  if (C.intervals(readings).length) return `<div class="ana">${A.page(ctx())}</div>`;
  return `<div class="head"><h1>Analyse</h1></div><div class="pad" style="max-width:760px;margin:auto"><p>Hier siehst du später, was deine PV bringt, ob sich dein Wärmepumpentarif lohnt, welcher Abschlag passt und wie gut die Wärmepumpe arbeitet. ${readings.length ? hasStart() ? 'Der Startstand ist gespeichert. Es fehlt nur noch deine nächste Ablesung.</p><a class="btn pri" href="#ablesen">Ablesung eintragen</a>' : 'Dafür fehlt nur noch das Einbaudatum deiner Zähler oder eine zweite Ablesung.</p>' + startForm() : 'Dafür braucht die App deine erste Ablesung.</p><a class="btn pri" href="#ablesen">Ablesung eintragen</a>'}</div>`;
}
async function saveX(i) {
  const k = i.dataset.temp ? null : i.id.slice(2), raw = i.value.trim(); let v;
  if (i.dataset.temp) { v = raw === '' ? null : Number(raw.replace(/[−–]/, '-').replace(',', '.')); if (v !== null && !(Math.abs(v) < 60)) return toast('Bitte eine Temperatur eintragen, zum Beispiel 3,5 oder -1,2.'); }
  else if (A.NUMERIC.includes(k)) { v = C.parseNum(raw); if (Number.isNaN(v)) return toast('Das ist keine gültige Zahl.'); }
  else v = raw || null;
  const x = { ...settings.x }; if (k) { if (v === null) delete x[k]; else x[k] = v; } else { x.temps = { ...x.temps }; if (v === null) delete x.temps[i.dataset.temp]; else x.temps[i.dataset.temp] = v; }
  settings.x = x; await db.put('kv', 'settings', settings); if ($('#a-finds')) A.refresh(ctx());
}

/* ---------- Preise und Mehr ---------- */
function pageMore() {
  const T = [...tariffs].sort((a, b) => b.from.localeCompare(a.from));
  const install = PREVIEW || INSTALLED ? '' : `<div class="sect"><h2>Auf den Home-Bildschirm</h2><p>${IOS ? 'Tippe in Safari auf „Teilen“ und dann auf „Zum Home-Bildschirm“.' : 'Öffne das Browsermenü und wähle „App installieren“ oder „Zum Startbildschirm hinzufügen“.'} Danach startet die App auch ohne Internet.${IOS ? ' Die installierte App hat einen eigenen, leeren Speicher. Bestehende Daten nimmst du mit einer Sicherung mit.' : ''}</p></div>`;
  return `<div class="head"><h1>Preise &amp; Mehr</h1></div>${topBox(updateNote())}
    <div class="sect" style="padding-top:8px"><h2>Strompreise</h2>${T.length ? `<ul class="list" style="margin-bottom:14px">${T.map(t => `<li><a class="entry" href="#mehr" data-tariff="${esc(t.id)}"><b>Ab ${day(C.dayStart(t.from))}${t.demo ? '<span class="tag">Beispiel</span>' : ''}</b><span class="r" style="grid-row:span 2">Ändern</span><small>${[t.house != null && `Haushalt ${num(t.house, 2)} ct`, t.wp != null && `${esc(settings.wp)} ${num(t.wp, 2)} ct`, t.advance != null && `Abschlag ${eur(t.advance)}`].filter(Boolean).join(' · ')}</small></a></li>`).join('')}</ul>` : '<p>Noch keine Preise hinterlegt. Du findest sie auf deiner Stromrechnung.</p>'}
      <button data-do="tariff">${T.length ? 'Neuer Preis ab einem Datum' : 'Preise eintragen'}</button><p style="margin-top:10px"><small>Ändert sich dein Preis, leg einen neuen an. Frühere Zeiträume behalten so den Preis von damals.</small></p></div>
    <div class="sect"><h2>Sicherung</h2>${PREVIEW ? '<p>In dieser Vorschau sind Sicherungsdateien gesperrt. In der installierten App erstellst du hier eine ZIP-Datei mit allen Ablesungen, Fotos, Preisen und einer Tabelle für Excel.</p>' : `<p>Alles liegt nur auf diesem Gerät. Löschst du die App oder die Browserdaten, ist es weg. Die Sicherung ist eine ZIP-Datei mit allen Ablesungen, Fotos, Preisen und einer Tabelle für Excel.</p>
      <p class="mute">Letzte Sicherung: ${settings.lastBackup ? day(settings.lastBackup) : 'noch keine'}</p><div class="row" id="backup"><button class="pri" data-do="backup" ${own().length ? '' : 'disabled'}>Sicherung erstellen</button><div><input type="file" id="restore" accept=".zip,application/zip"><label for="restore" class="btn">Sicherung einlesen</label></div></div>`}</div>
    <div class="sect"><h2>Bezeichnungen</h2><div class="stack"><label><span>Gerät zwischen Z1 und Z2</span><input id="s-wp" maxlength="30" autocomplete="off" value="${esc(settings.wp)}"></label><div class="two"><label><span>Zusatz für Z1</span><input id="s-z1" maxlength="16" autocomplete="off" placeholder="am Netz" value="${esc(settings.z1)}"></label><label><span>Zusatz für Z2</span><input id="s-z2" maxlength="16" autocomplete="off" placeholder="Haushalt" value="${esc(settings.z2)}"></label></div></div></div>
    ${install}
    <div class="sect"><h2>So wird gerechnet</h2><p>Grundlage ist das Messkonzept „Übereinspeisung mit Kaskadenmessung (MK C3)“. Gerechnet wird mit dem Unterschied zwischen zwei Ablesungen. Gibt es erst eine, rechnet die App ab 0 kWh, also ab dem Einbau der Zähler.</p>
      <dl>${row(`${esc(settings.wp)} aus dem Netz`, 'Z1 1.8.0 − Z2 1.8.0')}${row(`${esc(settings.wp)} aus PV`, 'Z2 2.8.0 − Z1 2.8.0')}${row('Haushalt aus dem Netz', 'Z2 1.8.0')}${row('Haushalt aus PV', 'Ertrag − Z2 2.8.0')}${row('Selbst verbraucht', 'Ertrag − Z1 2.8.0')}${row('Arbeitszahl', 'Wärme ÷ Strom')}${row('Differenz je Zähler', '1.8.0 − 2.8.0')}</dl>
      <p><small>Die Zähler zeigen ganze kWh. Ein Ergebnis kann deshalb um wenige kWh abweichen. Hast du einen Batteriespeicher, stecken seine Verluste im Haushaltsverbrauch. Verbindlich ist immer die Abrechnung deines Netzbetreibers und Stromanbieters.</small></p></div>
    <div class="sect"><h2>Speicher</h2><p id="space">${db.persistent ? 'Die Daten liegen in dieser App auf deinem Gerät.' : 'Dieser Browser erlaubt gerade kein dauerhaftes Speichern. Eingaben gehen beim Schließen verloren.'}</p><button class="bad" data-do="wipe">Alle Daten löschen</button><p style="margin-top:16px"><small>Version ${VERSION}</small></p></div>`;
}
const TF = [['house', 'Haushalt', 'ct/kWh'], ['wp', null, 'ct/kWh'], ['baseHouse', 'Grundpreis Haushalt', '€/Monat'], ['baseWp', null, '€/Monat'], ['feed', 'Einspeisevergütung', 'ct/kWh'], ['advance', 'Abschlag gesamt', '€/Monat']];
function tariffDialog(id) {
  const t = tariffs.find(x => x.id === id), first = readings.find(r => !r.demo), v = t || { from: tariffs.length ? localISO(Date.now()).slice(0, 10) : localISO(first?.t ?? Date.now()).slice(0, 10) };
  openDialog(`<form id="tf"><h2 style="margin:0">${t ? 'Preis ändern' : 'Neuer Preis'}</h2><p><small>Bruttopreise von deiner Rechnung. Was du nicht hast, bleibt leer. Ohne eigenen Preis für ${esc(settings.wp)} gilt der Haushaltspreis.</small></p>
    <label><span>Gültig ab</span><input type="date" id="t-from" required value="${v.from}"></label><div class="two">${TF.map(([k, n, u]) => `<label><span>${esc(n || (k === 'wp' ? settings.wp : 'Grundpreis ' + settings.wp))}</span><span class="unit"><input id="t-${k}" inputmode="decimal" autocomplete="off" value="${inp(v[k])}"><em>${u}</em></span></label>`).join('')}</div>
    <div class="row"><button class="pri">Speichern</button><button type="button" id="t-no">Abbrechen</button>${t ? '<button type="button" class="link bad" id="t-del">Löschen</button>' : ''}</div></form>`);
  $('#t-no').onclick = () => dlg.close();
  if (t) $('#t-del').onclick = async () => { await db.put('tariffs', t.id, undefined).catch(fail); await load(); dlg.close(); render(true); };
  $('#tf').onsubmit = async e => {
    e.preventDefault(); const n = { id: t?.id || uid(), from: $('#t-from').value };
    for (const [k] of TF) { n[k] = C.parseNum($('#t-' + k).value); if (isNaN(n[k])) { toast('Das ist keine gültige Zahl.'); $('#t-' + k).focus(); return; } }
    if (tariffs.some(x => x.id !== n.id && x.from === n.from && !x.demo)) return toast('Für dieses Datum gibt es schon einen Preis.');
    if (TF.every(([k]) => n[k] == null)) return toast('Bitte mindestens einen Preis eintragen.');
    try { await db.write([['tariffs', n.id, n], ...(own().length ? tariffs.filter(x => x.demo).map(x => ['tariffs', x.id, undefined]) : [])]); await load(); dlg.close(); render(true); toast('Gespeichert'); } catch (x) { fail(x); }
  };
}

/* ---------- Sicherung ---------- */
function csv() {
  const n = v => v == null || isNaN(v) ? '' : String(Math.round(v * 100) / 100).replace('.', ','), R = own(), ivs = C.intervals(R), q = s => `"${String(s ?? '').replace(/^[=+\-@]/, "'$&").replace(/"/g, '""')}"`;
  const head = ['Datum', 'Uhrzeit', ...SLOTS.map(s => `${s.meter} ${s.reg} ${s.name}`), 'PV-Ertrag gesamt', 'Wärmemenge gesamt', 'Tage', `${settings.wp} aus Netz`, `${settings.wp} aus PV`, `${settings.wp} gesamt`, 'Haushalt aus Netz', 'Haushalt gesamt', 'Netzbezug', 'Einspeisung', 'Differenz Z1 (Bezug - Einspeisung)', 'Differenz Z2 (Bezug - Einspeisung)', 'Stromkosten EUR', 'Einspeisevergütung EUR', 'Arbeitszahl', 'Notiz'];
  const rows = R.map(r => {
    const iv = ivs.find(i => i.end === r.t), d = iv && C.derive(C.windowSum([iv], iv.start, iv.end)), c = iv && tariffs.length ? C.costs([iv], tariffs, iv.start, iv.end) : null;
    return [short(r.t), clock(r.t), ...SLOTS.map(s => n(r[s.key])), n(r.pv), n(r.heat), ...(d ? [n(d.days), n(d.wpGrid), n(d.wpPv), n(d.wp), n(d.houseGrid), n(d.house), n(d.gridIn), n(d.gridOut), n(d.net1), n(d.net2)] : Array(10).fill('')), n(c?.total), n(c?.feed), n(d?.cop), q(r.note)].join(';');
  });
  return '\ufeff' + [head.map(q).join(';'), ...rows].join('\r\n') + '\r\n';
}
async function backup() {
  const box = $('#backup'), btn = box.querySelector('button'); btn.disabled = true; btn.textContent = 'Wird gepackt …';
  const R = own(), T = tariffs.filter(t => !t.demo), files = [], photos = [];
  for (const r of R) for (const s of SLOTS) {
    const p = await db.get('photos', `${r.id}:${s.key}`); if (!p) continue;
    const name = `fotos/${localISO(r.t).replace('T', '_').replace(':', '-')}_${s.meter}_${s.reg}_${r.id}.jpg`;
    files.push({ name, data: p.bytes }); photos.push({ key: `${r.id}:${s.key}`, file: name, type: p.type, crop: p.crop, quad: p.quad, read: p.read });
  }
  files.unshift({ name: 'daten.json', data: JSON.stringify({ app: 'stromzaehler', format: 1, created: Date.now(), readings: R, tariffs: T, settings, photos }) }, { name: 'ablesungen.csv', data: csv() });
  const zip = new File([makeZip(files)], `Stromzaehler-Sicherung-${localISO(Date.now()).slice(0, 10)}.zip`, { type: 'application/zip' });
  const mb = Math.max(0.1, zip.size / 1e6); btn.disabled = false; btn.textContent = `Datei speichern (${num(mb, 1)} MB)`; delete btn.dataset.do;
  btn.onclick = async () => {
    try {
      if ((IOS || /Android/.test(navigator.userAgent)) && navigator.canShare?.({ files: [zip] })) await navigator.share({ files: [zip] });
      else { const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(zip), download: zip.name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }
      settings.lastBackup = Date.now(); await db.put('kv', 'settings', settings); render(true); toast('Sicherung übergeben. Leg sie außerhalb des Handys ab, zum Beispiel in deiner Cloud.');
    } catch (e) { if (e.name !== 'AbortError') fail(e); }
  };
}
const okNum = v => typeof v === 'number' && isFinite(v) && v >= 0;
function cleanX(x) {
  const o = {}; if (!x || typeof x !== 'object') return o;
  for (const k of A.NUMERIC) if (okNum(x[k])) o[k] = x[k];
  for (const k of ['billStart', 'pvStart']) if (/^\d{4}-\d\d-\d\d$/.test(x[k])) o[k] = x[k];
  if (x.fuelKind === 'oil' || x.fuelKind === 'gas') o.fuelKind = x.fuelKind;
  if (x.temps && typeof x.temps === 'object') { o.temps = {}; for (const [k, v] of Object.entries(x.temps)) if (/^\d{4}-\d\d$/.test(k) && typeof v === 'number' && Math.abs(v) < 60) o.temps[k] = v; }
  return o;
}
async function restore(file) {
  const z = await readZip(await file.arrayBuffer()), raw = z.get('daten.json'); if (!raw) throw new Error('In dieser ZIP-Datei steckt keine Stromzähler-Sicherung.');
  const j = JSON.parse(new TextDecoder().decode(raw)); if (j.app !== 'stromzaehler' || j.format !== 1) throw new Error('Diese Sicherung stammt aus einer anderen App oder Version.');
  const R = (j.readings || []).filter(r => typeof r.id === 'string' && okNum(r.t) && SLOTS.every(s => okNum(r[s.key]))), T = (j.tariffs || []).filter(t => typeof t.id === 'string' && /^\d{4}-\d\d-\d\d$/.test(t.from));
  const known = new Set(own().map(r => r.id)), fresh = R.filter(r => !known.has(r.id)).length;
  if (!await ask('Sicherung einlesen?', `Vom ${day(j.created)}: ${plural(R.length, 'Ablesung', 'Ablesungen')}, davon ${num(fresh)} neu. Gleiche Einträge werden durch die Sicherung ersetzt, alles andere bleibt.`, 'Einlesen')) return;
  const ids = new Set(R.map(r => r.id)), ops = [...demoOff(), ...R.map(r => ['readings', r.id, { id: r.id, t: r.t, z1b: r.z1b, z1l: r.z1l, z2b: r.z2b, z2l: r.z2l, pv: okNum(r.pv) ? r.pv : null, heat: okNum(r.heat) ? r.heat : null, note: String(r.note || ''), reset: !!r.reset }])];
  for (const t of T) ops.push(['tariffs', t.id, { id: t.id, from: t.from, ...Object.fromEntries(TF.map(([k]) => [k, okNum(t[k]) ? t[k] : null])) }]);
  for (const p of j.photos || []) { const d = z.get(p.file), [id, k] = String(p.key).split(':'); if (d && ids.has(id) && SLOTS.some(s => s.key === k)) ops.push(['photos', `${id}:${k}`, { bytes: d.buffer, type: 'image/jpeg', crop: /^data:image\/jpeg;base64,[\w+/=]+$/.test(p.crop) ? p.crop : null, quad: p.quad, read: p.read }]); }
  if (j.settings) { for (const k of ['wp', 'z1', 'z2']) if (typeof j.settings[k] === 'string') settings[k] = j.settings[k].slice(0, 30); settings.x = { ...settings.x, ...cleanX(j.settings.x) }; ops.push(['kv', 'settings', settings]); }
  await db.write(ops); await load(); period = { mode: 'last' }; toast('Sicherung eingelesen'); go('uebersicht');
}

/* ---------- Ereignisse ---------- */
const actions = {
  period: b => { const [a, z] = windowOf(period); period = b.dataset.v === 'own' ? { mode: 'own', from: readings.filter(r => r.t <= a).at(-1)?.id, to: readings.find(r => r.t >= z)?.id } : { mode: b.dataset.v }; render(true); view.querySelector(`[data-v=${b.dataset.v}]`)?.focus({ preventScroll: true }); },
  'demo-on': async () => { const d = demoData(); await db.write([...d.readings.map(r => ['readings', r.id, r]), ...(tariffs.length ? [] : d.tariffs.map(t => ['tariffs', t.id, t]))]); period = { mode: 'last' }; await load(); render(); },
  'demo-off': async () => { await db.write(demoOff()); await load(); render(); },
  fix: () => { current = readings[0].id; return startEdit(); },
  swap: () => { swapPhotos('z1b', 'z2b'); swapPhotos('z1l', 'z2l'); SLOTS.forEach(s => paintSlot(s.key)); paintCheck(); keepDraft(); toast('Z1 und Z2 sind getauscht.'); },
  update: () => applyUpdate?.(),
  move: b => { swapPhotos(b.dataset.k, b.dataset.to); SLOTS.forEach(s => paintSlot(s.key)); paintCheck(); keepDraft(); $('#v-' + b.dataset.to)?.closest('.slot').scrollIntoView({ block: 'nearest' }); },
  save, photo: b => photoDialog(b.dataset.k), edit: startEdit, backup, tariff: () => tariffDialog(),
  discard: async () => { if (await ask('Eingaben verwerfen?', 'Alle Fotos und Zahlen dieser unfertigen Ablesung werden gelöscht.', 'Verwerfen', true)) { clearTimeout(saveTimer); draft = null; await db.put('kv', 'draft', undefined); render(); } },
  jump: b => { $('#a-' + b.dataset.k).scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); },
  cmp: b => { cmpMonths = +b.dataset.n; A.refresh(ctx()); view.querySelector(`[data-do=cmp][data-n="${cmpMonths}"]`)?.focus({ preventScroll: true }); },
  view: b => { const p = shown[b.dataset.k], s = SLOTS.find(x => x.key === b.dataset.k); openDialog(`<h2 style="margin:0">${s.meter} ${s.reg} ${s.name}</h2><div style="flex:1 1 0;min-height:0;overflow:auto"><img alt="Zählerfoto" style="width:100%;display:block;border-radius:6px" src="${urlOf(p)}"></div><form method="dialog"><button class="wide">Schließen</button></form>`, true); },
  delete: async () => { const r = readings.find(x => x.id === current); if (await ask('Ablesung löschen?', `Die Ablesung vom ${day(r.t)} und ihre Fotos werden endgültig gelöscht.`, 'Löschen', true)) { await db.write([['readings', r.id, undefined], ...SLOTS.map(s => ['photos', `${r.id}:${s.key}`, undefined])]); await load(); toast('Gelöscht'); go('archiv'); } },
  wipe: async () => { if (await ask('Wirklich alles löschen?', 'Alle Ablesungen, Fotos und Preise auf diesem Gerät werden endgültig gelöscht. Ohne Sicherung lassen sie sich nicht zurückholen.', 'Alles löschen', true)) { await db.clear(); draft = edit = null; settings = { wp: 'Wärmepumpe', z1: '', z2: '', lastBackup: 0, x: {} }; await load(); toast('Alles gelöscht'); go('uebersicht'); } },
};
document.addEventListener('click', e => {
  const o = e.target.closest('[data-open]'); if (o) { current = o.dataset.open; return; }
  const t = e.target.closest('[data-tariff]'); if (t) { e.preventDefault(); tariffDialog(t.dataset.tariff); return; }
  const b = e.target.closest('[data-do]'); if (b) Promise.resolve(actions[b.dataset.do]?.(b)).catch(fail);
});
view.addEventListener('input', e => {
  const i = e.target, f = /^(#ablesen|#bearbeiten)$/.test(location.hash) ? form() : null;
  if (f && i.dataset.k && i.id.startsWith('v-')) f.v[i.dataset.k] = i.value;
  else if (f && i.id === 'f-pv') f.pv = i.value; else if (f && i.id === 'f-heat') f.heat = i.value; else if (f && i.id === 'f-note') f.note = i.value;
  else if (f && i.id === 'f-t') { const t = new Date(i.value).getTime(); if (!isNaN(t)) { f.t = t; f.auto = false; } }
  else if (f && i.id === 'f-reset') f.reset = i.checked; else return;
  paintCheck(); keepDraft();
});
view.addEventListener('change', e => {
  const i = e.target;
  if (i.id === 'p-from' || i.id === 'p-to') { period[i.id.slice(2)] = i.value; render(true); $('#' + i.id)?.focus({ preventScroll: true }); }
  else if (i.id.startsWith('x-') || i.dataset.temp) saveX(i).catch(fail);
  else if (i.id === 'multi' && i.files.length) {
    const files = [...i.files]; i.value = '';
    if (reading) return toast('Einen Moment, die Fotos werden noch gelesen.');
    if (files.length > 4) toast('Es passen vier Fotos. Die übrigen wurden ausgelassen.');
    takePhotos(files.slice(0, 4)).catch(fail);
  } else if (i.classList.contains('one') && i.files[0]) takePhotos([i.files[0]], i.dataset.k).catch(fail);
  else if (i.id === 'zero-same') { settings.sameStart = i.checked; db.put('kv', 'settings', settings).then(() => { if (!C.intervals(readings).length) { const d = $('#zero-date').value; render(true); $('#zero-date').value = d; $('#zero-same')?.focus({ preventScroll: true }); } }).catch(fail); }
  else if (i.id === 'restore' && i.files[0]) { const f = i.files[0]; i.value = ''; restore(f).catch(fail); }
  else if (/^s-(wp|z1|z2)$/.test(i.id)) { const k = i.id.slice(2); settings[k] = i.value.trim() || (k === 'wp' ? 'Wärmepumpe' : ''); db.put('kv', 'settings', settings).then(() => toast('Gespeichert')).catch(fail); }
});
view.addEventListener('submit', async e => {
  if (e.target.id !== 'zero') return; e.preventDefault();
  const first = readings[0], t = C.dayStart($('#zero-date').value), v = {}, same = $('#zero-same')?.checked;
  if (!(t < first.t)) return toast('Das Einbaudatum muss vor der ersten Ablesung liegen.');
  for (const x of SLOTS) {
    const el = $('#zero-' + x.key), n = C.parseNum(el.value) ?? 0;
    if (isNaN(n) || n > first[x.key]) { el.closest('details').open = true; el.focus(); return toast(isNaN(n) ? 'Das ist keine gültige Zahl.' : `${x.meter} ${x.reg}: Der Anfangsstand ist größer als deine erste Ablesung.`); }
    v[x.key] = n;
  }
  const id = uid(), start = { id, t, ...v, pv: same && first.pv != null ? 0 : null, heat: same && first.heat != null ? 0 : null, note: START, reset: false }, bad = C.zeroConflict({ z1b: first.z1b - v.z1b, z1l: first.z1l - v.z1l, z2b: first.z2b - v.z2b, z2l: first.z2l - v.z2l });
  if (bad && !await ask('Trotzdem ab Einbau rechnen?', 'Mit diesen Anfangsständen käme ein negativer Verbrauch heraus. Prüfe, ob Z1 und Z2 vertauscht sind.', 'Trotzdem')) return;
  try { await db.write([['readings', id, start], ...(first.reset ? [['readings', first.id, { ...first, reset: false }]] : [])]); await load(); render(); toast('Gespeichert'); } catch (x) { fail(x); }
});

/* ---------- Start ---------- */
async function load() {
  readings = C.sortReadings(await db.all('readings')); tariffs = await db.all('tariffs');
  settings = { ...settings, ...(await db.get('kv', 'settings')) }; settings.x ||= {};
  if (readings.some(r => r.demo && r.demo !== DEMO_VERSION)) { // ältere Beispieldaten durch die aktuellen ersetzen
    const d = demoData(); await db.write([...demoOff(), ...d.readings.map(r => ['readings', r.id, r]), ...(tariffs.some(t => !t.demo) ? [] : d.tariffs.map(t => ['tariffs', t.id, t]))]);
    readings = C.sortReadings(await db.all('readings')); tariffs = await db.all('tariffs');
  }
}
const pages = { uebersicht: pageOverview, ablesen: pageForm, bearbeiten: () => edit ? pageForm() : pageArchive(), archiv: pageArchive, ablesung: pageReading, analyse: pageAnalysis, mehr: pageMore };
const tab = { bearbeiten: 'archiv', ablesung: 'archiv' };
function render(keep) {
  let h = location.hash.slice(1); if (!pages[h]) h = 'uebersicht';
  obs.disconnect(); view.innerHTML = pages[h]();
  document.querySelectorAll('nav a').forEach(a => a.hash.slice(1) === (tab[h] || h) ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  if (h === 'ablesen' || (h === 'bearbeiten' && edit)) { SLOTS.forEach(s => paintSlot(s.key)); paintCheck(); }
  if ($('#ch-use')) { drawCharts(); obs.observe($('#ch-use')); }
  if (h === 'mehr' && db.persistent) navigator.storage?.estimate?.().then(async s => { const el = $('#space'), p = await navigator.storage.persisted?.(); if (el) el.textContent = `Die Daten liegen in dieser App auf deinem Gerät und belegen ${num((s.usage || 0) / 1e6, 1)} MB.${p ? ' Der Browser hat zugesagt, sie nicht von selbst zu löschen.' : ''}`; }).catch(() => {});
  if (keep !== true) scrollTo(0, 0);
}
addEventListener('hashchange', () => { if (dlg.open) dlg.close(); render(); });

await db.open(); await load().catch(fail);
draft = await db.get('kv', 'draft').catch(() => null) || null;
render();
if (!db.persistent) toast('Achtung: Dieser Browser speichert gerade nichts dauerhaft.');

if ('serviceWorker' in navigator && !PREVIEW && isSecureContext) {
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (reloading) location.reload(); });
  navigator.serviceWorker.register('sw.js').then(reg => {
    const offer = w => {
      if (!w || !navigator.serviceWorker.controller) return;
      waiting = w; applyUpdate = () => { reloading = true; w.postMessage('aktivieren'); };
      if (/^#(uebersicht|mehr)?$/.test(location.hash || '#') && !dlg.open) render(true); else toast('Eine neue Version ist da.', { label: 'Aktualisieren', run: applyUpdate });
    };
    document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
    if (reg.waiting) offer(reg.waiting);
    reg.addEventListener('updatefound', () => { const w = reg.installing; w?.addEventListener('statechange', () => { if (w.state === 'installed') offer(w); }); });
  }).catch(e => console.warn('Offline-Betrieb nicht verfügbar:', e));
}
