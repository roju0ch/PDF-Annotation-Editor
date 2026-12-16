# Kontextmenü und Annotations-Zwischenablage

Im Werkzeug **Auswählen / Verschieben**:

- Rechtsklick oder etwa 600 ms lang drücken **innerhalb der gesamten Auswahlbox**: **Kopieren**, **Ausschneiden**, **Löschen**. Die gesamte bestehende Auswahl bleibt erhalten; die Linie selbst muss nicht getroffen werden. Bei mehreren ausgewählten Objekten gilt der gemeinsame sichtbare Rahmen, einschließlich der Lücken dazwischen. Die bestehende Auswahl hat innerhalb dieses Rahmens Vorrang vor anderen darunterliegenden Objekten. Außerhalb des Rahmens wird ein getroffenes, noch nicht ausgewähltes bearbeitbares Objekt zuerst ausgewählt.
- Rechtsklick oder lang drücken auf freie Blattfläche **außerhalb der Auswahlbox**: **Einfügen**, **Alle Kommentare markieren**. Einfügen ist ohne kopierten Inhalt deaktiviert.
- Das Menü bleibt im sichtbaren Browserbereich. Es öffnet sich auch während eines laufenden Kopiervorgangs; Aktionen bleiben bis zu dessen Abschluss deaktiviert. Escape, Schließen oder ein Klick außerhalb schließen es. Pfeiltasten/Home/End navigieren im Menü.
- Bewegung von mehr als 8 CSS-Pixeln, Loslassen, Abbruch, Escape, Zoom oder ein zweiter Finger stoppen die Langdruck-Erkennung. Das Öffnen des Menüs verwirft nur die laufende Geste, ohne Annotationen zu verschieben.
- Strg+A/C/X/V (auch Cmd) wählen aus, kopieren, schneiden aus und fügen ein. Eingaben in Text-/Eigenschaftsfeldern sind davon ausgenommen. Die vorhandenen Kürzel für Undo/Redo/Download bleiben erhalten.

## Texte direkt bearbeiten (Issue #18)

Bei genau einem bearbeitbaren Textfeld (`FreeText`) oder einer unterstützten Haftnotiz (`Text`) steht **Bearbeiten** vor Kopieren/Ausschneiden/Löschen. Rechtsklick beziehungsweise derselbe 600-ms-Langdruck funktioniert auf dem Objekt oder innerhalb seines vorhandenen Auswahlrahmens. Ein bisher nicht ausgewähltes Objekt wird zuerst ausgewählt. Innerhalb einer Mehrfachauswahl hat der Gruppenrahmen weiterhin Vorrang; dort erscheint kein mehrdeutiges Einzelobjekt-Bearbeiten. Freihand, Bilder, gesperrte Objekte und geschützte RichText-/Callout-Textfelder erhalten keinen Bearbeiten-Eintrag.

Der vorhandene Textdialog öffnet sich unmittelbar vorausgefüllt, ohne die Annotationsliste einzublenden. Textfelder bieten Schriftgröße, Textfarbe und Hintergrundfarbe/Transparenz; Haftnotizen ihren Text und ihre Notizfarbe. Der Text erhält den Fokus, Tab/Shift+Tab bleiben im Dialog, nach dem Schließen erhält die PDF-Arbeitsfläche den Fokus zurück. **Übernehmen** sendet nur geänderte Eigenschaften an die bestehende native Objekt-ID. Unverändertes Bestätigen, **Abbrechen** und Escape schreiben keinen Undo-Eintrag. Fehler lassen Eingabe und Dialog bestehen. Editierentwürfe verändern keine Voreinstellungen für neue Textfelder.

[Bearbeitungsdialog im Chromium-Touchtest bei 390 × 450 Pixeln](images/context-edit-touch.png), ausschließlich mit synthetischer PDF aufgenommen. Der reduzierte Viewport prüft begrenzten Platz, ohne eine echte Android-Bildschirmtastatur zu emulieren.

Automatische Größenänderung bleibt auf entsprechend markierte eigene Textfelder beschränkt; fremde Textfelder behalten ihre Abmessungen. Der native Update-/Undo-/Exportpfad wird wiederverwendet. Die bestehenden Schutzmechanismen gegen Fingerbewegung, Zweitfinger, Escape und Zoom/Pan bleiben erhalten. `tests/e2e/context-edit.spec.ts` prüft Desktop-Zugriff, Auswahlrahmen, native IDs, Undo/Redo/Export/Reopen, Gruppen und geschützte Objekte sowie Chromium-Touch. Touch-Ereignisse sind emuliert; reale Android-Tastatur, System-WebViews und macOS-Zwei-Finger-Sekundärklick bleiben am Gerät zu prüfen.

