# PDF Annotation Editor

Ein lokaler PDF-Viewer und Annotationsprototyp mit React, TypeScript und MuPDF.js. PDFs werden ausschließlich auf Ihrem Gerät verarbeitet. Es gibt keinen Upload, kein Konto und keine Telemetrie.

## Downloads

[Im Browser öffnen](https://roju0ch.github.io/PDF-Annotation-Editor/) · [Öffentliches Release-Archiv](https://github.com/roju0ch/PDF-Annotation-Editor/releases)

<!-- release-downloads:start -->

<!-- release-version: 0.1.5 -->

| Plattform | Architektur | Version | Download |
| --- | --- | --- | --- |
| Windows | x64 | 0.1.5 | [Installer (.exe)](https://github.com/roju0ch/PDF-Annotation-Editor/releases/download/v0.1.5/PDF-Annotation-Editor_0.1.5_windows-x64.exe) |
| Linux | x64 | 0.1.5 | [AppImage](https://github.com/roju0ch/PDF-Annotation-Editor/releases/download/v0.1.5/PDF-Annotation-Editor_0.1.5_linux-x64.AppImage) · [DEB](https://github.com/roju0ch/PDF-Annotation-Editor/releases/download/v0.1.5/PDF-Annotation-Editor_0.1.5_linux-x64.deb) |
| Android | ARM64 | 0.1.5 | [Test-APK](https://github.com/roju0ch/PDF-Annotation-Editor/releases/download/v0.1.5/PDF-Annotation-Editor_0.1.5_android-arm64-test.apk) |
| macOS | Intel (x86_64) | 0.1.5 | [DMG](https://github.com/roju0ch/PDF-Annotation-Editor/releases/download/v0.1.5/PDF-Annotation-Editor_0.1.5_macos-intel.dmg) |
| macOS | Apple Silicon (ARM64) | 0.1.5 | [DMG](https://github.com/roju0ch/PDF-Annotation-Editor/releases/download/v0.1.5/PDF-Annotation-Editor_0.1.5_macos-apple-silicon.dmg) |

<!-- release-downloads:end -->

**Welche Version läuft gerade?** Neue Builds zeigen die Version und die **Build-ID** auf dem Startbildschirm. Bei geöffneter PDF auf die Seiten- und Zoomanzeige klicken und unter **Ansicht und Navigation** die Build-ID auswählen. Bei Testpaketen aus GitHub Actions steht dieselbe ID im ZIP- und Installernamen. Ältere Versionen wie 0.1.1 haben diese Anzeige noch nicht. [So prüfen Sie die Installation](docs/RELEASES.md#build-id-prüfen).

**Installation auf macOS (Intel und Apple Silicon)**

Beide DMGs werden kostenlos verteilt. Die reguläre Developer-ID-Signierung und Notarisierung setzen in der Regel eine kostenpflichtige Apple-Developer-Mitgliedschaft voraus, auf die dieses Projekt verzichtet.

1. Das passende DMG öffnen und **PDF Viewer** in **Programme** ziehen. Die App von dort starten.
2. Falls Gatekeeper den Start blockiert, in **Systemeinstellungen → Datenschutz & Sicherheit** bei **PDF Viewer** die Option **Dennoch öffnen** wählen und bestätigen.
3. Wer dem DMG aus dem offiziellen Release-Archiv vertraut, kann die App alternativ mit diesem Terminalbefehl freigeben.

   ```sh
   xattr -dr com.apple.quarantine "/Applications/PDF Viewer.app"
   ```

Der Befehl entfernt die Quarantänekennzeichnung nur für dieses App-Bundle. Das ersetzt keine Apple-Verifizierung. Nach einem Update kann die Freigabe erneut nötig sein.

**Windows** kann bei einem unsignierten Installer eine SmartScreen-Warnung anzeigen. **Android** erhält eine Test-APK. Bei einem neuen temporären Testschlüssel zuerst die eigenen PDFs sichern und die alte Test-App deinstallieren. Auf dem **iPad** steht die Browser-Vorschau zur Verfügung. Für registrierte Geräte gibt es eine [Anleitung zur privaten Ad-Hoc-Installation](docs/IPADOS.md#auf-einem-ipad-installieren).

## Im Browser ausprobieren

Die [Browser-Vorschau](https://roju0ch.github.io/PDF-Annotation-Editor/) zeigt den zuletzt freigegebenen Stand auf `main` und wird durch den Workflow **Browser preview** auf GitHub Pages bereitgestellt. Der Viewer-Grundstand ist in [docs/VALIDATION.md](docs/VALIDATION.md) dokumentiert; der Annotationsschritt in [docs/ANNOTATIONS.md](docs/ANNOTATIONS.md). Neue Funktionen eines offenen PR erscheinen erst nach dessen Merge. Die Webseite enthält nur App-Dateien, keine von Ihnen geöffneten PDFs. Zum ersten Laden wird Internet benötigt; eine installierbare Offline-PWA ist noch nicht enthalten.

1. Vorschau öffnen und **PDF öffnen** wählen oder eine einzelne PDF auf die Arbeitsfläche ziehen. Ist bereits ein Dokument geöffnet, stehen **Am Ende anhängen**, **Nach der aktuellen Seite einfügen**, **Als neues Dokument öffnen** und **Abbrechen** zur Wahl.
2. Jedes neu geöffnete PDF startet in der Ansicht **Fortlaufend** mit eingepasster erster Seite. Die Schaltfläche mit **Seitenzahl und Zoom** öffnet das Ansichtsmenü. Dort auf **Einzelblatt** umschalten, Seiten über Pfeile oder Seitennummer wechseln und **Seite einpassen** oder **Breite** wählen. Beim Vergrößern oder Verkleinern des Fensters bleibt die gewählte Anpassung aktiv. Nach freiem Zoomen oder Verschieben bleibt der Dokumentpunkt in der Mitte der Arbeitsfläche erhalten. Das gilt auch beim Öffnen der Suchleiste.
3. Das Mausrad scrollt vertikal, horizontale Radbewegungen scrollen seitwärts. **Strg (Ctrl) + Mausrad** zoomt an der Mausposition. Auf dem Trackpad mit zwei Fingern scrollen oder per Pinch zoomen. Zum freien Verschieben die mittlere Maustaste gedrückt halten und ziehen oder **Leertaste + linke Maustaste** verwenden.
4. Die PDF-Arbeitsfläche anklicken oder mit **Tab** fokussieren. Die **Pfeiltasten** scrollen in kleinen Schritten, auch beim Gedrückthalten. **Bild ↑ / Bild ↓** (Page Up / Page Down) scrollen ungefähr eine Bildschirmhöhe und wechseln im Einzelblattmodus am Seitenrand zur benachbarten Seite. **Pos1 / Ende** (Home / End) springen an den Dokumentanfang oder ans Dokumentende. Auf kompakten Mac-Tastaturen entsprechen **Fn + ↑/↓** den Bildtasten und **Fn + ←/→** Pos1 und Ende.

5. Die **Werkzeugsymbole** wählen direkt Annotationsauswahl, Textauswahl, Freihand, Notiz, Textfeld, Bemassung oder Ink-Teilradierer; das Bildsymbol öffnet die Bilddateiauswahl. Das aktive Werkzeug ist hervorgehoben. Hinweise erscheinen beim Darüberfahren und bei Tastaturfokus. Über das **Reglersymbol (Werkzeugeigenschaften)** Farbe, Strichbreite oder Notiztext einstellen. Neue Zeichnungen werden nicht automatisch ausgewählt; das Werkzeug bleibt aktiv. **Escape** bricht eine laufende Zeichnung ab und wechselt zum Auswahlwerkzeug. Ist die Auswahl bereits aktiv, hebt Escape die Auswahl auf. Ein geöffnetes Menü wird zuerst geschlossen; ausstehende Eigenschaftsänderungen bleiben erhalten.
6. **Auswählen / Verschieben** verwenden: Auf freier Fläche eine Auswahlbox ziehen. Bereits berührte Markierungen werden ausgewählt; sie müssen nicht vollständig in der Box liegen. An einer ausgewählten Markierung ziehen, um die ganze Gruppe zu verschieben. **Rückgängig** nimmt die Gruppenbewegung in einem Schritt zurück. Ein Klick auf freie Fläche hebt die Auswahl auf. Alternativ über das **Listensymbol** die Annotationen öffnen und ein einzelnes Objekt auswählen. Inhalt/Eigenschaften ändern und **Übernehmen** wählen. Änderungen können rückgängig gemacht und wiederholt werden. Gesperrte oder nicht unterstützte Objekte bleiben erhalten.
7. **Ink-Teilradierer (Klick)** schneidet einen Kreis aus einem angeklickten Freihandobjekt. Er ist kein durchgehender Wischradierer. **Annotation löschen** entfernt das ausgewählte unterstützte Objekt vollständig.
8. Das **Downloadsymbol** (**PDF herunterladen**) oder Ctrl/Cmd+S startet einen PDF-Download mit dem ursprünglichen Dateinamen. Den Speicherort bestimmt der Browser. Nach dem Download die neue Datei prüfen; der Browser bestätigt dem Programm nicht, ob sie endgültig auf Datenträger gespeichert wurde.

**Speichern in installierten Apps:** Unter Android, Windows, macOS und Linux bietet das Symbol **PDF speichern unter …** einen nativen Dateidialog für Ordner und Dateiname. Erst nach überprüftem Schreiben erscheint **PDF gespeichert: …**; bei Abbruch/Fehler bleiben Änderungen ungesichert. Im normalen Browser bleibt **PDF herunterladen** mit dem browsergesteuerten Downloadziel. [Speicherwege und Grenzen](docs/SAVING.md).

**Direkt aus dem Dateimanager öffnen:** Installierte Apps registrieren sich für `.pdf`, ohne einen vorhandenen Standard-Viewer zu ersetzen. Windows/Linux übergeben Startargumente an eine vorhandene Instanz; macOS, Android und iOS verwenden Tauri-Öffnungsereignisse. Auch beim Kaltstart werden Dateien gepuffert und durch dieselbe Importfunktion geöffnet. Ungesicherte Änderungen benötigen eine Bestätigung; ungültige PDFs erhalten das bisherige Dokument. [Standardprogramm auswählen, AppImage-Integration und Geräteprüfung](docs/FILE_ASSOCIATIONS.md). Auf dem iPad öffnet und speichert der Editor PDFs über die Dateien-App und verarbeitet Apple-Pencil-Eingaben lokal. [iPadOS-Bedienung, Installation und Gerätestatus](docs/IPADOS.md).

**Mehrere PDFs auf dem Desktop:** Unter Windows, macOS und Linux öffnen weitere PDFs aus dem Dateimanager in eigenen Fenstern. **Neues Fenster** im Ansichtsmenü erzeugt ein leeres Fenster. Auf dem Mac geht das auch über **Datei → Neues Fenster / ⌘N**. Dokument, Änderungen, Undo, Ansicht und Speicherziel gehören jeweils zum Fenster. **PDF öffnen** ersetzt das Dokument des aktuellen Fensters und fragt bei ungesicherten Änderungen nach. [Bedienung und Geräteprüfung](docs/MULTIPLE_WINDOWS.md).

### Pläne bemassen

1. **Bemassung** wählen. Unten steht der Massstab der aktuellen Seite, anfangs **1:100**. Darauf tippen oder die **Werkzeugeigenschaften** öffnen. Den Massstab mit **Übernehmen** setzen oder eine bekannte **Referenzlänge** mit Einheit eingeben. Nach **Über zwei Punkte kalibrieren** die beiden Enden der Referenzstrecke im Plan antippen. Bei einer Referenz von 5.40 m misst die halbe Strecke 2.70 m.
2. **Parallel zur Strecke**, **Horizontal** oder **Vertikal** und die Einheit mm, cm oder m wählen. Die **Schweizer Architekturschreibweise** zeigt Längen unter einem Meter in Zentimetern, ab einem Meter in Metern und einzelne Millimeter hochgestellt an. So werden 875 mm zu 87⁵ und 2705 mm zu 2.70⁵.
3. Im Modus **Einzelmass** Anfang und Ende der Messstrecke anklicken oder antippen. Die Vorschau zeigt die Masszahl. Der dritte Klick platziert die Masslinie.
4. Für mehrere Teilmasse in den **Werkzeugeigenschaften** unter **Modus** die **Kette** wählen. Bei **Parallel zur Strecke** legen die ersten zwei Punkte die Messrichtung fest. Weitere Punkte in beliebiger Reihenfolge setzen. Die Vorschau sortiert sie auf der Messachse. Der Pfeil neben **Fertig** oder die **Rücktaste** nimmt den zuletzt gesetzten Punkt zurück. Nach mindestens zwei verschiedenen Positionen mit **Fertig** oder **Enter** abschliessen. Mit einem weiteren Klick oder Tipp die gemeinsame Masslinie platzieren. **Esc** oder **×** bricht bis dahin ohne neue Annotationen ab.
5. Jedes Teilmass ist ein eigenes Objekt. Nur die Erstellung der Kette lässt sich mit einem einzigen **Rückgängig** zurücknehmen. Mit **Auswählen / Verschieben** auf eine Linie oder Masszahl klicken. Die runden Griffe ändern die Messpunkte, der quadratische Griff verschiebt nur die Masslinie. Ziehen an der Linie bewegt das ganze Objekt. Im Annotationsmenü lassen sich Einheit, Schreibweise und Farbe ändern.

**Fläche messen**

1. **Bemassung → Werkzeugeigenschaften → Modus → Fläche** wählen und den Seitenmassstab prüfen. Die Ecken eines Raums der Reihe nach anklicken oder antippen. Umriss und Fläche in m² erscheinen während des Zeichnens. Der Pfeil neben **Fertig** oder die **Rücktaste** nimmt den letzten Punkt zurück.
2. Nach mindestens drei verschiedenen Ecken auf den grünen Startpunkt tippen oder **Fertig** bzw. **Enter** wählen. Bei gekreuzten Kanten den letzten Punkt zurücknehmen und neu setzen. **Esc** oder **×** verwirft den Entwurf.
3. Mit **Auswählen / Verschieben** die Fläche auswählen. Runde Griffe verschieben die Ecken. Ein Plus auf der Kante antippen oder ziehen, um eine Ecke einzufügen. Bei kurzen Kanten zuerst hineinzoomen. Zum Entfernen einen runden Griff rechts anklicken oder lange drücken und **Eckpunkt entfernen** wählen.
4. Die Zahl an die gewünschte Stelle ziehen. Ziehen an der Füllung bewegt die gesamte Fläche samt Zahl. Beides lässt den Messwert unverändert.

Jede Bemassung bleibt nach dem Speichern und Wiederöffnen einzeln bearbeitbar. Ein neuer Seitenmassstab gilt für künftige Messungen. Vor der Verwendung auf einem Plan mit mehreren Massstäben den betreffenden Ausschnitt prüfen. [PDF-Format, Druck und Prüfbeispiele](docs/DIMENSIONS.md)

### Geschützte PDFs

Beim Öffnen fragt der Editor nur dann nach dem **Öffnungspasswort**, wenn er die Datei sonst nicht lesen kann. Nach einer falschen Eingabe können Sie es erneut versuchen oder abbrechen. Das bisherige Dokument bleibt dabei geöffnet. Ein Bearbeitungspasswort wird nie angefordert.

| Was die Datei erlaubt | So geben Sie Ihre Markierungen weiter |
| --- | --- |
| Kommentieren | **PDF speichern unter …** schlägt etwa `Plan_annotiert.pdf` vor. Die Kopie enthält native, weiter bearbeitbare Annotationen und behält Verschlüsselung und PDF-Rechte. |
| Nur Drucken für die eigenen Markierungen | **Mit Annotationen als PDF drucken …** erzeugt nach Bestätigung ein Druckbild. Im Druckdialog, falls verfügbar, die PDF-Ausgabe und **100 % / Tatsächliche Größe** wählen. Die Druckausgabe ist unverschlüsselt. Markierungen und Formularwerte sind darin sichtbar und fest mit der Seite verbunden. |
| Weder Kommentieren noch Drucken | Eigene Markierungen lassen sich während dieser Sitzung bearbeiten. Beim Schliessen gehen sie verloren. |

Bei Signaturfeldern oder Zertifizierungsrechten bleibt die Original-PDF für Änderungen gesperrt. Eigene Markierungen stehen in der Sitzung und bei erlaubtem Druck auf der Druckkopie zur Verfügung. Diese Kopie trägt keine digitale Signatur. Ein Druckauftrag bestätigt keine Speicherung.

Für Seiten, Formularfelder, Textauswahl, Suche und OCR prüft der Editor die jeweiligen Rechte. Eine verschlüsselte Beilage übernimmt nach Rückfrage den Schutz des Zieldokuments. [Speichern, Berechtigungen und Grenzen](docs/SAVING.md#geschützte-dokumente)

### Dokument drucken

Im Menü **Ansicht und Navigation** (Seitenzahl und Zoom) **Dokument drucken …** wählen oder **Strg+P** bzw. **⌘P** drücken. Die Druckkopie enthält die aktuelle Seitenreihenfolge, Drehungen und druckbaren Annotationen einschließlich ungesicherter Änderungen. Offene Text- oder Eigenschaftsentwürfe zuerst übernehmen oder verwerfen. Bei schreibgeschützten PDFs entscheidet die Druckberechtigung des Dokuments.

Im Browser öffnet sich die PDF in einem eigenen Tab. Dort über das Druckersymbol drucken. Browser ohne PDF-Ansicht laden die Druckkopie zum Öffnen in einem PDF-Programm herunter. Die installierten Apps nutzen PDFKit auf dem Mac, WebView2 unter Windows, das XDG-Druckportal unter Linux, AirPrint auf dem iPad und den Android-Druckdienst.

**Windows** öffnet über das Menü und **Strg+P** eine lokale PDF-Druckansicht für das aktive Dokument. Ist der Druck gesperrt, öffnet sich auch über das Tastenkürzel kein Druckdialog. Sobald die PDF sichtbar ist, **das Druckersymbol in dieser Ansicht wählen**, um den Druckdialog aufzurufen oder erneut zu drucken. Der Dialog wird nicht automatisch während des Ladens ausgelöst, da die Druckbereitschaft des integrierten PDF-Betrachters noch nicht sichergestellt ist. Für maßstäbliche Pläne das passende Papierformat und **100 % / Tatsächliche Größe** im Druckdialog wählen. Die verfügbaren Papierformate und Skalierungsoptionen hängen vom Druckdienst und Gerät ab.

### Text erkennen (OCR)

1. Die gescannte Seite aufrecht anzeigen. Im Menü **Ansicht und Navigation** direkt unter **Dokument drucken …** auf **Text erkennen (OCR) …** klicken.
2. Die App erkennt deutschen Text auf der aktuellen Seite lokal und offline. Die Vorschau prüfen. **Abbrechen** oder **Esc** verwirft den Vorgang auch während der Erkennung.
3. **Text übernehmen** fügt eine unsichtbare Textschicht hinzu. Jetzt lassen sich Wörter suchen, auswählen und kopieren. **Rückgängig** entfernt die Schicht wieder. Erst beim [Speichern oder Herunterladen](docs/SAVING.md) wird sie in eine Datei geschrieben.

Seiten mit vorhandenem Text werden vollständig übersprungen, auch bei einer Mischung aus Text und Scan. Kommentare und Formularfelder bleiben von der Erkennung ausgenommen. Die PDF muss Kopieren und Bearbeiten erlauben. Bei kleinen Planbeschriftungen, schrägen Scans und mehreren Spalten können Wörter fehlen oder in falscher Reihenfolge erscheinen. [Technik, Grenzen und Testbeispiel](docs/OCR.md)

### PDF durchsuchen

Die **Lupe** in der Werkzeugleiste oder **Strg+F** (auf dem Mac auch **Cmd+F**) öffnet das Suchfeld. Beim Tippen erscheinen Treffer mit Seitenzahl und Textausschnitt. Ein Klick oder **↓** und **↑** springt zur Fundstelle und hebt sie im PDF hervor. **Esc** schließt die Suche.

Die Suche berücksichtigt den vorhandenen Seitentext unabhängig von Groß- und Kleinschreibung. Bildscans können Sie zuvor mit **Text erkennen (OCR) …** durchsuchbar machen. Bei vielen Fundstellen lädt **Weitere Treffer laden** die nächste Gruppe.

### Vorhandenen PDF-Text kopieren

1. **Text auswählen** in der Werkzeugleiste aktivieren. Mit der linken Maustaste über Zeichen oder mehrere Zeilen einer Seite ziehen. Ein Doppelklick wählt ein Wort. **Strg+A** bzw. **Cmd+A** wählt den Text der aktuellen Seite.
2. **Text kopieren** drücken oder **Strg+C** bzw. **Cmd+C** verwenden. Die Aktion erscheint auch per Rechtsklick auf die blaue Auswahl. Anschließend lässt sich der Text in ein anderes Programm einfügen. Wenn die Zwischenablage den Zugriff verweigert, öffnet sich ein Feld zum manuellen Kopieren.
3. Auf dem Touchscreen ein Wort etwa 0,6 Sekunden gedrückt halten. Mit den beiden blauen Griffen Anfang und Ende anpassen. Kurzes Wischen scrollt, zwei Finger verschieben und zoomen. **Escape** oder ein Klick auf freie Seitenfläche hebt die Auswahl auf.

Die Textauswahl bleibt vorübergehend. PDF, Änderungsstatus und Undo-Verlauf bleiben erhalten. Sie umfasst eine Seite mit vorhandener Textschicht, auch bei bereits per OCR erkannten Scans. Bei reinen Bildseiten erscheint ein Hinweis. Kopiert wird in der von MuPDF erkannten Lesereihenfolge. Die Auswahl bleibt auf eine Seite beschränkt. Dauerhafte Hervorhebungen sind in dieser Ausbaustufe nicht enthalten. Für Kommentare und Bilder gelten die Annotationswerkzeuge und ihre Zwischenablage.

**Textkommentare:** Das **Textfeldsymbol** wählen und auf die gewünschte Position klicken oder tippen. Im leeren Dialog mehrzeiligen Text eingeben, Schriftgröße, Textfarbe und Hintergrundfarbe beziehungsweise einen transparenten Hintergrund wählen. Erst **OK** erzeugt eine native FreeText-Annotation; **Abbrechen** oder Escape verwirft den Dialog ohne PDF-Änderung. Die Box passt sich dem Inhalt an und bleibt innerhalb der Seite. Für das nächste Textfeld bleiben die Darstellungseinstellungen erhalten, der Inhalt beginnt wieder leer. Vorhandene Textfelder lassen sich über die Auswahl und die Annotationsliste bearbeiten. Bei einem ausgewählten Textfeld lässt sich jede der vier Ecken ziehen. Die gegenüberliegende Ecke dient als Anker. Der Text bricht während des Ziehens um und bestimmt die Mindesthöhe. Bewusst gelassener Platz bleibt beim Speichern und bei späteren Textänderungen erhalten. [Ablauf, native Speicherung und Grenzen](docs/TEXT_COMMENTS.md).

**Vorhandene Texte direkt bearbeiten:** Im Auswahlwerkzeug auf ein Textfeld, eine unterstützte Haftnotiz oder deren Auswahlrahmen rechtsklicken beziehungsweise etwa 600 ms lang drücken und **Bearbeiten** wählen. Der vorausgefüllte Dialog öffnet sich direkt mit Fokus im Text. **Übernehmen** aktualisiert dasselbe native PDF-Objekt; **Abbrechen** oder Escape verwirft die Eingabe. Für Gruppen, Bilder, Freihand und geschützte Objekte erscheint diese Aktion nicht. Die übrigen Kontextmenüaktionen bleiben verfügbar.

**Formulare ausfüllen** – Im Auswahlwerkzeug ein Feld anklicken oder antippen. Tab und Umschalt+Tab wechseln zwischen den Feldern. Text, mehrzeilige Angaben, Kontrollkästchen, Optionsgruppen und Listen mit Einfachauswahl bleiben echte AcroForm-Felder. Beim Speichern mit Strg/⌘+S darf der Cursor im Feld bleiben. Rückgängig fasst zusammenhängende Eingaben in einem Feld zusammen. Die PDF kann danach auch mit einer Beilage gespeichert und erneut ausgefüllt werden.

Schreibgeschützte und nicht unterstützte Felder zeigen beim Darüberfahren einen Hinweis. Dazu zählen XFA, Signatur-, Kennwort-, Datei- und Rich-Text-Felder, Aktionsschaltflächen und Mehrfachauswahl. Bei Kombinationsfeldern stehen die vorgegebenen Werte zur Wahl. Eine Liste zeigt im gespeicherten Druckbild den gewählten Eintrag. Der Editor führt keine eingebetteten Skripte aus. Automatische Berechnungen und skriptbasierte Prüfungen entfallen. Grenzen pro Dokument sind 10.000 Widgets, pro Eingabe 10.000 Zeichen oder die kürzere Feldlänge und pro Liste 2.000 Optionen.

**Seiten verwalten** – Über das **Seitensymbol** die Miniaturübersicht öffnen. Seiten durch Ziehen oder mit **Vorher/Nachher** umordnen. Auf Touchgeräten eine Miniatur kurz halten und ziehen. **↶ 90° links / ↷ 90° rechts** dreht die aktuelle Seite. Eine weitere PDF aus dem Dateimanager auf die Arbeitsfläche ziehen oder **PDF hinzufügen …** wählen, um alle Seiten am Ende oder nach der aktuellen Seite einzufügen. Die erste neue Seite erscheint direkt. Auch ein ausgefülltes AcroForm kann eine Beilage ohne Formular aufnehmen. Bei Formularen bleiben Verschieben, Drehen und Löschen gesperrt. Eine zweite Formular-PDF separat öffnen. Auch zwei PDFs mit Tags für Screenreader oder mit Ebenen lassen sich zusammenführen. Gleichnamige Ebenen bleiben getrennt und erhalten beim Import einen Nummernzusatz. Seiten ohne Tags erhalten keine neuen Tags. **Rückgängig** entfernt alle eingefügten Seiten in einem Schritt. Das Ergebnis mit **PDF herunterladen** oder in der Desktop-App mit **PDF speichern unter …** sichern. [Bedienung, Erhalt nativer Objekte und Grenzen](docs/PAGE_ORGANIZER.md).

Die Oberfläche zeigt eine schmale Hauptleiste und eine Statuszeile. Am Computer stehen die Werkzeuge in einer Zeile; bis 720 Pixel Breite gibt es zwei kompakte Zeilen mit Dokumentfunktionen oben und Werkzeugsymbolen darunter. Ansicht, Werkzeugeigenschaften und Annotationsliste erscheinen bei Bedarf als überlagerte Menüs. Schließen mit **×**, Escape oder einem Klick außerhalb; dieser Klick zeichnet keine Annotation. Auch ausgeblendete, noch nicht übernommene Eigenschaften bleiben erhalten. Die Menüs benötigen einen aktuellen Browser mit Popover-Unterstützung. [Aktuelle Symbolleiste und Screenshots](docs/DIRECT_TOOLS.md); [frühere Layout-Prüfung](docs/COMPACT_LAYOUT.md).

Im Auswahlwerkzeug öffnet **Rechtsklick** oder **langes Drücken (ca. 0,6 Sekunden)** ein Kontextmenü: innerhalb der **gesamten Auswahlbox** **Kopieren/Ausschneiden/Löschen** – auch neben dem Strich oder in Lücken zwischen mehreren ausgewählten Objekten. Ein gemeinsamer Rahmen zeigt die Gruppenfläche. Außerhalb der Auswahlbox bietet freie Blattfläche **Einfügen/Alle Kommentare markieren**. Die Aktion betrifft die gesamte Auswahl. Löschen verändert die Zwischenablage nicht. Einfügen platziert die Gruppe an der gedrückten Stelle. Bewegung oder ein zweiter Finger verhindern das Langdruck-Menü.

| Kürzel | Aktion                                                                                         |
| ------ | ---------------------------------------------------------------------------------------------- |
| Strg+A | Alle bearbeitbaren Kommentare der aktuellen Seite auswählen                                    |
| Strg+C | Auswahl kopieren                                                                               |
| Strg+X | Auswahl ausschneiden                                                                           |
| Strg+V | An der letzten Mausposition auf dem Blatt einfügen; sonst in der Mitte des sichtbaren Bereichs |

Auf macOS funktioniert auch Cmd statt Strg. In Text- und Eigenschaftsfeldern bleiben die normalen Textkürzel erhalten.

**Markierungen in einen anderen Plan übernehmen**

Im alten Plan eine Markierung oder Gruppe auswählen und kopieren. Den neuen Plan im selben Fenster, in einem weiteren Desktop-Fenster oder in einem zweiten Tab derselben Webanwendung öffnen. Auf freier Blattfläche rechtsklicken oder lange drücken und **Einfügen** wählen. Die Kopie lässt sich mehrfach einsetzen und einzeln bearbeiten. Ausschneiden und Einfügen lassen sich im jeweiligen Dokument getrennt rückgängig machen.

Die **App-Zwischenablage** hält eine Kopie bis 20 MiB im Arbeitsspeicher. Sie bleibt in der laufenden Desktop-App und in zusammengehörigen Browser-Tabs auch nach Schließen des Quellfensters verfügbar. Im Browser muss mindestens ein beteiligter Tab offen bleiben. Ohne Unterstützung für `SharedWorker` erscheint ein Hinweis und die Kopie gilt nur im aktuellen Tab. Die installierte mobile App behält die Kopie beim PDF-Wechsel im selben Fenster. Die Systemzwischenablage erhält höchstens eine leere Markierung. **Bild aus Zwischenablage** wählt gezielt ein externes Bild. [Bedienung, Sitzungsgrenzen und Tests](docs/CONTEXT_CLIPBOARD.md).

**Screenshots als Bild-Kommentar:** Ein PNG-/JPEG-Bild kopieren und **Strg/Cmd+V** drücken. Auf freier Blattfläche bietet das Kontextmenü zusätzlich **Bild aus Zwischenablage** und **Bild einfügen …** (Dateien/Galerie); das **Bildsymbol** in der Hauptleiste öffnet dieselbe Dateiauswahl. Das Bild wird passend zur Seite eingesetzt. Ein ausgewähltes Bild über die vier Eckgriffe proportional skalieren, am Bild verschieben und im Annotationsmenü unter **Inhalt** kommentieren. Kopieren/Ausschneiden/Löschen und Undo/Redo funktionieren auch mit Bildern. PNG-Transparenz bleibt erhalten. Der direkte Bildzugriff hängt vom Browser und dessen Berechtigungen ab; die Dateiauswahl ist die Alternative. Maximal 20 MB, 20 Megapixel und 16.384 Pixel je Kante; keine stille Qualitätsreduzierung. [Bildannotation, Prüfungen und Grenzen](docs/IMAGE_ANNOTATIONS.md).

Auf Touch-Geräten scrollt ein Finger auf freier PDF-Fläche. Eine Annotation lässt sich antippen oder direkt ziehen. Für die Auswahlbox **Bereich auswählen** aktivieren und ein Rechteck ziehen. Zwei Finger verschieben und zoomen die Ansicht und brechen eine laufende Bearbeitung ab. [Gruppenauswahl und tatsächliche Prüfung](docs/GROUP_SELECTION.md). Reale Geräte müssen weiter geprüft werden. Der Editor warnt beim Dateiwechsel und Schließen vor ungesicherten Änderungen. **Automatische Wiederherstellung ist noch nicht enthalten:** regelmäßig exportieren. Weitere Formen, Textmarker und kontinuierliches Radieren folgen später.

## Cloud-Builds ohne lokale Werkzeuge

Unter [GitHub Actions](https://github.com/roju0ch/PDF-Annotation-Editor/actions) einen Lauf öffnen und unten das Artefakt herunterladen:

- **Browser checks**: `browser-preview-and-test-evidence` enthält den statischen Build, Playwright-Bericht, Screenshot und ausschließlich synthetische POC-PDFs.
- **Test release pipeline**: erzeugt Windows-NSIS (`.exe` mit WebView2-Offline-Installer), separate Intel-/Apple-Silicon-`.dmg`, Linux-`.AppImage`/`.deb` und eine signierte Android-ARM64-Test-`.apk`. Die Artefakte heißen `installer-…`. Freigegebene `v0.x.y`-Tags veröffentlichen nach erfolgreichen Prüfungen eine **GitHub-Vorabversion**, niemals automatisch 1.0 oder Latest. PRs und manuelle Probeläufe veröffentlichen nichts. [Installation, Cloud-Ablauf, Signierung und Grenzen](docs/RELEASES.md). Ohne eigene Zertifikate sind Desktop-Pakete unsigniert/ad-hoc-signiert; Android-Tests verwenden einen kurzlebigen Testschlüssel und eine separate App-Kennung (`PDF Viewer Test`), sodass die Haupt-App installiert bleiben kann. Vor einem weiteren Testlauf gegebenenfalls die Test-App nach Sicherung ihrer PDFs deinstallieren. Erfolgreiche Paketerstellung ersetzt keine Geräteprüfung.
- **iPadOS builds and native PDF tests**: prüft nativen PDF-Import, Speichern und Ersetzen mit Swift-Tests und baut für den ARM64-Simulator und das ARM64-Gerät. Ad-Hoc-Signierung und Download eines installierbaren IPA sind in einem privaten GitHub-Repository mit Apple-Konfiguration möglich. [Gerätebuild und Signierung](docs/IPADOS.md#auf-einem-ipad-installieren).
- **Browser preview**: testet den Produktionsbuild und veröffentlicht ausschließlich `dist/`. Pages muss unter **Settings → Pages → GitHub Actions** aktiviert sein. Ein Fehler im separaten Desktop-Workflow blockiert den Browser-Workflow nicht.

CI verwendet `npm ci`, strikten Typecheck, ESLint, Vitest, den nativen Annotations-POC und Playwright/Chromium sowie zusätzliche Firefox-Tests, darunter Navigation, Layout, Gruppenauswahl und Zwischenablage. Aktionen sind auf Commit-SHAs festgelegt. PR-Workflows besitzen nur Leserechte; nur der Pages-Deploy-Job erhält Pages-Schreibrechte und ein OIDC-Token.

## Entwicklung in Codex Cloud

Node.js 24 verwenden; Abhängigkeiten und Versionen stehen in `package-lock.json`.

```sh
npm ci
npm run dev
npm run typecheck
npm run lint
npm run test:release
npm test
npm run poc
npx playwright install --with-deps chromium firefox
npm run test:e2e
PLAYWRIGHT_BROWSER=firefox PLAYWRIGHT_HTML_OUTPUT_DIR=playwright-report-firefox npm run test:e2e -- tests/e2e/viewer.spec.ts tests/e2e/layout.spec.ts tests/e2e/selection.spec.ts tests/e2e/clipboard.spec.ts tests/e2e/images.spec.ts tests/e2e/pages.spec.ts tests/e2e/offline.spec.ts tests/e2e/rendering.spec.ts tests/e2e/annotation-rendering.spec.ts tests/e2e/tool-text-comments.spec.ts tests/e2e/context-edit.spec.ts tests/e2e/android-save.spec.ts tests/e2e/desktop-save.spec.ts tests/e2e/external-open.spec.ts tests/e2e/desktop-windows.spec.ts
npm run build
```

In der bereitgestellten Cloud kann `CHROMIUM_PATH=/usr/bin/chromium npm run test:e2e` den installierten Browser verwenden. Die E2E-Konfiguration startet den gebauten Viewer unter `/PDF-Annotation-Editor/` und prüft damit auch Worker-/WASM-Pfade für GitHub Pages. Falls das Standard-npm-Cacheverzeichnis schreibgeschützt ist, `npm --cache /workspace/.npm-cache ci` verwenden. Der POC erzeugt die Testdateien; ihn vor E2E ausführen.

Die installierten Pakete enthalten Frontend, PDF-Worker, MuPDF-WASM und die OCR-Engine mit deutschen Sprachdaten lokal; kein Entwicklungsserver und keine Verbindung zu GitHub Pages sind für die PDF-Bearbeitung nötig. Der neue Offline-Test prüft Kaltstart und nativen Export mit abgeschaltetem Netzwerk. System-WebViews und Linux-Systemabhängigkeiten bleiben Voraussetzungen. Android berücksichtigt Systemleisten nativ und liest kopierte PNG-/JPEG-Bilder über einen lokalen Clipboard-Plugin. [Android-Geräteprüfung und Grenzen](docs/ANDROID.md); Dateiauswahl und Export sind weiterhin auf echten Geräten zu prüfen.

Tauri 2 liegt in `src-tauri/`. Nach Installation der [offiziellen Plattformvoraussetzungen](https://v2.tauri.app/start/prerequisites/) startet `npm run tauri -- dev` die Desktop-Hülle. File-API und externe Betriebssystemübergaben verwenden dieselbe PDF-Importfunktion. Native Speicher- und Öffnungs-Plugins sind auf ausdrücklich ausgewählte PDF-Dateien begrenzt; die Oberfläche erhält keinen allgemeinen Dateisystem- oder Shell-Zugriff. Windows/macOS/iOS werden auf ihren GitHub-Runnern gebaut.

Große Pläne werden mit einer Ganzseitenvorschau und scharf nachgeladenen, sichtbaren Detailkacheln dargestellt. Beim Zeichnen und Kommentieren bleibt der Hintergrund erhalten; nur die betroffenen nativen Annotationsbereiche werden aktualisiert. [Rendering, Speicherbudgets und Tests](docs/RENDERING.md).

## Architektur und Grenzen

- `src/core/viewport.ts`: testbare Koordinatenumrechnung und pointerverankerter Zoom.
- `src/adapters/pdf/`: MuPDF-WASM im Worker; expliziter Start-Handshake, 30-Sekunden-Zeitlimit und Freigabe nativer Objekte. PDF-JavaScript wird nicht aktiviert, Links werden nicht ausgeführt.
- `src/App.tsx` und `src/app/usePdfRaster.ts`: sofortige CSS-Transformation beim Navigieren; nach 100 ms Ruhe werden sichtbare Detailkacheln nachgeladen. Annotationsänderungen aktualisieren ausschließlich die native Annotationsdarstellung über dem erhaltenen Hintergrund.
- Limits: 100 MB pro Datei, 2000 Seiten, 20000 PDF-Punkte pro Seitenkante. Detailkacheln sind auf 1024 × 1024 Pixel begrenzt; Zoom erhöht ihre Auflösung. [Separate Raster- und Cachebudgets](docs/RENDERING.md) begrenzen den Parser-/WebView-Gesamtspeicher nicht vollständig.
- Reparaturbedürftige oder unbrauchbare PDFs zeigen eine Fehlermeldung. Bei verschlüsselten PDFs prüft der Editor die Rechte nach der lokalen Anmeldung und verifiziert den Schutz der exportierten Kopie beim Wiederöffnen. Individuell gesperrte Annotationen sowie komplexe FreeText-RichText-/Callout-Objekte bleiben schreibgeschützt. Signaturvalidierung, Recovery und direktes Überschreiben sind noch nicht enthalten.
- `src/adapters/pdf/annotations.ts`: native Annotationen und MuPDF-Undo-Journal; Export durch Replay aktiver Änderungen auf Originalbytes, dann einmaliges inkrementelles Schreiben und Wiederöffnungsprüfung. Das Exportlimit beträgt 150 MB.
- `src/core/annotations/`: Koordinatenmodell in unrotierten PDF-Punkten und geometrische Kreis-/Segment-Schnittberechnung. `src/app/`: Editorzustand, Werkzeugleiste, Eigenschaften und temporäre Auswahl-/Zeichenanzeige. Gespeicherte Annotationen werden genau einmal durch MuPDF gerendert.

[POC und tatsächliche Testergebnisse](docs/VALIDATION.md) · [Anforderungen](docs/REQUIREMENTS.md) · [Architektur](docs/ARCHITECTURE.md)

## Lizenz

Projekt: AGPL-3.0 (siehe [LICENSE](LICENSE)). MuPDF.js **1.28.6** wird laut npm-Paket als **AGPL-3.0-or-later** angeboten und im Browser als WASM eingebunden. Der öffentliche Quellcode ist in der Oberfläche verlinkt. React: MIT; Vite/TypeScript und weitere Entwicklungsabhängigkeiten gemäß ihren Paketlizenzen. Die Kombination wird als Open-Source-AGPL-Prototyp untersucht; eine kommerzielle Lizenz wurde nicht erworben. Vor Vertrieb sind die vollständigen Lizenz-/Hinweispflichten einschließlich nativer transitiver Abhängigkeiten zu prüfen.

Für die Texterkennung sind Tesseract und das deutsche Modell lokal eingebunden. Die [Lizenzhinweise zur OCR](public/ocr-licenses.txt) liegen dem Browser-Build und den Installationspaketen bei.
