# PDF-Seiten auswählen, verschieben und löschen

Das **Seitensymbol** in der Hauptleiste öffnet die Seitenübersicht als überlagertes Menü. Die PDF-Arbeitsfläche bleibt bei geschlossenem Menü unverändert groß.

- Ein Klick auf eine Miniatur wählt diese Seite aus und zeigt sie an. **Strg + Klick** (macOS **Cmd + Klick**) fügt einzelne Seiten hinzu oder entfernt sie. **Umschalt + Klick** markiert den Bereich ab der zuletzt angeklickten Seite. Die Hauptansicht bleibt bei diesen Mehrfachauswahlen auf der angezeigten Seite.
- **Mehrfachauswahl** aktiviert auf Touchgeräten die Auswahl durch Antippen. Erneutes Antippen entfernt die Seite. Wischen über eine Miniatur scrollt die Liste. Ein Häkchen und eine grüne Fläche markieren ausgewählte Seiten. Ein blauer Rand und die Angabe **Angezeigt** kennzeichnen die aktuelle Seite. Oben steht die Anzahl der ausgewählten Seiten.
- Eine markierte Miniatur mit der Maus zur Einfügelinie ziehen. Auf Touchgeräten eine Miniatur etwa **0,4 Sekunden** halten und ziehen, im Auswahlmodus dazu den **Griff rechts** verwenden. Am Listenrand scrollt die Liste beim Ziehen automatisch. Escape, Abbruch der Berührung und Fokusverlust brechen die Geste ab.
- Die Auswahl wird in ihrer bisherigen Dokumentreihenfolge als zusammenhängende Gruppe eingefügt. Eine unmarkierte Miniatur lässt sich einzeln ziehen. **Vorher / Nachher** verschieben dieselbe Auswahl per Schaltfläche oder Tastatur. Bei verstreuten Seiten orientiert sich **Vorher** an der ersten und **Nachher** an der letzten ausgewählten Seite.
- **Ausgewählte Seiten löschen** zeigt die Anzahl vor der Bestätigung an. **Abbrechen** verwirft den Auftrag. Mindestens eine Seite muss im Dokument verbleiben. Nach dem Verschieben oder Löschen bleibt die angezeigte Seite aktiv, sofern sie erhalten bleibt. Sonst wird die nächste verbleibende Seite angezeigt, am Dokumentende die vorherige.
- **↶ 90° links / ↷ 90° rechts** dreht die aktuelle Seite. Miniatur und Hauptansicht werden aktualisiert und die Seite wird neu eingepasst. Die Drehung bleibt beim PDF-Export erhalten. Vier Drehungen ergeben wieder die ursprüngliche Ausrichtung.
- **PDF hinzufügen …** fügt alle Seiten einer ausgewählten PDF **am Ende** oder **nach der aktuellen Seite** ein. Anschließend wird die erste hinzugefügte Seite angezeigt. Mehrere Dateien können nacheinander hinzugefügt werden.
- Jede Gruppenverschiebung, Löschung, Drehung und jeder Import ist ein einzelner **Rückgängig-/Wiederholen**-Schritt. Offene Änderungen im Eigenschaftenformular müssen zuerst übernommen oder verworfen werden. Bei identischer Seitenreihenfolge entsteht kein Journal-Eintrag.
- **PDF herunterladen** exportiert die verbleibenden Seiten in der angezeigten Reihenfolge einschließlich importierter Seiten. Originaldateien werden nicht verändert. Ohne Export gehen Änderungen beim Schließen verloren.

## Eine PDF auf die Arbeitsfläche ziehen

Im leeren Fenster öffnet sich die abgelegte PDF direkt. Bei einem geöffneten Dokument zeigt der Dialog den Dateinamen der abgelegten PDF und die aktuelle Seitenposition im Ziel an.

