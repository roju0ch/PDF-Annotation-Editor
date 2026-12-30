# PDFs speichern

## Geschützte Dokumente

Der Editor verarbeitet die PDF lokal. Beim Öffnen über Dateiauswahl, Drag-and-drop oder eine externe App wird zunächst der Zugriff ohne Eingabe geprüft. Ist ein Öffnungspasswort nötig, bleibt die bisherige Datei bis zum erfolgreichen Wechsel samt Änderungen erhalten. Auch für Beilagen gilt die lokale Passwortabfrage. Das Passwort wird nur im Speicher für die jeweilige Sitzung verwendet. Beim Dokumentwechsel und Schliessen wird der PDF-Worker beendet. Es gibt keine Passwortverwaltung und keine Begleitdatei.

| Aktion | Voraussetzung |
| --- | --- |
| Eigene Markierungen bearbeiten, rückgängig machen und wiederholen | Eine lesbare PDF |
| Bestehende Kommentare ändern und eigene Markierungen nativ speichern | Kommentieren erlaubt, keine Signatur- oder Objektsperre |
| Formulare ausfüllen | Ausfüllen oder Kommentieren erlaubt und Feld beschreibbar |
| Text auswählen, kopieren oder durchsuchen | Kopieren erlaubt |
| OCR übernehmen | Kopieren und Inhaltsbearbeitung erlaubt |
| Seitenoperationen | Zusammenstellen oder Bearbeiten erlaubt, zusätzlich gelten die [Strukturregeln](PAGE_ORGANIZER.md) |
| Seiten entnehmen | Kopieren in der Quelldatei erlaubt |
| Druckkopie erzeugen | Drucken erlaubt |

Bei Eigentümerzugriff gelten alle PDF-Berechtigungen. Signaturfelder, Zertifizierungsrechte und individuelle Objektsperren bleiben massgeblich. Eine geschützte Beilage wird erst nach Bestätigung in das Ziel aufgenommen. In einer ungeschützten Zieldatei sind die eingefügten Seiten ohne Passwort lesbar.

**Native Kopie.** Bei einer verschlüsselten PDF schlägt **PDF speichern unter …** einen Namen mit `_annotiert.pdf` vor. Wählen Sie einen neuen Speicherort oder Namen. Die App übergibt keinen Auftrag zum Ersetzen der Quelldatei. Eine im Systemdialog ausdrücklich bestätigte Überschreibung lässt sich bei einer Browserdatei ohne Pfadangabe nicht zuverlässig verhindern. Die Prüfung vor dem Speichern öffnet den Export erneut und vergleicht Anmeldung, Verschlüsselungseintrag, Dokument-ID und Seitenzahl. Scheitert sie, gibt der Editor keine Datei aus. Auch wenn das Ausfüllen oder Zusammenstellen separat erlaubt ist, lässt sich eine Sitzung mit gesperrten Markierungen nicht nativ exportieren. In diesem Fall zuerst die erlaubten Änderungen sichern oder die lokalen Markierungen rückgängig machen. Eine neue Seitenkalibrierung gilt ohne Recht zur Inhaltsbearbeitung nur für die Sitzung.

**Druckausgabe.** Für verschlüsselte und signaturgeschützte PDFs erscheint vor dem Druck ein Hinweis. Das Druckbild enthält die sichtbare Blattfläche in Originalgrösse, druckbare Kommentare und Formularwerte. Eigene Haftnotizen erhalten eine Textbeschriftung. Die Druckkopie enthält weder auswählbare Originaltexte noch interaktive PDF-Objekte, Passwortschutz oder Signaturen. Die Druckfunktion arbeitet unabhängig vom Bildschirmzoom. Das Druckbild ist auf 150 dpi begrenzt, bei freigegebenem Qualitätsdruck auf 300 dpi. Pro Seite gelten zusätzlich 8.192 Pixel je Kante und 16 Megapixel, für die gesamte Ausgabe 120 Megapixel und 150 MiB. Zu grosse Dokumente oder Notiztexte lösen eine Fehlermeldung aus. Bei Abbruch bleiben die Änderungen ungesichert und bearbeitbar. Die Verfügbarkeit eines PDF-Druckers hängt vom Gerät ab.

