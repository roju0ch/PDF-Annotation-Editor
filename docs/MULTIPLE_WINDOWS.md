# Mehrere PDF-Fenster auf dem Desktop

Unter Windows, macOS und Linux öffnet die laufende App mehrere unabhängige PDF-Fenster. Windows und Linux leiten Dateimanager-Aufrufe per Single-Instance-Plugin weiter. Auf Linux setzt die Weiterleitung einen D-Bus-Sitzungsdienst voraus. Android und iOS verwenden ein App-Fenster. In der Browser-Vorschau lässt sich die Webanwendung in mehreren Tabs öffnen.

## Bedienung

- **Weitere PDF aus dem Dateimanager:** Eine andere PDF doppelklicken, wenn PDF Viewer als Standard-App gewählt ist, oder über **Öffnen mit → PDF Viewer** öffnen. Eine bereits geöffnete PDF bleibt mit ihren Änderungen im bisherigen Fenster. Für die neue Datei wird ein eigenes Fenster geöffnet; ein noch unbenutztes leeres Fenster kann übernommen werden.
- **Leeres Fenster:** **Neues Fenster** im Ansichtsmenü wählen. Auf macOS steht zusätzlich **Datei → Neues Fenster / ⌘N** zur Verfügung. Anschließend **PDF öffnen** wählen oder eine Datei ablegen.
- **Zwischen Fenstern wechseln:** Die Dokumentnamen stehen in den Fenstertiteln. Zum Wechseln die Fensterübersicht des Betriebssystems oder auf macOS das Fenstermenü verwenden.
- Eine einzelne PDF aus dem Dateimanager auf die Arbeitsfläche eines belegten Fensters ziehen. Dort lassen sich [alle Seiten einfügen](PAGE_ORGANIZER.md#eine-pdf-auf-die-arbeitsfläche-ziehen) oder die Datei mit **Als neues Dokument öffnen** im selben Fenster öffnen. Beim Austausch des Dokuments erscheint dieselbe Rückfrage zu ungesicherten Änderungen wie bei **PDF öffnen**.
- **Speichern:** **Strg+S**, auf dem Mac **⌘S**, oder **PDF speichern unter …** exportiert nur das Dokument des jeweiligen Fensters. Dateidialog, Datenblöcke, Erfolgsmeldung und ungesicherter Zustand gehören zu diesem Fenster. Abbrechen in einem Fenster speichert keine andere PDF.
- **Fenster schließen:** Die Schließtaste schließt das jeweilige Fenster. Auf macOS steht auch **⌘W** zur Verfügung. Ungesicherte Änderungen benötigen **Verwerfen und schließen**; **Abbrechen** und Escape lassen das Dokument offen. Während einer laufenden Dateioperation erst deren Ende abwarten.
- **App auf macOS beenden:** **⌘Q** fragt die betroffenen Fenster über denselben geschützten Schließablauf ab. Ein abgebrochener Schließvorgang lässt die noch offenen Dokumente in der App.

## Getrennte Dokumente

Jedes Fenster hat einen eigenen MuPDF-Worker, Seitenzustand, Zoom/Pan, Auswahl, Änderungen und Undo/Redo. Auch native Dateiübergaben und Speichertransaktionen werden anhand des tatsächlichen aufrufenden Fensters getrennt. Ein fremdes Fenster kann mit einem anderen Transaktionstoken weder dessen PDF lesen noch dessen Export fortsetzen oder abschließen.

**Markierungen zwischen Fenstern übertragen** funktioniert mit **Kopieren**, **Ausschneiden** und **Einfügen** oder Strg/Cmd+C, X und V. Das Zielfenster kann später geöffnet werden. Die Kopie bleibt beim Schließen des Quellfensters im laufenden App-Prozess erhalten. Ausschneiden lässt sich im Quellfenster rückgängig machen, Einfügen im Zielfenster. [Bedienung und Sitzungsgrenzen](CONTEXT_CLIPBOARD.md).

Nur die ausdrücklich kopierte Gruppe wird gemeinsam bereitgestellt. Der Desktop-Teil von `pdf-open` hält eine bestätigte Kopie und höchstens eine laufende Übertragung mit jeweils maximal 20 MiB. Nur registrierte Dokumentfenster dürfen über die Desktop-Berechtigung auf diese Befehle zugreifen. Eine laufende Übertragung gehört dem aufrufenden Fenster und wird beim Schließen verworfen. Das Benachrichtigungsereignis enthält keine Dokumentdaten. Die bestehenden Dateizugriffsrechte bleiben unverändert.

Kurz wiederholte identische Betriebssystemereignisse werden zusammengefasst und aktivieren das zugeordnete Fenster. Ein späteres bewusstes erneutes Öffnen bleibt möglich. Die Zahl der Fenster ist begrenzt; bei Erreichen der Grenze erscheint ein Hinweis. Das verhindert, dass ein Dateibündel unkontrolliert neue Fenster erzeugt.

## Speicher und Datenschutz

Mehrere große Pläne benötigen mehr Arbeitsspeicher: PDF-Engine und Rastercache existieren je Fenster. Die bisherigen Datei-/Rendergrenzen bleiben erhalten; sie sind keine Zusage eines festen Gesamtspeicherverbrauchs bei vielen gleichzeitig geöffneten PDFs. Ungenutzte Fenster schließen und wichtige Änderungen regelmäßig speichern. Ein Recovery-Journal ist weiterhin nicht enthalten.

PDF-Inhalte werden unverändert lokal verarbeitet. Es gibt keine neue Netzwerkverbindung, keine Dokumentübertragung zwischen Rechnern und keine allgemeine Dateisystemfreigabe für JavaScript. Neue Fenster laden ausschließlich die mitgelieferten App-Dateien. Beim Schließen werden nur die diesem Fenster zugeordneten temporären Importe und Exporte bereinigt.

## Cloud-Prüfung und Abnahme

Automatisierte Browser-Tests verwenden unabhängige Seiten mit echten PDF-Workern und kontrollierter nativer IPC. Sie prüfen verschiedene Dokumente, eigene Änderungen/Undo, unverwechselbare Exportbytes, Abbruch, Schließen und Verhalten ohne Mac-Fensterfähigkeit. Native Rust-Tests prüfen zusätzlich die tatsächlichen Dateitransaktionen, Fensterzuordnung und verspätete Antworten nach dem Schließen.

Die Desktop-CI baut zuerst die regulären Installer. Eine separate Diagnose-App öffnet danach zwei synthetische PDFs und prüft die sichtbaren Fenster, ihre Titel, die Seitenzahlen und die gemeinsame Prozess-ID. Die Diagnose löst in den WebViews Tastaturereignisse aus, kopiert eine einzelne Notiz, schneidet eine gemischte Gruppe in Gegenrichtung aus und prüft die getrennten Undo-Verläufe. Die Auswertung der Zwischenablageprüfung liefert nur den Prüfstatus. macOS verwendet für das Öffnen Launch Services. Windows und Linux starten die App mit denselben Dateipfad-Argumenten wie die Dateizuordnung und prüfen die Weiterleitung an den ersten Prozess. Linux läuft dafür in einer eigenen Xvfb- und D-Bus-Sitzung. Die Testergebnisse und Installer-Artefakte stehen im Pull Request.

Intel wird auf macOS 15, Apple Silicon auf macOS 26 geprüft. Der ARM-Runner wurde nach kapazitätsbedingten Abbrüchen im älteren GitHub-Pool aktualisiert; auch der bestehende iOS-Simulator-Build verwendet das aktuelle ARM-Image. Das ändert nicht die konfigurierte Mindestversion der installierten App. Die Diagnose liest native Fenstertitel nach deren asynchroner Cocoa-Aktualisierung erneut; sie setzt keine Titel selbst und schwächt die externen Prüfkriterien nicht ab.

Auf echten Desktop-Systemen zusätzlich prüfen:

1. Zwei unterschiedliche PDFs aus dem Dateimanager öffnen und beide gleichzeitig sehen.
2. In beiden Fenstern eine andere Markierung zeichnen. Zoomen/Seitenwechsel in A dürfen B nicht verändern.
3. Beide unter verschiedenen Namen speichern, in einem anderen Viewer öffnen und wieder laden. Abbrechen eines Dateidialogs darf das andere Dokument nicht beeinflussen.
4. **Neues Fenster** und die Schließtaste prüfen. Auf macOS auch **⌘N**, Fenstermenü, Dock-Aktivierung und **⌘W** prüfen. Bei ungesicherten Änderungen erst abbrechen, danach ausdrücklich verwerfen.
5. Einen offenen Textentwurf bei externem Dateiöffnen/Schließen abbrechen; Text und Fokus müssen erhalten bleiben. **⌘Q** mit mehreren ungesicherten Fenstern prüfen.
6. Mehrere große Pläne verwenden und den Ressourcenverbrauch beobachten. Synthetische oder freigegebene Dateien verwenden; private Pläne gehören nicht in das Repository oder die Testartefakte.
7. Aus dem Finder, Explorer oder Linux-Dateimanager eine PDF auf die Arbeitsfläche ziehen. Im Hauptfenster und einem weiteren Fenster beide Einfügepositionen prüfen. Der Dialog soll genau einmal im Zielfenster erscheinen. Das jeweils andere Dokument muss unverändert bleiben.
