# Werkzeugwechsel und native Textkommentare

## Bedienung

Escape beendet ein Zeichenwerkzeug und aktiviert die Auswahl. Ein noch nicht abgeschlossener Strich wird verworfen; es entsteht keine PDF-Annotation. Ist die Auswahl bereits aktiv, hebt Escape die Auswahl auf. Ein geöffnetes Menü beziehungsweise Kontextmenü wird zuerst geschlossen. Nicht übernommene Objekteigenschaften bleiben erhalten; Escape speichert keine Texteingabe.

Neue Zeichnungen, Notizen und Textfelder werden nicht automatisch ausgewählt. Das verwendete Werkzeug bleibt aktiv. Einfügen kopierter Objekte, Gruppenbewegung und explizite Objektauswahl behalten ihre eigenen Auswahlregeln.

Das Textfeldwerkzeug öffnet nach Klick oder Touch auf der aktiven Seite den Dialog **Textkommentar erstellen**. Vor Bestätigung wird kein natives Objekt angelegt. Der Dialog startet mit einem leeren, fokussierten mehrzeiligen Eingabefeld; Enter fügt einen Zeilenumbruch ein. Textfarbe, Hintergrundfarbe, Transparenz und Schriftgröße werden unabhängig vom Textinhalt als lokale Voreinstellungen behalten. PDF-Inhalte werden dafür nicht in Browser-Persistenz geschrieben.

**OK** erzeugt die FreeText-Annotation an der gespeicherten PDF-Position und lässt das Textfeldwerkzeug aktiv. Leerraum allein ist kein gültiger Kommentar. **Abbrechen** verwirft die Eingabe ohne PDF-Änderung oder Undo-Eintrag. Escape verwirft den Dialog ebenfalls und wechselt zusätzlich zur Auswahl. Bei einem Erstellungsfehler bleiben Eingabe und Dialog erhalten. Während der Erstellung wird ein zweiter Auftrag verhindert.

Mit synthetischer PDF im Chromium-Test aufgenommen: [Dialog bei 390 × 844](images/text-comment-dialog-mobile.png), [Dialog bei reduziertem Platz von 390 × 450](images/text-comment-dialog-keyboard.png). Der reduzierte Viewport prüft den verfügbaren Platz bei eingeblendeter Tastatur; eine echte Android-Bildschirmtastatur wird damit nicht emuliert. Tab und Shift+Tab bleiben bei den aktivierten Dialogfeldern.

## Bestehende Textfelder und Haftnotizen