- **Am Ende anhängen** ist vorausgewählt. Die Eingabetaste fügt alle Seiten am Dokumentende ein.
- **Nach der aktuellen Seite einfügen** übernimmt alle Seiten direkt hinter der beim Ablegen angezeigten Seite.
- **Als neues Dokument öffnen** wechselt im selben Fenster zur abgelegten PDF. Bei ungesicherten Änderungen fragt der Editor vorher nach.
- **Abbrechen** oder **Escape** belässt das Dokument unverändert.

Beide Einfügevarianten verwenden denselben Import wie **PDF hinzufügen …**. Bei einem Ziel mit drei Seiten und zwei neuen Seiten zeigt der Editor nach dem Anhängen Seite 4 von 5. Beim Einfügen nach Seite 2 zeigt er Seite 3 von 5. Markierungen bleiben auf ihren ursprünglichen Seiten. Erst ein manueller Export oder Speichervorgang schreibt eine Datei.

Pro Vorgang eine PDF ablegen. Während der Verarbeitung erst den Abschluss abwarten und die Datei dann erneut ablegen. Ein abgelehnter Import erhält das Dokument und den bisherigen Rückgängig-/Wiederholen-Verlauf.

![Auswahl beim Ablegen von Plan B auf Seite 2 von Plan A](images/pdf-drop.png)

## Erhalt der PDF-Objekte

Beim Umsortieren werden die Einträge im nativen PDF-Seitenbaum versetzt. Der Dokumentkatalog bleibt erhalten. Beim Wechsel zwischen Baumzweigen übernimmt die Seite ihre wirksamen Ressourcen, Seitenrahmen und Drehung. Drehungen ändern ausschließlich den nativen `/Rotate`-Wert der ausgewählten Seite und überschreiben dabei gegebenenfalls einen geerbten Wert. Seiteninhalt, CropBox und Annotationsdictionarys bleiben beim Drehen unverändert. PDF-Anzeigen berücksichtigen weiterhin die vorhandenen Annotationsflags (z. B. `NoRotate` für aufrechte Notizsymbole). Beim Import wird eine fehlende Quelldrehung explizit als 0° übernommen, damit sie keine Drehung vom Seitenbaum des Zieldokuments erbt. Der Import überträgt native Seitenobjekte und deren Ressourcen, Annotationen und Appearance-Streams mit einer gemeinsamen MuPDF-GraftMap. Kein Rastern oder Flattening. Nicht unterstützte Annotationen bleiben erhalten. Popup-/Antwortbeziehungen und interne Seitenverweise werden mitkopiert. Benannte interne Ziele der Quelldatei werden vor dem Kopieren zu expliziten Seitenzielen aufgelöst, damit gleiche Zielnamen unterschiedlicher PDFs nicht kollidieren. Importierte Lesezeichen werden unter dem Quelldateinamen zusammengefasst. Vorhandene explizite Seitenbeschriftungen bleiben den physischen Seiten zugeordnet; die Oberfläche zeigt Positionen ab 1.

Das Undo-Journal und der Export-Replay enthalten Seitenoperationen gemeinsam mit Annotationsänderungen. Importierte Annotations-IDs werden beim Export neu zugeordnet. Die Seitenauswahl verwendet die nativen Objekt-IDs des geöffneten Dokuments. Sie bleibt beim Umordnen und Scrollen erhalten. Beim Öffnen einer anderen PDF beginnt die Auswahl neu. Rastercache, Auswahl und laufende Annotationsgesten werden nach Strukturänderungen erneuert. Nur sichtbare Miniaturen und wenige benachbarte werden gerendert; die beim Ziehen erfasste Zeile bleibt bis zum Loslassen erhalten.

## PDFs mit Tags und Ebenen zusammenführen

Über **PDF hinzufügen …** und durch Ablegen können Sie auch zwei PDFs mit Tags, Ebenen oder beidem zusammenführen. Wählen Sie **Nach der aktuellen Seite einfügen** oder **Am Ende anhängen**. Rückgängig entfernt die eingefügten Seiten samt ihren Tags und Ebenen in einem Schritt.