## Einfügeposition und Lebensdauer

Die linke obere Ecke des Gruppenrahmens wird an die Kontextmenü-Position gesetzt. Strg+V verwendet die letzte Mausposition auf der aktiven PDF-Seite, ansonsten die Mitte des sichtbaren Bereichs, auf das Blatt begrenzt. Abstände und Größen der Gruppe bleiben in Seitenansichtskoordinaten erhalten. Kopierte Textfelder behalten auch ihre individuelle Drehung relativ zur Seite.

Die Kopie ist eine unabhängige Momentaufnahme. Spätere Änderungen am Original verändern sie nicht. Einfügen lässt sich beliebig wiederholen. Auch ein erst nach dem Kopieren geöffnetes Ziel kann die letzte vollständige Kopie verwenden.

- **Windows, macOS und Linux** teilen die Kopie zwischen den Dokumentfenstern desselben App-Prozesses. Schließen des Quellfensters lässt die Kopie bestehen, Beenden des Prozesses verwirft sie.
- **Browser-Tabs** derselben App-Version, Origin und Speicherpartition teilen einen `SharedWorker`. Er hält die Kopie im Speicher und informiert verbundene Tabs über die Verfügbarkeit. Erst beim Einfügen liefert er die PDF über einen eigenen Antwortkanal. Der letzte Tab gibt die Kopie beim Verlassen der Seite frei. Auch das Neuladen des einzigen Tabs oder das Beenden des Workers durch den Browser kann die Sitzung beenden. Bei fehlender oder blockierter Unterstützung nennt die Statuszeile die Beschränkung auf den aktuellen Tab.
- **Installierte Android-, iOS- und iPadOS-App** verwenden die lokale Zwischenablage im aktuellen Fenster. Eine andere PDF im selben Fenster öffnen und per Langdruck auf freie Blattfläche einfügen. Ein Neustart verwirft die Kopie.

Die App legt dafür keine Dateien und keine Einträge im Browser-Speicher an. Es gibt keinen Austausch zwischen installierter App und Browser, separaten Prozessen, Browserprofilen oder Geräten. Die bestehende Textauswahl und das Bearbeiten von Textfeldern verwenden weiterhin die normale Textzwischenablage.

### Annotation oder Screenshot

**Einfügen** im Blattmenü holt immer die Annotationskopie. **Bild aus Zwischenablage** fordert ausdrücklich ein externes PNG oder JPEG an. Beim Kopieren von Annotationen versucht die App synchron, einen alten Screenshot durch eine inhaltsleere Markierung zu ersetzen. Bei Erfolg hat ein danach kopiertes Bild im nativen Einfügeereignis Vorrang. Verweigert das System die Markierung, ist das Alter eines Bildes nicht feststellbar. Dann bevorzugt Strg/Cmd+V auf dem Blatt die App-Kopie. Für das Bild den eigenen Menüpunkt verwenden. Es gibt keine vorsorgliche Abfrage der Systemzwischenablage. [Details zur Bildfunktion](IMAGE_ANNOTATIONS.md).

Auswahl/Kopieren verändert die PDF nicht. Ausschneiden entfernt die ausgewählten Objekte als eine Undo-Operation; Einfügen erzeugt die gesamte Gruppe als eine weitere Undo-Operation. Undo stellt beim Ausschneiden alle Objekte wieder her bzw. entfernt beim Einfügen alle neu erzeugten Objekte. Die Zwischenablage bleibt dabei verfügbar. **Löschen** entfernt die gesamte Auswahl ebenfalls als eine Undo-Operation, ohne die Zwischenablage zu ändern. Rückgängig stellt alle gelöschten Objekte gemeinsam wieder her.

## Native PDF-Umsetzung

Der MuPDF-Worker erstellt eine eigenständige PDF mit einer leeren Seite. Sie enthält das Koordinatensystem der Quelle (MediaBox, CropBox, Rotate und UserUnit), die ausgewählten nativen Annotation-Dictionaries und deren Appearance- und Ressourcenobjekte. Seiteninhalt und fremde Seitenressourcen werden nicht als Hintergrund kopiert. Direkte Seiten-, Popup- und Antwortverknüpfungen, Aktionen und alte Annotation-Identitäten entfallen. Die Version `PAE1` und die Objektzahl stehen im Katalog. MuPDF öffnet das Ergebnis vor der Übergabe und nochmals beim Einfügen. Es prüft die vollständige Auswahl einschließlich Objekttypen, Sperren und Geometrie. Der Empfänger ermittelt die Koordinaten aus der Kopie selbst. Beim Einfügen entstehen neue Objekte mit eigenen IDs im Zieldokument. Ink-Punkte, Rechtecke und Drehungen folgen der vorhandenen Transformation in die Zielseitenansicht.

