# Bemassungen in Plänen

Die [Bedienungsanleitung](../README.md#pläne-bemassen) erklärt das Kalibrieren und Platzieren. Jede bestätigte Strecke und jede Fläche erzeugen je einen Eintrag in der Annotationsliste der Seite. Das Setzen des Massstabs ist ein eigener rückgängig machbarer Schritt. Eine Referenzstrecke erzeugt keine Annotation.

## Kette

Im Modus **Kette** zuerst die Messrichtung wählen. Bei **Parallel zur Strecke** bestimmen die ersten beiden Messpunkte die Achse, auch wenn ein späterer Punkt vor dem ersten liegt. Bei **Horizontal** oder **Vertikal** gilt die jeweilige Achse in der aktuellen Ansicht. Die Vorschau ordnet die Punkte nach ihrer Projektion auf die Achse. Zwei Punkte an derselben Achsenposition zählen nur einmal. Die ursprünglichen Messpunkte bleiben die Enden der Hilfslinien.

Der Pfeil neben **Fertig** und die **Rücktaste** nehmen den letzten Klick oder Tipp zurück, unabhängig von der Sortierung. Mit **Fertig** oder **Enter** die bestätigten Punkte übernehmen. Die Position des Mauszeigers zählt dabei nicht mit. Ein weiterer Klick oder Tipp legt den gemeinsamen Versatz fest. Bis dahin verwirft **Esc** oder **×** den Entwurf. **Rückgängig** kehrt während der Platzierung zur Punkterfassung zurück.

Bei den Positionen 0, 1.20, 3.00 und 5.40 m entstehen **1.20 m**, **1.80 m** und **2.40 m**. Die Berechnung verwendet ungerundete Projektionen. Erst die Masszahl wird gerundet. Bei kurzen Teilstrecken weicht die Beschriftung den Hilfslinien aus und verteilt sich bei Bedarf auf mehrere Zeilen. Am Blattrand in der Vorschau genug Platz dafür lassen. Jede Masslinie enthält beide Hilfslinien. So bleibt nach dem Verschieben oder Löschen eines Teilmasses die Hilfslinie des Nachbarn vollständig erhalten.

Die Erstellung belegt einen Schritt für **Rückgängig** und **Wiederholen**. Danach lässt sich jedes Teilmass separat ändern, verschieben, kopieren oder löschen. Beim Verschieben eines Messpunkts bleibt die ursprüngliche Messrichtung des Teilmasses erhalten. Beschriftungen der Nachbarobjekte werden dabei nicht neu angeordnet.

## Flächen

Im Modus **Fläche** den Umriss im oder gegen den Uhrzeigersinn abgehen. Die gestrichelte Linie zeigt die Schliesskante. Der Mauszeiger zählt für die Vorschau mit. **Fertig** und **Enter** verwenden nur bestätigte Punkte. Ein Tipp auf den grünen Startpunkt schliesst das Polygon ebenfalls. Bei einer Überschneidung bleibt der Entwurf erhalten. Mit der Rücktaste, dem Pfeil neben **Fertig** oder **Rückgängig** lassen sich Punkte einzeln zurücknehmen.

Mindestens drei unterschiedliche Eckpunkte müssen eine positive Fläche einschliessen. Einbuchtungen sind möglich. Kanten dürfen sich weder kreuzen noch überdecken. Für die Prüfung aller Kantenpaare sind pro Umriss bis zu 512 Eckpunkte möglich. Aussparungen im Innern und eine separate Umfangsmessung sind nicht enthalten.

Nach der Auswahl ändert das Ziehen an den runden Griffen den Umriss. Das Plus in der Kantenmitte fügt per Klick oder Tipp einen Punkt ein, beim Ziehen direkt an der neuen Position. Bei kurzen Kanten hineinzoomen, bis das Plus sichtbar ist. Rechtsklick oder langes Drücken auf einen runden Griff öffnet **Eckpunkt entfernen**. Ungültige Änderungen lassen die gespeicherte Form unverändert. Die automatische Beschriftung folgt dem Umriss, bis sie separat verschoben wird. Über die Füllung lässt sich die ganze Markierung verschieben.

Die Berechnung verwendet den Betrag der vorzeichenbehafteten Polygonfläche in ungedrehten PDF-Koordinaten. Bei Massstab 1:n wird dieser Wert mit `(UserUnit × 25.4 / 72 × n / 1000)²` multipliziert. Erst die Anzeige in m² wird auf zwei Nachkommastellen gerundet. Das Rechteck mit 5.40 × 2.70 m ergibt **14.58 m²**. Eine L-Form von 4 × 3 m mit einer fehlenden Ecke von 2 × 1 m ergibt **10.00 m²**.

Jede Fläche ist eine native PDF-Annotation mit `/Subtype /Polygon`, `/IT /PolygonDimension`, numerischen `/Vertices`, `/Measure`, `/Contents` und Druckflag. Der Darstellungsstrom `/AP /N` zeichnet den Umriss, die Füllung mit 14 % Deckkraft und die Zahl auf weissem Grund. Das Wörterbuch `/PAEArea` Version 1 speichert die ursprünglichen Punkte, den Massstab, `UserUnit`, die Drehung bei der Erstellung und gegebenenfalls den Versatz sowie den verschobenen Textmittelpunkt. Dezimalstrings erhalten die Genauigkeit. Das Verschieben ändert nur den Versatz. Die Standardfelder enthalten die aktuelle Position. Fremde Polygone und Objekte mit fehlenden oder widersprüchlichen Geometriedaten bleiben geschützt.

## Berechnung und Speicherung der Masslinien

- Messpunkte und Versatz liegen in ungedrehten PDF-Koordinaten. Die Umrechnung berücksichtigt CropBox und `UserUnit`. Bei einem Massstab von 1:n entspricht ein PDF-Punkt auf dem Plan `25.4 / 72 × n` mm in der Realität. Die Kalibrierung verwendet die direkte Distanz der Referenzpunkte. Horizontal und vertikal beziehen sich auf die Ansicht beim Erstellen. Bei späterer Seitendrehung dreht die Bemassung mit.
- Das Seitenobjekt speichert den aktuellen Massstab unter `/PAEScale`. Jede Bemassung hat einen eigenen Massstab und bleibt bei späteren Kalibrierungen unverändert. Die normale Anzeige rundet mm auf ganze Zahlen, cm auf eine und m auf zwei Nachkommastellen. Die Schweizer Schreibweise rundet auf den nächsten Millimeter.
- Die native PDF-Annotation hat `/Subtype /Line`, `/IT /LineDimension`, Endzeichen `/Slash`, die projizierten Linienenden in `/L`, eine Messdefinition in `/Measure` und die Masszahl in `/Contents`. Die normale Darstellung `/AP /N` zeichnet beide Hilfslinien, Begrenzungsstriche, Masslinie und Schrift im selben Objekt. Das Druckflag ist gesetzt. Die Seite behält ihren ursprünglichen Inhaltsstrom.
- Ein einzelner PDF-Wert für die Hilfslinienlänge kann zwei unterschiedlich weit entfernte Messpunkte nicht beschreiben. Das zusätzliche Wörterbuch `/PAEDimension` enthält daher die ursprünglichen Punkte, den Versatz, die Ausrichtung, die Einheit, die Schreibweise und den Massstab. Dezimalstrings in diesen privaten Feldern vermeiden Rundungsverluste durch die 32-Bit-Gleitkommazahlen von MuPDF.js 1.28.6. Standardfelder wie `/L` bleiben numerisch.
- Teilmasse mit einer eigenen Projektionsachse oder einer versetzten Beschriftung verwenden `/PAEDimension` Version 2. `/Axis` enthält den Einheitsvektor in ungedrehten PDF-Koordinaten. `/LabelRow` zählt die Textzeilen oberhalb der Linie ab 0 und unterhalb ab −1. Es gibt keine Verweise zwischen den Annotationen. Einzelmasse verwenden weiterhin Version 1. In der Editorversion 0.1.5 ist die Darstellung von Version 2 sichtbar und schreibgeschützt.
- Andere PDF-Programme können die Darstellung anzeigen und mit aktivierten Annotationen drucken. Beim Bearbeiten in Fremdprogrammen können eigene Felder oder die Darstellung verloren gehen. Fremde Linien und Linien mit fehlenden oder widersprüchlichen Messpunkten bleiben im Editor geschützt. Für verzerrte Scans gibt es keine Entzerrung. Pro Messung gilt derselbe Massstab in beiden Achsen.

## Prüfung

Im GitHub-Artefakt `browser-preview-and-test-evidence` enthält `artifacts/dimensions.pdf` zwei Bemassungen sowie eine vorhandene Notiz und einen Link. Die erste Seite mit eingeblendeten Annotationen öffnen und in der Druckvorschau mit markierten Kommentaren prüfen. Die erwarteten Masszahlen sind **2.70 m** und **2.70⁵**. Im Editor über die Liste eine Bemassung auswählen, den mittleren Griff ziehen und danach einen Messpunkt ändern. Erst der zweite Schritt ändert die Masszahl. Löschen und Rückgängig betreffen nur das gewählte Objekt.

Die automatischen Prüfungen erzeugen ausschliesslich synthetische PDFs.

```sh
npm test -- tests/dimension.test.ts tests/dimension-chain.test.ts tests/area.test.ts
npm run test:e2e -- tests/e2e/dimension.spec.ts tests/e2e/area.spec.ts
```

In `artifacts/dimension-chain.pdf` liegen die drei Teilmasse auf einer schrägen Linie. Nach dem Öffnen im Editor die mittlere Masszahl wählen und einen runden Griff ziehen. Die beiden anderen Werte müssen unverändert bleiben. Anschliessend das mittlere Mass löschen und die verbleibenden Hilfslinien kontrollieren. Die Druckvorschau mit Annotationen muss alle drei Masse des ursprünglichen Beispiels zeigen.

In `artifacts/areas.pdf` die erste Seite in einem PDF-Viewer öffnen und mit aktivierten Annotationen drucken. Das rote Rechteck muss **14.58 m²** und die blaue L-Form **10.00 m²** zeigen. Die schwarze Linie und die grüne Fläche müssen durch die Füllung sichtbar bleiben. Im Editor eine Fläche auswählen, die Zahl verschieben und eine Ecke ändern. Nur der zweite Schritt ändert die Zahl. Speichern und die PDF erneut öffnen. Beide Flächen müssen einzeln bearbeitbar bleiben.

Der Browsertest erzeugt zusätzlich `plan-dimensions-browser.pdf`, `plan-dimensions-browser.png`, `plan-dimensions-touch.png`, `dimension-chain-browser.pdf`, `dimension-chain-preview.png`, `dimension-chain-touch.png`, `area-browser.pdf`, `area-preview.png`, `area-edit.png` und `area-touch.png`. Für eine unabhängige Kontrolle der Anzeige mit Poppler und der Druckausgabe mit Ghostscript eignen sich folgende Befehle.

```sh
pdftoppm -f 1 -l 1 -singlefile -r 144 -png artifacts/dimensions.pdf artifacts/dimensions-view
gs -q -dSAFER -dBATCH -dNOPAUSE -dFirstPage=1 -dLastPage=1 -dPrinted=true -dShowAnnots=true -sDEVICE=png16m -r144 -sOutputFile=artifacts/dimensions-print.png artifacts/dimensions.pdf
pdftoppm -f 1 -l 1 -singlefile -r 144 -png artifacts/dimension-chain.pdf artifacts/dimension-chain-view
gs -q -dSAFER -dBATCH -dNOPAUSE -dFirstPage=1 -dLastPage=1 -dPrinted=true -dShowAnnots=true -sDEVICE=png16m -r144 -sOutputFile=artifacts/dimension-chain-print.png artifacts/dimension-chain.pdf
pdftoppm -f 1 -l 1 -singlefile -r 144 -png artifacts/areas.pdf artifacts/areas-view
gs -q -dSAFER -dBATCH -dNOPAUSE -dFirstPage=1 -dLastPage=1 -dPrinted=true -dShowAnnots=true -sDEVICE=png16m -r144 -sOutputFile=artifacts/areas-print.png artifacts/areas.pdf
```