**Tags** beschreiben zum Beispiel Überschriften, Tabellen und die Lesereihenfolge für Screenreader. Bei zwei getaggten PDFs fügt der Editor die logische Struktur der zweiten Datei an der entsprechenden Stelle ein. Liegt die Grenze mitten in einer zusammenhängenden Struktur wie einer Tabelle, kann der Editor die Seiten dort nicht sicher trennen. Wählen Sie dann eine andere Seite oder hängen Sie die PDF am Ende an.

Der Editor übernimmt die Struktur mit derselben MuPDF-GraftMap wie Seiten und Annotationen. Er vergibt neue Nummern für Verweise auf Seiten, Grafiken und Links im ParentTree. Doppelte Element-IDs im IDTree werden umbenannt und Verweise auf Tabellenüberschriften angepasst. Die Standardsprache der Quelle gilt für die eingefügten Strukturelemente. Die Kennzeichnung `/MarkInfo /Marked` bleibt nur dann aktiv, wenn beide Dokumente sie gesetzt haben. Seiten ohne Tags erhalten keine neuen Tags. Die Zusammenführung ist keine Prüfung der Barrierefreiheit oder PDF/UA-Konformität.

**Ebenen** bleiben als native PDF-Ebenen mit ihrer voreingestellten Sichtbarkeit erhalten. Beim Import erhält ein bereits verwendeter Ebenenname eine freie Nummer, zum Beispiel „Masse (2)“. Damit können auch ältere PDF-Programme die beiden Ebenen auseinanderhalten. Wenn beide Dokumente Ebenen enthalten, gruppiert der Editor die importierten Ebenen im Ebenenverzeichnis unter dem Dateinamen. Die Sichtbarkeit können Sie nach dem Speichern in einem PDF-Programm mit Ebenensteuerung ändern. Der Editor hat dafür noch keine eigene Schaltfläche. Ausgeblendete Inhalte bleiben in der Datei.

MuPDF.js 1.28.6 hält nach dem Import unter Umständen noch die ursprüngliche Ebenenliste im Speicher. In diesem Fall verwendet die Anzeige eine zusätzliche lokale Kopie des Seitenbaums mit den aktuellen Ebenen. Bei großen Plänen kann dadurch der Speicherbedarf während der Bearbeitung steigen.

## Verweise beim Löschen

Vor dem ersten Schreibzugriff prüft der Editor die Verweise aus dem verbleibenden Dokument. Interne Links, Lesezeichen, Startansicht und benannte Ziele auf eine gelöschte Seite wechseln zur nächsten erhaltenen Seite in der ursprünglichen Reihenfolge. Gibt es rechts davon keine Seite mehr, gilt die letzte erhaltene Seite. Zoom und Ausschnitt des Ziels bleiben erhalten. Die Zielkorrekturen, Seitenbeschriftungen und Löschungen bilden einen gemeinsamen Undo-/Redo-Schritt.

Ein Verweis auf einen gelöschten Kommentar oder ein unbekannter Objektverweis auf eine zu löschende Seite verhindert die gesamte Löschung. Das betrifft beispielsweise eine Antwort, die auf einer verbleibenden Seite steht. Numerische lokale Seitenziele, verschachtelte Verweise auf eingebettete PDFs, PDF-JavaScript-Aktionen, feste Druckseitenbereiche und zu komplexe Verweisstrukturen können das Verschieben oder Löschen ebenfalls verhindern. Die Oberfläche zeigt den Grund an. Solche Prüfungsfehler erhalten auch einen vorhandenen Wiederholen-Zweig. Scheitert ein nativer Schreibzugriff, setzt MuPDF das Dokument zurück. Falls MuPDF dabei den Wiederholen-Zweig verwirft, baut der Editor ihn aus dem Befehlsjournal wieder auf und kehrt zur vorherigen Revision zurück.