**Prüfbeispiele.** `npm test` erstellt mit MuPDF synthetische Dateien unter `artifacts/`. Für `protected-password.pdf` lautet das Öffnungspasswort `reader-test`. Die Datei `protected-no-password.pdf` lässt sich ohne Eingabe öffnen. Beide erlauben Kommentare und sperren Inhaltsbearbeitung sowie Druck. In `print-protected-4.pdf` sind die rote Linie und die Notiz «Plan prüfen» auf einem um 90 Grad gedrehten Blatt zu sehen. In `printed-form.pdf` steht «Bürste» in beiden Namensfeldern. Die Ausgabe in Acrobat Reader, macOS Vorschau und auf dem gewünschten Drucker bei 100 % prüfen.

## Installierte Apps: Android, Windows, macOS und Linux

Das Downloadsymbol heißt in installierten Apps **PDF speichern unter …**. Auch Strg/Cmd+S öffnet diesen Ablauf. Zunächst wird eine neue, native PDF mit den aktuellen Annotationen erzeugt. Anschließend erscheint der Dateidialog des Betriebssystems; dort werden Ordner und Dateiname gewählt. Der Dialog schlägt den Namen der geöffneten PDF vor, zum Beispiel `Baugesuch.pdf`. Nach bestätigtem „Speichern unter“ zeigt das Fenster den gewählten Namen an und schlägt ihn beim nächsten Speichern vor.

**PDF gespeichert: …** erscheint erst nach abgeschlossener, überprüfter Dateischreibung. Bis dahin bleibt die App beschäftigt und bestätigt den Export nicht. Abbrechen und Fehler lassen Änderungen als ungesichert stehen und erlauben einen neuen Versuch. Scheitert nach bestätigtem Schreiben nur die Aktualisierung des internen Bearbeitungsstatus, bleibt die Meldung über die geschriebene Datei erhalten; ein zusätzlicher Hinweis erklärt die ausstehende Statusaktualisierung.

Android nutzt das Storage Access Framework (`ACTION_CREATE_DOCUMENT`) und den vom Nutzer gewählten Dokumentanbieter. Die App schreibt über den `ContentResolver`, schließt den Datenstrom und liest die Datei zur Prüfung erneut: Länge und SHA-256 müssen stimmen. Dafür sind keine allgemeinen Speicher-/Foto-Berechtigungen nötig. Ab Android 8 übergibt die App ein noch lesbares SAF-Dokument als Startpunkt an den Systemdialog. Der Dokumentanbieter bestimmt, ob er den zugehörigen Ordner öffnen kann. Ohne passenden Zugriff wählt man den Ordner im Dialog. Bei gleichem Namen kann Android eine nummerierte Kopie anlegen. Die App bietet kein direktes Überschreiben über die ursprüngliche Lesefreigabe an. Es wird keine dauerhafte URI-Freigabe angefordert. Ein Anbieter, der kein erneutes Lesen erlaubt, kann nicht als erfolgreich bestätigt werden. Bei Schreibfehlern kann im gewählten Ziel eine unvollständige Datei liegen; die App meldet dann keinen Erfolg. Für vollständig lokale Nutzung einen lokalen Ordner wählen; externe Dokumentanbieter werden nur durch die ausdrückliche Auswahl im Systemdialog angesprochen.

Auf Windows, macOS und Linux erfassen **Öffnen** und **Öffnen mit** den Herkunftsordner im nativen Fenster. Beispielsweise startet der Speicherdialog für `Projekt/Baugesuch.pdf` nach Möglichkeit im Ordner `Projekt` mit dem Vorschlag `Baugesuch.pdf`. Für eine Kopie den Namen ändern. Zum Ersetzen das vorhandene Ziel wählen und die Überschreibabfrage des Betriebssystems bestätigen. Fehlt ein zugänglicher Herkunftsordner, etwa beim Ablegen einer Datei ohne Pfadinformation, verwendet der Dialog seinen Standardordner.

