# Gescannte PDF-Seiten durchsuchbar machen

**Ansicht und Navigation → Text erkennen (OCR) …** verarbeitet die aktuelle Seite auf Deutsch. Die Schrift sollte in der Ansicht aufrecht stehen. Bei Bedarf die Seite zuerst drehen. Die Erkennung zeigt einen Fortschrittsbalken und anschließend eine Textvorschau. **Abbrechen** oder **Esc** verwirft das Ergebnis. **Text übernehmen** macht die erkannten Wörter durchsuchbar und kopierbar. Der Vorgang lässt sich als Ganzes rückgängig machen und wiederholen.

Erst [Speichern oder Herunterladen](SAVING.md) schreibt die Änderung in eine Datei. Beim erneuten Öffnen ist die Textschicht bereits enthalten.

![Die Suche nach Prüfbericht markiert das Wort auf dem Scan. Der separate Textkommentar bleibt bearbeitbar.](images/ocr-search.png)

## Mit einem Testdokument prüfen

1. Beim Pull Request unter **Checks → Browser checks** das Artefakt `browser-preview-and-test-evidence` öffnen. Unter `artifacts/` liegen der Scan `ocr-scan.pdf`, die gespeicherte Kopie `ocr-saved-chromium.pdf` und Bildschirmfotos. Die [Testinstallation](RELEASES.md) desselben Pull Requests verwenden. Die öffentliche Browser-Vorschau zeigt den Stand von `main`.
2. Den Scan öffnen. Die Suche nach **Prüfbericht** findet zunächst nichts. Auf Seite 1 die OCR starten und die Vorschau prüfen. Sie soll **Prüfbericht Straße** enthalten. **Kommentar** ist ein separates Textfeld.
3. Den Text übernehmen, **Prüfbericht** suchen und den Treffer anklicken. Das Wort muss an der richtigen Stelle markiert sein. Mit **Text auswählen** das Wort doppelt anklicken und kopieren. Der zweite Scan auf dem A0-Plan bleibt unverändert.
4. Rückgängig machen und wiederholen. Die Suche muss den Treffer verlieren und wiederfinden. Speichern, die Kopie erneut öffnen und die Suche in einem zweiten PDF-Programm wiederholen. Ein erneuter OCR-Versuch auf Seite 1 meldet vorhandenen Text.

## Grenzen

- Nur eine Seite pro Aufruf. Die Seite muss ein Bild enthalten. Vorhandener Seitentext, auch eine unvollständige oder unsichtbare Textschicht, führt zum Überspringen der gesamten Seite. Das verhindert doppelte Treffer.
- Der Editor prüft zusätzlich zum Schreibschutz die PDF-Rechte für Kopieren und Bearbeiten. Die Druckfreigabe spielt dafür keine Rolle. Bei verschlüsselten Dateien gelten die Rechte der angemeldeten Sitzung. Signaturfelder und Zertifizierungsrechte sperren die OCR.
- Die OCR verwendet den Seiteninhalt ohne Annotationen und Formularfelder. Auch unter einer Abdeckung durch eine Annotation kann Schrift erkennbar bleiben. Eine solche Abdeckung ist keine sichere Schwärzung.
- Die Wortpositionen folgen den erkannten Rechtecken. Schräglage, kleine Planbeschriftungen, Tabellen, Spalten und schwacher Kontrast können die Erkennung und die Lesereihenfolge beeinträchtigen. Das Modell führt keine automatische Ausrichtung durch. Wörter mit einer Tesseract-Konfidenz unter 30 werden ausgelassen. Die Vorschau erlaubt die gemeinsame Übernahme oder das Verwerfen der Wörter.
- Das Graustufenbild hat höchstens 240 dpi, rund vier Millionen Pixel und maximal 4096 Pixel pro Kante. Ein A0-Blatt erreicht damit etwa 51 dpi. Hineinzoomen ändert die Auflösung der OCR nicht. Die Erkennung hat ein eigenes Zeitlimit von 90 Sekunden. Der Editor prüft vor dem Einfügen die Wortpositionen und die Grenzen von 10.000 Wörtern, 256 Zeichen je Wort und 100.000 Zeichen insgesamt.

## Lokale Verarbeitung und PDF-Export

Der Produktionsbuild enthält den LSTM-Kern aus `tesseract.js-core` 6.1.2 (WebAssembly, 2.871.085 Bytes) und das ganzzahlige deutsche Modell `4.0.0_best_int` aus `@tesseract.js-data/deu` 1.0.0 (1.333.102 Bytes komprimiert, 2.070.514 Bytes entpackt). Die Engine und die [Sprachdaten](https://github.com/naptha/tessdata) stehen unter Apache 2.0. Das npm-Paket für die Sprachdaten nennt zusätzlich MIT. Die [Lizenztexte](../public/ocr-licenses.txt) werden mitgeliefert.

Die App lädt den OCR-Code zusammen mit der Anwendung. Dadurch wächst das JavaScript-Paket. Bei der Erkennung gibt es keinen zusätzlichen Netzabruf. Ein eigener Worker erhält ausschließlich die Graustufenpixel und die Rastermaße. Er dekomprimiert das Modell im Speicher. Abschluss, Fehler und Abbruch beenden diesen Worker. Eine bereits laufende Rasterung im PDF-Worker kann noch fertig werden. Ihr Ergebnis wird bei Abbruch verworfen.

Der PDF-Worker prüft die Seite vor dem Rastern und vor dem Einfügen. Er rechnet die Wortrechtecke mit der inversen Seitentransformation in PDF-Koordinaten um. Ein eigener Inhaltsstrom mit dem PDF-Textmodus `3 Tr`, eingebetteter Schrift und `ToUnicode`-Tabelle enthält den unsichtbaren Text. Geteilte Ressourcen werden seitenlokal ergänzt. Bestehende Inhaltsströme, Vektoren und native Annotationen bleiben erhalten. Beim Export spielt der Editor die gespeicherten Wörter über das bestehende Journal erneut ein. Die OCR läuft dabei kein zweites Mal.

## Prüfnachweis

Beim Vorabversuch mit zwei synthetischen Scans unter Node.js 24 wurden folgende Werte gemessen. Der WebAssembly-Speicher betrifft nur die OCR-Engine. Die gesamte Speichernutzung von Browser, PDF-Engine und Quelldaten kann deutlich höher liegen.

| Seite | Raster in Pixeln | WebAssembly-Speicher nach der OCR | Ergebnis |
| --- | --- | --- | --- |
| Um 90° gedrehte Seite mit versetzter CropBox | 1334 × 2000 | 16 MiB | Prüfbericht, Straße, Größe, München, Bauzeichnung |
| A0-Plan mit Vektorrahmen | 2378 × 1683 | 19,25 MiB | dieselben fünf Wörter |

Auf beiden Exporten fand der PDF.js-Viewer 6.5.438 **Prüfbericht** einmal und erlaubte die Auswahl. Poppler 25.03.0 bestätigte die Positionen mit `pdftotext -bbox -cropbox`. Die 72-dpi-Raster von `pdftoppm` waren vor und nach der OCR bytegleich. Acrobat und echte Mobilgeräte wurden in diesem Versuch nicht geprüft.

Die automatisierten Tests erzeugen eigene synthetische PDFs. Nach `npm ci` und mit installiertem Playwright-Browser genügen folgende Befehle.

```sh
npm test -- tests/ocr.test.ts
npm run test:e2e -- tests/e2e/ocr.spec.ts
```