Vor der Erstellung einer Kopie vergibt die gemeinsame Ablage eine laufende Nummer. Eine verspätete ältere Kopie kann eine neuere bestätigte Kopie nicht ersetzen. Desktop-Fenster übertragen Blöcke bis 256 KiB. Der Prozess prüft das aufrufende Fenster, die Nummer, die Reihenfolge und die Gesamtgröße. Eine unvollständige Übertragung bleibt vom letzten gültigen Inhalt getrennt. Bei einem Wechsel der Kopie während des Auslesens bricht das Einfügen ab. Erst nach der Bestätigung der vollständigen Übergabe darf Ausschneiden die Originale löschen.

Ausschneiden/Einfügen verwenden jeweils eine MuPDF-Journaloperation. Ungültige Gruppen oder fehlgeschlagene Einfügungen werden vollständig zurückgenommen. Export-Replay berücksichtigt auch mehrere durch einen Paste erzeugte IDs, einschließlich späterer Änderungen, Löschung, Undo/Redo und neuer Historienzweige.

Grenzen: bearbeitbare Ink-, Text-, einfache FreeText- und Bildstempel-Annotationen; geschützte oder nicht unterstützte Typen werden weder kopiert noch mit „Alle Kommentare markieren“ ausgewählt. Zwischenablage-PDF maximal 20 MiB einschließlich Ressourcen. Keine vollständige Kompatibilitätszusage für beliebige Drittanbieter-Sonderdaten oder Schriften.

## Auswahlbox als Kontextfläche

Die Kontextfläche und der gemeinsame Gruppenrahmen verwenden dieselben Grenzen in PDF-Koordinaten. Sie gelten für bearbeitbare ausgewählte Objekte auf der aktiven Seite und folgen Zoom, Seitendrehung und CropBox. Präzise Stricherkennung beim normalen Auswählen und Ziehen bleibt bestehen.

Im Auswahlwerkzeug wartet die Touch-Steuerung auf kurzes Tippen, Ziehen oder Langdruck. Dadurch wählt ein Langdruck auf einem anderen Objekt innerhalb der Auswahlbox dieses nicht versehentlich aus. Kleine Fingerbewegungen innerhalb der Langdruck-Toleranz verschieben die Seite nicht. Kurzes Tippen wählt eine Annotation aus. Bewegung über 8 CSS-Pixel verhindert das Menü und startet auf freier Fläche das Scrollen oder auf einer bearbeitbaren Annotation das Ziehen. Ein zweiter Finger bricht die wartende Geste ab.

Drei zusätzliche Browsertests prüfen freie Stellen in der Box einer diagonalen Linie, Lücken in einer Gruppe, ein anderes und ein gesperrtes Objekt unter dem Rahmen, unveränderte Auswahl, Löschen/Undo, die weiterhin freie Fläche außerhalb sowie eine gedrehte CropBox bei Zoom. Chromium-Touch prüft Langdruck mit leichtem Fingerzittern, kurzes Tippen und Abbruch durch Bewegung/zweiten Finger. Die Mausfälle laufen auch in Firefox. Abschließende Testzahlen und CI-Links stehen im PR.

![Kontextmenü in der gemeinsamen Auswahlbox](images/context-box-touch.png)

## Fenster- und Tabwechsel prüfen (Issue #37)

1. Zwei unterschiedliche Test-PDFs verwenden. In A mehrere Markierungen einschließlich eines Bildes auswählen und kopieren. B erst danach öffnen, A schließen und in B auf einer gedrehten Seite zweimal einfügen. Eine Kopie bearbeiten, exportieren und wieder öffnen. Die andere Kopie muss unverändert bleiben.
2. A erneut öffnen. Eine Gruppe in B ausschneiden und in A einfügen. In B rückgängig machen. Die eingefügte Gruppe in A muss erhalten bleiben. Anschließend in A rückgängig machen und wiederholen.
3. Nach dem Schließen aller App-Tabs beziehungsweise dem Beenden der App eine neue Sitzung starten. **Einfügen** muss ohne neue Kopie deaktiviert sein.

