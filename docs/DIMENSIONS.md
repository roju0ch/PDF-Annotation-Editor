# Bemassungen in Plänen

Die [Bedienungsanleitung](../README.md#pläne-bemassen) erklärt das Kalibrieren und Platzieren. Jede bestätigte Strecke erzeugt genau einen Eintrag in der Annotationsliste der Seite. Das Setzen des Massstabs ist ein eigener rückgängig machbarer Schritt. Eine Referenzstrecke erzeugt keine Annotation.

## Berechnung und Speicherung

- Messpunkte und Versatz liegen in ungedrehten PDF-Koordinaten. Die Umrechnung berücksichtigt CropBox und `UserUnit`. Bei einem Massstab von 1:n entspricht ein PDF-Punkt auf dem Plan `25.4 / 72 × n` mm in der Realität. Die Kalibrierung verwendet die direkte Distanz der Referenzpunkte. Horizontal und vertikal beziehen sich auf die Ansicht beim Erstellen. Bei späterer Seitendrehung dreht die Bemassung mit.
- Das Seitenobjekt speichert den aktuellen Massstab unter `/PAEScale`. Jede Bemassung hat einen eigenen Massstab und bleibt bei späteren Kalibrierungen unverändert. Die normale Anzeige rundet mm auf ganze Zahlen, cm auf eine und m auf zwei Nachkommastellen. Die Schweizer Schreibweise rundet auf den nächsten Millimeter.
- Die native PDF-Annotation hat `/Subtype /Line`, `/IT /LineDimension`, Endzeichen `/Slash`, die projizierten Linienenden in `/L`, eine Messdefinition in `/Measure` und die Masszahl in `/Contents`. Die normale Darstellung `/AP /N` zeichnet beide Hilfslinien, Begrenzungsstriche, Masslinie und Schrift im selben Objekt. Das Druckflag ist gesetzt. Die Seite behält ihren ursprünglichen Inhaltsstrom.
- Ein einzelner PDF-Wert für die Hilfslinienlänge kann zwei unterschiedlich weit entfernte Messpunkte nicht beschreiben. Das zusätzliche Wörterbuch `/PAEDimension` enthält daher die ursprünglichen Punkte, den Versatz, die Ausrichtung, die Einheit, die Schreibweise und den Massstab. Dezimalstrings in diesen privaten Feldern vermeiden Rundungsverluste durch die 32-Bit-Gleitkommazahlen von MuPDF.js 1.28.6. Standardfelder wie `/L` bleiben numerisch.
- Andere PDF-Programme können die Darstellung anzeigen und mit aktivierten Annotationen drucken. Beim Bearbeiten in Fremdprogrammen können eigene Felder oder die Darstellung verloren gehen. Fremde Linien und Linien mit fehlenden oder widersprüchlichen Messpunkten bleiben im Editor geschützt. Für verzerrte Scans gibt es keine Entzerrung. Pro Messung gilt derselbe Massstab in beiden Achsen.

## Prüfung

Im GitHub-Artefakt `browser-preview-and-test-evidence` enthält `artifacts/dimensions.pdf` zwei Bemassungen sowie eine vorhandene Notiz und einen Link. Die erste Seite mit eingeblendeten Annotationen öffnen und in der Druckvorschau mit markierten Kommentaren prüfen. Die erwarteten Masszahlen sind **2.70 m** und **2.70⁵**. Im Editor über die Liste eine Bemassung auswählen, den mittleren Griff ziehen und danach einen Messpunkt ändern. Erst der zweite Schritt ändert die Masszahl. Löschen und Rückgängig betreffen nur das gewählte Objekt.

Die automatischen Prüfungen erzeugen ausschliesslich synthetische PDFs.

```sh
npm test -- tests/dimension.test.ts
npm run test:e2e -- tests/e2e/dimension.spec.ts
```

Der Browsertest erzeugt zusätzlich `plan-dimensions-browser.pdf`, `plan-dimensions-browser.png` und `plan-dimensions-touch.png`. Für eine unabhängige Kontrolle der Anzeige mit Poppler und der Druckausgabe mit Ghostscript eignen sich folgende Befehle.

```sh
pdftoppm -f 1 -l 1 -singlefile -r 144 -png artifacts/dimensions.pdf artifacts/dimensions-view
gs -q -dSAFER -dBATCH -dNOPAUSE -dFirstPage=1 -dLastPage=1 -dPrinted=true -dShowAnnots=true -sDEVICE=png16m -r144 -sOutputFile=artifacts/dimensions-print.png artifacts/dimensions.pdf
```