Beim Export mit einer aktiven Löschung schreibt MuPDF eine neue Datei und entfernt unerreichbare Objekte und frühere Dateirevisionen. Gemeinsam genutzte Ressourcen bleiben für die übrigen Seiten verfügbar. Ohne aktive Löschung verwendet der Export weiterhin das inkrementelle Speicherverfahren.

## Grenzen dieser Version

- Der Import übernimmt jeweils eine ganze PDF. Die Auswahl einzelner Importseiten und das Duplizieren von Seiten sind noch offen.
- Bei PDFs mit Tags bleiben Verschieben, Drehen und Löschen gesperrt. Dasselbe gilt für AcroForm-Zieldokumente, auch bei einem leeren Formular. Einfügen erhält die vorhandenen Seitenobjekte und ihre Feldverweise. Formulare als Beilage und XFA-Ziele werden abgewiesen. Die normale Anzeige bleibt verfügbar. Signaturfelder und Zertifizierungsrechte sperren den Import. Verschlüsselte Ziele müssen Seitenzusammenstellung oder Bearbeitung erlauben. Die Beilage muss die Seitenentnahme erlauben. Bei verschlüsselten Beilagen zuerst das gegebenenfalls nötige Öffnungspasswort eingeben und den Wechsel zum Schutz des Ziels bestätigen.
- Bei widersprüchlichen Tag-Definitionen, nicht unterstützten Erweiterungen des Strukturbaums, verwaisten Tag-Verweisen oder nicht vereinbaren Anzeigearten der Ebenen bricht der Editor den Import ab. Das Dokument und der bisherige Verlauf bleiben erhalten.
- Eine Beilage darf als einzigen dokumentweiten Anhang einen C2PA-Herkunftsnachweis („Content Credentials“) enthalten. Der Editor fügt die Seiten ein und weist darauf hin, dass der Nachweis in der Originaldatei bleibt. Der Nachweis gehört zum jeweiligen Original und bestätigt die zusammengefügte PDF nicht. Der Editor prüft seine Echtheit nicht. Der vorhandene Katalog des Zieldokuments bleibt erhalten.
- Dazu muss `/AF` auf genau eine Dateispezifikation mit `/AFRelationship /C2PA_Manifest` und einem eingebetteten Stream vom Typ `application/c2pa` verweisen. Ein optionales flaches Verzeichnis `/Names/EmbeddedFiles` darf nur dieselbe Datei aufführen. Andere oder gemischte dokumentweite Anhänge, verschachtelte Anhangsverzeichnisse, zusätzliche Namensverzeichnisse außer Seitenzielen und dokumentweite OutputIntents/Farbprofile bleiben als **Importquelle** gesperrt. Das gilt auch für beschädigte Quellen und nicht auflösbare interne Ziele. Die Prüfung erhält das Zieldokument und seinen Verlauf.
- Titel, Autor und andere dokumentweite Metadaten der zusätzlichen Datei werden nicht als neue Metadaten des Gesamtdokuments übernommen. Die Metadaten des Ausgangsdokuments bleiben bestehen. Dokumentaktionen werden nicht ausgeführt; die Anwendung aktiviert kein PDF-JavaScript.
- Maximal 100 MB pro Quelldatei, insgesamt 150 MB aktive Quelldateien und 2000 Seiten; Export maximal 150 MB. Weitere bestehende Seiten-/Rasterlimits gelten weiter. GraftMap, Journal und Export-Replay benötigen zusätzlichen Speicher; diese Grenzen sind keine feste RAM-Obergrenze. Beim Export werden Quelldateien erneut verarbeitet. Für sehr große Dateien sind Laufzeit und Speicher weiter zu untersuchen.
- Tests verwenden synthetische PDFs. Touch ist Chromium-Emulation, kein Test auf einem physischen Telefon. Acrobat/PDF Expert und native Desktop-Bedienung wurden für diesen Schritt nicht interaktiv geprüft. Desktop-Pakete bleiben unsignierte Testversionen.