Erst nach der Zielwahl schreibt und prüft die App eine temporäre Datei neben dem Ziel, ersetzt die Zieldatei atomar und prüft sie erneut. Jedes Desktop-Fenster verwaltet seinen eigenen Ordner und seine eigenen Speichertransaktionen. Die Weboberfläche erhält nur den Dateinamen und eine undurchsichtige Kennung. Nach erfolgreichem Speichern dient der gewählte Zielordner als nächster Vorschlag. [Mehrfenster-Bedienung](MULTIPLE_WINDOWS.md).

## iPadOS

**PDF speichern … → Speichern unter …** übergibt eine Arbeitskopie an den iPadOS-Dokumentdialog. Der aktuelle Dateiname ist vorausgefüllt und lässt sich vor dem Dialog ändern. Die Dateien-App entscheidet über Zielordner und Namenskonflikte. Wenn die App einen zuvor ausgewählten Ort kennt, übergibt sie ihn als Vorschlag. Cmd+S öffnet den Dateidialog für eine Kopie mit dem vorgeschlagenen Namen.

**Original ersetzen …** erfordert eine erneute explizite Auswahl und eine separate Bestätigung. Die App vergleicht Dateiname und Fingerabdruck mit dem importierten oder zuletzt bestätigten Stand. Sie hält die Security Scope während des koordinierten Zugriffs und verwendet einen vorbereiteten Dateiersatz auf dem Zielvolume. Wenn der Anbieter das verweigert oder sich die Datei geändert hat, kann eine Kopie gespeichert werden.

Der Worker exportiert native PDF-Objekte und die App überträgt höchstens 256 KiB pro Block. Der native Speicherweg liest die Zieldatei zur Kontrolle von Größe und SHA-256. Abbruch, Berechtigungsfehler oder fehlende Rückprüfung lassen Änderungen in der App ungesichert. Eine unbestätigte Kopie kann beim Anbieter bereits sichtbar sein. Temporäre lokale Dateien werden nach Abschluss oder Abbruch bereinigt. [iPadOS-Anleitung](IPADOS.md).

## Browser

Im normalen Browser bleibt **PDF herunterladen** verfügbar. Die neue PDF wird dem Downloadmanager des Browsers übergeben; der vorgeschlagene Downloadname entspricht der geöffneten PDF. Speicherort und Behandlung gleichnamiger Downloads richten sich nach den Browsereinstellungen. **PDF-Download gestartet** bestätigt diesen Start und ist keine Bestätigung des dauerhaften Dateischreibens. Bis zum erneuten Öffnen der heruntergeladenen Kopie behandelt der Editor vorhandene Änderungen weiter als ungesichert, weil er einen abgebrochenen Download nicht erkennen kann. Der Browser kann der App keinen verlässlichen endgültigen Speicherpfad nennen.

Installierte Apps verwenden diesen Browser-Download nicht als Ersatz bei einem nativen Fehler. Dadurch führt ein fehlender oder fehlgeschlagener Speicherweg nicht mehr stillschweigend zu einer scheinbaren Android-/Desktop-Speicherung.

## Große Dateien, Datenschutz und Lebensdauer

Das Exportlimit bleibt 150 MiB. Die Übergabe an native Apps erfolgt in Blöcken bis 256 KiB; Dateigröße, Transaktionstoken und fortlaufende Offsets werden geprüft. Es wird kein riesiger Base64-Datenblock über die WebView-Schnittstelle geschickt. Native Zwischendateien liegen nur im privaten App-Cache und werden nach Erfolg, Abbruch oder Fehler bereinigt; nach einem Prozessabbruch verbliebene Dateien werden beim nächsten Start entfernt. Das ist kein Recovery-Journal. Beim Beenden der alten App nicht gespeicherte Inhalte werden nicht automatisch wiederhergestellt oder in eine neue Installation übertragen.

Die PDF-Engine, Annotationen und Dateien bleiben lokal; es gibt keinen App-Upload und keine Online-Konvertierung. URI-, Pfad- oder PDF-Inhalte werden nicht als Diagnosemeldung protokolliert. Android-/Desktop-Dateidialoge und echte Geräte müssen zusätzlich zur Cloud-Prüfung manuell abgenommen werden. Die tatsächlichen Testergebnisse und Installationspakete stehen im zugehörigen Pull Request.