Die Tests in `tests/clipboard.test.ts` und `tests/e2e/clipboard.spec.ts` prüfen unter anderem Export, neue IDs, Bearbeitbarkeit, spät geöffnete Tabs und verzögertes Ausschneiden. `images.spec.ts` prüft auch eine blockierte Systemmarkierung. `desktop-windows.spec.ts` simuliert eine unterbrochene IPC-Übertragung. `external-open.spec.ts` prüft den mobilen PDF-Wechsel mit simulierten Plattformbrücken. Die [Desktop-Diagnose](MULTIPLE_WINDOWS.md) verwendet zwei native Fenster. Die aktuellen Ergebnisse und offenen Geräteprüfungen stehen im Pull Request.

## Frühere Prüfungen

Ergänzung **Löschen im Kontextmenü**: Typecheck, Lint und vier gezielte Chromium-Browsertests bestanden. Per Rechtsklick drei von fünf Objekten gelöscht, Download mit nativen PDF-Objekten geprüft (übrige Objekte und andere Seite unverändert), Gruppe mit einem Undo/Redo wiederhergestellt/erneut gelöscht und zuvor kopierte fünf Objekte anschließend unverändert eingefügt. Bei 390 × 844 per Langdruck geöffnet und per simuliertem Touch-Tap alle fünf Objekte gelöscht; ein Undo stellt die Gruppe wieder her. Aktuelles CI-Ergebnis steht im zugehörigen PR.

Codex Cloud:

- TypeScript/Produktionsbuild und ESLint bestanden.
- 34 Unit-/Integrationstests: unveränderte Momentaufnahme, native Eigenschaften/Appearance, Gruppen-Cut/Paste und Undo/Redo, Rücknahme fehlgeschlagener Operationen, ID-Abbildung nach Historienzweig und wiederholtem Export, gedrehte Zielseite und individuelle FreeText-Rotation.
- 19 Chromium-Browsertests bestanden; zusätzliche Zwischenablage-Prüfungen nach Ergänzungen gezielt wiederholt.
- Rechtsklick-Menüs mit fünf ausgewählten Annotationen; zunächst deaktiviertes Einfügen; Copy/Paste und Cut/Undo/Redo als ganze Gruppe. Heruntergeladene PDF wieder eingelesen und die Positionen/Inhalte aller Kopien überprüft. Neue IDs und Appearance-Streams vorhanden; originale Objekte bleiben erhalten. Auch die tatsächlich gerenderten roten Pixel einer eingefügten Linie werden geprüft.
- Strg+A/C/X/V mit Seitenwechsel, gedrehter CropBox, normaler Texteingabe in den Eigenschaften und anschließender Verwendung der Zwischenablage nach PDF-Wechsel.
- Touch bei 390 × 844 mit echten Chromium-CDP-Ereignissen: lang drücken auf eine Auswahl und auf freie Fläche, kein versehentliches Verschieben, Menü innerhalb des Bildschirms, Abbruch bei Bewegung/zweitem Finger.
- CI prüft zusätzlich in Firefox Layout, Gruppenauswahl und Zwischenablage. Die beiden CDP-Touchtests werden dort ausdrücklich übersprungen. Abschließende CI-Links/Ergebnisse im PR.

| Auf einer Auswahl                                                | Auf freier Blattfläche                                          |
| ---------------------------------------------------------------- | --------------------------------------------------------------- |
| ![Kopieren und Ausschneiden](images/context-touch-selection.png) | ![Einfügen und alle Kommentare](images/context-touch-blank.png) |

Nur synthetische Test-PDFs. Touch-Emulation ersetzt keine Prüfung auf einem physischen Android-/iOS-Gerät. Keine neue Acrobat- oder native Desktop-Bedienprüfung. Die öffentliche [Browser-Vorschau](https://roju0ch.github.io/PDF-Annotation-Editor/) wird erst nach Review/Merge und erfolgreichem Pages-Workflow aktualisiert.

## Text der PDF-Seite

**Text auswählen** hat einen eigenen Kopierpfad. Der Worker gewinnt den markierten String und die Auswahlflächen gemeinsam aus der Textschicht der Seite. Strg/Cmd+C und **Text kopieren** schreiben diesen vorbereiteten String als Klartext. Die interne Objektkopie für Annotationen bleibt erhalten. Strg/Cmd+A markiert im Textwerkzeug den Seitentext. Eingabefelder behalten ihre normalen Tastenkürzel. Die Bedienung mit Maus und Auswahlgriffen ist in der [Bedienungsanleitung](../README.md#vorhandenen-pdf-text-kopieren) beschrieben.