## Automatisierte Prüfung

Alle Prüfdokumente sind synthetisch.

- `npm test` erzeugt die Basis-PDF und führt die Unit-Tests aus. `tests/pages.test.ts` prüft Einfügepositionen, stabile Blattobjekte in verschachtelten Seitenbäumen, übernommene Seitengrößen und Drehungen, Import, native Annotationen, Popup-/Antwortbeziehungen und Seitenbeschriftungen. Tests für Startansicht, benannte und explizite Ziele und Lesezeichen prüfen Umsortieren, Löschen, Undo/Redo und Wiederöffnen. Bei getaggten PDFs werden Seiten- und Linkverweise, Sprache und Rückgängig geprüft. Fehlerfälle umfassen sämtliche Seiten, Schreibschutz, Formulare, ungültige Strukturverweise und einen simulierten Fehler nach der ersten nativen Löschung.
- `tests/mergePdf.test.ts` prüft die Lesereihenfolge, Links, Tabellen-IDs, Form-XObjects, die Ebenensichtbarkeit vor und nach dem Export, das getrennte Umschalten in MuPDF und das Verhalten bei ungültigen Verweisen.
- `npm run test:e2e -- tests/e2e/pages.spec.ts` prüft Klick, Strg/Cmd, Umschaltbereich, Touch-Auswahl, Wischen, Langdruck, Tastaturverschiebung, Bestätigung und Abbruch, Import, Rotation, Undo/Redo, Export sowie den Dokumentwechsel. Beim Ziehen über 50 Seiten prüft der Test die Gruppe am Listenende im exportierten PDF.
- `npm run test:e2e -- tests/e2e/pages.spec.ts tests/e2e/external-open.spec.ts --grep "PDF drop"` prüft das Ablegen, beide Seitenfolgen, neu erstellte Notizen auf A1 und A3, erneutes Lesen der Exporte sowie Fehler und Abbruch. Die Übergabe eines weiteren Dokuments und das Speichern im macOS-Fenster werden hier über simulierte Plattformaufrufe geprüft.
- Im Hauptfenster und in neu erstellten Desktop-Fenstern überlässt Tauri die Dateiübergabe der WebView. Die separate Diagnose-App im Workflow **Desktop installation packages** legt eine synthetische PDF mit Tags und einer Ebene in zwei echten WebViews ab. Im ersten Fenster prüft sie auch zwei aufeinanderfolgende Importe mit identischen Tag-Nummern und Ebenennamen sowie zweimaliges Rückgängig. Die Übergabe aus dem [Dateimanager des jeweiligen Systems](MULTIPLE_WINDOWS.md#cloud-prüfung-und-abnahme) bleibt ein manueller Test.
- `npm run typecheck`, `npm run lint` und `npm run build` prüfen Typen, statische Regeln und den Produktionsbuild. Der Pull Request dokumentiert die tatsächlich ausgeführten Läufe und die unabhängige Prüfung des Lösch-Exports mit Poppler.

Bei Einführung der Gruppenbearbeitung bestanden lokal alle 177 Unit-Tests und alle 98 Chromium-End-to-End-Tests. Poppler las im Lösch-Export zwei Seiten mit den erwarteten Texten B und E.

GitHub Actions führt diese Abläufe in Chromium und die Maus-/Tastaturabläufe zusätzlich in Firefox aus. Tatsächliche abschließende Testzahlen und CI-Links stehen im Pull Request. Die bestehende Pages-Vorschau zeigt diese Änderungen erst nach einem Merge; der PR veröffentlicht nichts. Der Actions-Lauf liefert Build, Testberichte und synthetische Prüfdateien als Artefakt.

![Seitenübersicht auf dem Telefon](images/pages-mobile.png)

![Zwei ausgewählte Seiten am Computer](images/pages-desktop.png)

![Drehschaltflächen auf dem Telefon](images/rotation-mobile.png)
