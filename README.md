# Stromzähler

App für zwei Stromzähler in Kaskadenschaltung (Messkonzept „Übereinspeisung mit Kaskadenmessung, MK C3“):
Netz – **Z1** – Wärmepumpe – **Z2** – PV und Haushalt.

Vier Zählerstände fotografieren, prüfen, speichern. Die App berechnet Verbrauch der Wärmepumpe (Netz und PV getrennt),
Haushalt, Einspeisung, Kosten und eine Jahresprognose. Alle Daten bleiben auf dem Gerät. Es gibt keinen Server.

## Veröffentlichen mit GitHub Pages
1. Diesen Ordner in ein Repository legen.
2. Dort *Settings → Pages → Deploy from a branch*, Branch `main`, Ordner `/ (root)` wählen.
3. Die angezeigte Adresse auf dem Handy öffnen und zum Home-Bildschirm hinzufügen.

**Bei jeder Änderung `VERSION` in `sw.js` erhöhen**, sonst behalten installierte Geräte den alten Stand.
Zählerfotos und Sicherungen gehören nicht ins Repository.

## Entwickeln
`npm start` startet die App auf http://localhost:8080, `npm test` führt die Tests aus. Es gibt keinen Build-Schritt und keine Abhängigkeiten.

| Datei | Aufgabe |
|---|---|
| `js/calc.js` | Formeln, Kosten, Prognose, Plausibilität |
| `js/insight.js`, `js/analysis.js` | Auswertungen: PV-Nutzen, Tarif, Abschlag, Vorjahr, Arbeitszahl, Gas/Öl, Wetter, Speicher, § 14a |
| `js/ocr.js` | Display finden und Ziffern lesen (auf EMH eBZD abgestimmt) |
| `js/photo.js` | Foto verkleinern, Aufnahmezeit lesen |
| `js/db.js`, `js/zip.js` | lokaler Speicher, Sicherungsdatei |
| `js/app.js`, `js/draw.js` | Oberfläche, Zeichnungen |
| `sw.js` | Offline-Betrieb |

Schrift: Barlow (SIL Open Font License, `fonts/LICENSE-Barlow.txt`).