Im Auswahlwerkzeug öffnet **Rechtsklick / Langdruck → Bearbeiten** denselben Dialog mit dem bisherigen Text. Er unterstützt native `FreeText`- und einfache `Text`-Annotationen, jeweils nur als einzelne bearbeitbare Auswahl. **Übernehmen** aktualisiert das vorhandene Objekt und erhält dessen ID; es entsteht keine Kopie. Unverändertes Bestätigen und Abbrechen schreiben keine PDF- oder Undo-Operation. Leerer Haftnotiztext bleibt wie im bisherigen Eigenschaften-Editor erlaubt. Der Editierstil ist ein eigener Entwurf und verändert die gespeicherten Erstellungsvorgaben nicht. [Kontextmenü, Auswahlregeln und Prüfung](CONTEXT_CLIPBOARD.md#texte-direkt-bearbeiten-issue-18).

## Größe mit dem Auswahlwerkzeug ändern

Ein einzelnes bearbeitbares Textfeld auswählen und mit Maus, Stift oder Finger an einem der vier Eckgriffe ziehen. Die diagonal gegenüberliegende Ecke dient als Anker. Breite und Höhe lassen sich unabhängig einstellen. Text und Hintergrund zeigen die neue Größe schon während des Ziehens.

Beim Schmalerziehen bricht der Text mit der eingestellten Schriftgröße um. Braucht er weitere Zeilen, wächst das Feld in Zugrichtung. Am Seitenrand begrenzt der Platz für den vollständigen Text die Bewegung. Wer gezielt zusätzlichen Platz in der Höhe lässt, behält ihn auch nach einer späteren Textänderung. Ein längerer Kommentar kann darüber hinaus wachsen und nach dem Kürzen auf die gewählte Höhe zurückgehen.

Loslassen übernimmt die gesamte Größenänderung als einen Rückgängig-Schritt. Escape oder ein zweiter Finger bricht die laufende Geste ab. Nach dem Speichern und erneuten Öffnen stehen die vier Griffe wieder zur Verfügung.

## PDF-Geometrie und Speicherung

Die Schriftmetriken und die automatische Textfeldgröße werden im PDF-Adapter berechnet, unabhängig von CSS-Zoom und Pixeldichte. Explizite Leerzeilen sowie automatische Umbrüche werden bei Höhe und Breite berücksichtigt. Der Klickanker wird über die vorhandene Seitentransformation in kanonischen PDF-Koordinaten gespeichert; das Layout berücksichtigt gedrehte und beschnittene Seiten. Nahe Seitenrändern wird die Box innerhalb der nutzbaren Seite angeordnet.

Die Speicherung erfolgt weiterhin als natives `/Subtype /FreeText` mit Textinhalt und Appearance-Stream. Textfarbe und Schriftgröße gehören zur Default Appearance (`/DA`); die FreeText-Hintergrundfarbe nutzt `/C`, nicht die von MuPDF für FreeText nicht unterstützte InteriorColor-API. Transparenz des Hintergrunds bedeutet keine Füllfarbe, nicht Unsichtbarkeit des Textes. MuPDF erzeugt die umgebrochene native Textdarstellung; eine äußere PDF-Form ergänzt Hintergrund und Innenabstand anhand der gemessenen Ascender-/Descender-Ausdehnung. Der originale Inhalt einschließlich expliziter Leerzeilen bleibt in `/Contents` erhalten, ohne Umwandlung in ein Bild oder Einbrennen in den Seiteninhalt. Der private Marker lautet `/PDFAnnotationEditorAutoSize 1`.

Zusammengesetzte und zerlegt eingegebene Umlaute sehen im PDF gleich aus. Der ursprüngliche Unicode-Text bleibt im Kommentarfeld erhalten. Für technische Zeichen wie **⌀, Ø, ≥, ≤, ±, ² und ³** nutzt der Editor die tatsächlichen Breiten der PDF-Glyphen. Für das Durchmesserzeichen bringt er einen einbettbaren Auszug aus Noto Sans Symbols mit. Eingebettete Schriften importierter einfacher Textfelder werden bei der Bearbeitung wiederverwendet, sofern ihre Schriftressource lesbar ist. [Schriftlizenz](../THIRD_PARTY_NOTICES.md#noto-sans-symbols)

Eigene automatisch dimensionierte Textfelder tragen einen dokumentinternen Marker, damit Text-/Schriftänderungen auch nach Export und erneutem Öffnen die Größe anpassen können. Bei manuell dimensionierten Feldern steht die gewählte Breite im nativen Rechteck und die gewünschte Mindesthöhe in `/PDFAnnotationEditorPreferredHeight` in sichtbaren Seitenpunkten. Einfache fremde FreeText-Annotationen übernehmen dieses Verhalten beim ersten Ziehen an einer Ecke. Für RichText-, Callout- und geschützte Annotationen gelten die bestehenden Bearbeitungsbeschränkungen. Undo/Redo und Export verwenden die bestehenden atomaren PDF-Operationen. Die separate Annotationsdarstellung erhält den zwischengespeicherten Planhintergrund.

## Grenzen und Prüfung

Der Inhalt ist auf 10.000 Zeichen, die Schriftgröße auf 6–96 pt begrenzt. Ein Text muss bei der gewählten Größe auf die aktuelle Seite passen; andernfalls meldet der Dialog einen Fehler, statt Text still abzuschneiden. Die eingebauten MuPDF-Schriften unterstützen nicht jedes Zeichen; fehlende Glyphen, beispielsweise manche CJK-Zeichen oder Emoji, führen ebenfalls zu einer verständlichen Fehlermeldung und vollständig zurückgerollter PDF-Operation. Die Eingabe bleibt im Dialog erhalten. Weitere frei wählbare Schriftfamilien und eine vollständige Abnahme aller Schriftsysteme sind nicht enthalten.

Die automatisierten Prüfungen umfassen Werkzeug-Escape und Zeichnungsabbruch, wiederholte Striche ohne Auswahl, leeren Textdialog, mehrzeilige Eingabe, Farben, Transparenz, Abbrechen ohne PDF-/Historienänderung, wiederholtes Platzieren, native Speicherung und erneutes Öffnen sowie die bestehenden Gruppen-/Clipboard-/Export-/Zoom-/Pan-Regressionen. Die tatsächlichen Ergebnisse und Plattformpakete werden im zugehörigen Pull Request dokumentiert. Eine erfolgreiche Cloud-Prüfung ersetzt keine manuelle Prüfung der Android-Tastatur beziehungsweise der installierten Desktop-System-WebViews. Adobe Acrobat steht in der Cloud nicht zur Verfügung; eine entsprechende Interoperabilitätsabnahme wird nicht behauptet.
