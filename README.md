# Stromzähler

App für zwei Stromzähler in Kaskadenschaltung (Messkonzept „Übereinspeisung mit Kaskadenmessung, MK C3“):
Netz – **Z1** – Wärmepumpe – **Z2** – PV und Haushalt.

Vier Zählerstände fotografieren, prüfen, speichern. Die App berechnet Verbrauch der Wärmepumpe (Netz und PV getrennt),
Haushalt, Einspeisung, Kosten und eine Jahresprognose. Alle Daten bleiben auf dem Gerät. Es gibt keinen Server.

**App öffnen:** https://dg7v6zm9tp-design.github.io/stromzaehler/

## Auf dem Handy installieren
- **iPhone:** Adresse in Safari öffnen, „Teilen“, „Zum Home-Bildschirm“. Erst danach Daten eintragen, denn die installierte App hat einen eigenen Speicher.
- **Android:** Adresse in Chrome öffnen, Menü mit den drei Punkten, „Zum Startbildschirm hinzufügen“ oder „App installieren“.

Jedes Gerät hat sein eigenes Archiv. Zum Umziehen in der App unter „Mehr“ eine Sicherung erstellen und auf dem neuen Gerät einlesen.

## Veröffentlichen
GitHub Pages liefert den Branch `main` aus (*Settings → Pages → Deploy from a branch*, Ordner `/ (root)`).

**Bei jeder Änderung `VERSION` in `sw.js` erhöhen**, sonst behalten installierte Geräte den alten Stand.
Zählerfotos und Sicherungen gehören nicht ins Repository.

## Entwickeln
`npm start` startet die App auf http://localhost:8080, `npm test` führt die Tests aus. Es gibt keinen Build-Schritt und keine Abhängigkeiten.

| Datei | Aufgabe |
|---|---|
| `js/calc.js` | Formeln, Kosten, Prognose, Plausibilität |
| `js/insight.js`, `js/analysis.js` | Auswertungen: PV-Nutzen, Tarif, Abschlag, Vorjahr, Arbeitszahl, Gas/Öl, Wetter, Speicher, § 14a |
| `js/ocr.js` | Display finden und Ziffern lesen (auf EMH eBZD abgestimmt) |
| `js/label.js` | Aufkleber Z1/Z2 und Register 1.8.0/2.8.0 erkennen, Fotos zuordnen |
| `js/photo.js` | Foto verkleinern, Aufnahmezeit lesen |
| `js/db.js`, `js/zip.js` | lokaler Speicher, Sicherungsdatei |
| `js/app.js`, `js/draw.js` | Oberfläche, Zeichnungen |
| `sw.js` | Offline-Betrieb |

Schrift: Barlow (SIL Open Font License, `fonts/LICENSE-Barlow.txt`).
