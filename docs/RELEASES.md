# Installierbare Testversionen vollständig aus GitHub

Eine lokale Entwicklungsumgebung beim Projektinhaber ist nicht erforderlich. GitHub Actions installiert die Compiler, baut die App und stellt herunterladbare Installationsdateien bereit. Der Browser-/Pages-Workflow bleibt erhalten.

Freigegebene Installer stehen ohne GitHub-Konto in der [Downloadtabelle mit macOS-Installationsanleitung](../README.md#downloads). Ältere Versionen, ihre Prüfsummen, Plattform-Manifeste und der zugehörige Quellcode bleiben im [öffentlichen Release-Archiv](https://github.com/roju0ch/PDF-Annotation-Editor/releases).

## Pakete und Bedienung ohne Compiler

| Plattform           | Paket         | Installation / Voraussetzung                                                                                                                                                               |
| ------------------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Windows x64         | `.exe` (NSIS) | Installer starten. Enthält den WebView2-Offline-Installer; deshalb wesentlich größer als zuvor. Unterstütztes Windows mit aktuellem WebView2; kein Download der PDF-Bibliothek beim Start. |
| macOS Intel         | `.dmg`        | DMG öffnen, PDF Viewer nach Programme ziehen. Separater x86_64-Build.                                                                                                                      |
| macOS Apple Silicon | `.dmg`        | DMG öffnen, App nach Programme ziehen. Nativer ARM64-Build.                                                                                                                                |
| Linux x64           | `.AppImage`   | Datei ausführbar machen und starten. Auf Ubuntu 22.04 gebaut; benötigt kompatibles Linux/glibc, Grafikstack und gegebenenfalls FUSE 2 bzw. AppImage-Extraktion.                            |
| Debian/Ubuntu x64   | `.deb`        | Über die Paketverwaltung installieren. Fehlende Systemabhängigkeiten, insbesondere WebKitGTK 4.1, müssen dort installiert werden; deren Erstinstallation kann Internet benötigen.          |
| Android ARM64       | `.apk`        | Testinstallation aus erlaubter Quelle. Android API 24+ mit aktuellem System-WebView; keine Play-Store-Veröffentlichung.                                                                    |
| iOS ARM64 Simulator | `.app` im ZIP | Nur für den iOS-Simulator auf einem Mac; kein auf iPhone/iPad installierbares IPA. Native PDF-Registrierung und App-Start werden in CI geprüft.                             |
| iPadOS ARM64         | `.ipa`       | Ad-Hoc-Installation auf registrierten iPads ab iPadOS 17. Signiertes Artefakt über den manuellen Workflow in einem privaten Repository. |

Nach einem PR-Build: **Actions → Test release pipeline → Lauf → Artifacts → installer-…**. Das heruntergeladene ZIP entpacken und den enthaltenen Installer verwenden. Die Plattform-Manifeste enthalten Version, Build-ID, Commit, Dateigröße, SHA-256 und Signierungsmodus. Artefakte bleiben 14 Tage erhalten. Die aktuellen tatsächlichen Build-Ergebnisse und Einschränkungen stehen im PR; ein vorgesehener Pakettyp allein ist kein Nachweis eines erfolgreichen Builds.

**Mehrere Desktop-Fenster:** Der Desktop-Workflow prüft zwei synthetische PDFs in sichtbaren Fenstern desselben Prozesses. macOS nutzt Launch Services. Windows und Linux prüfen die native Argumentweiterleitung, Linux in einer eigenen D-Bus- und Xvfb-Sitzung. `native-window-tests` wird für die separate Diagnose-App aktiviert. Die herunterladbaren Installer werden vorher regulär gebaut. Signierte Windows- und macOS-Probeläufe überspringen die Diagnose-App. [Bedienung und ergänzende Geräteprüfung](MULTIPLE_WINDOWS.md).

Nach dem Merge kann **Actions → Test release pipeline → Run workflow** alle Pakete erneut erzeugen, ohne etwas zu veröffentlichen. `signed` bleibt zunächst ausgeschaltet. Die eigenständigen Workflows für Desktop und Android sind ebenfalls manuell ausführbar. Der Projektinhaber braucht weder Node noch Rust, Xcode oder Android Studio.

**Dateizuordnung:** Die Pakete deklarieren `.pdf` und `application/pdf`. Windows-NSIS registriert **Öffnen mit** und **Standard-Apps**, ohne die vorhandene Auswahl zu überschreiben. DEB installiert eine Desktop-Datei mit Dateinamenübergabe; die AppImage benötigt zusätzlich eine ausdrückliche Desktop-Integration. macOS/iOS enthalten `CFBundleDocumentTypes`; Android enthält den von Tauri generierten `ACTION_VIEW`-Filter. CI prüft die tatsächlichen Paketinhalte und führt unter Windows sowie Linux zusätzlich Installations-/Deinstallationsprüfungen mit einer vorhandenen PDF-Standardzuordnung aus. Das ersetzt keinen echten Dateiöffnungs-/Gerätetest. [Standardprogramm auf jedem System auswählen](FILE_ASSOCIATIONS.md).

## Build-ID prüfen

1. Bei einem Testpaket aus GitHub Actions die Kennung im Dateinamen ablesen. Zum Beispiel gehört zu `installer-12345678901.2-macos-apple-silicon.zip` die DMG mit der Build-ID `12345678901.2-macos-apple-silicon`.
2. Vor dem Ersetzen die laufende App beenden (am Mac mit **⌘Q**). Die installierte App aus **Programme** starten. Die Build-ID auf dem Startbildschirm muss mit der Kennung des Pakets übereinstimmen.
3. Ist schon eine PDF geöffnet, oben auf die Seiten- und Zoomanzeige klicken. Unter **Ansicht und Navigation** das Feld **Build-ID** anklicken und mit **⌘C** oder **Strg+C** kopieren. Bei Fehlermeldungen genügt diese Kennung zur Zuordnung des Builds.

Die erste Zahl ist die GitHub-Actions-Lauf-ID, die zweite der Ausführungsversuch. Der letzte Teil bezeichnet die Zielplattform. Die Kennung wird beim Bauen in die App eingebettet und bleibt offline, nach Neustarts und bei erneuter Installation desselben Pakets gleich. Lokale Builds bekommen bei jedem Build eine zufällige Kennung mit `local-`. Die ID enthält keine Geräte- oder Dokumentdaten.

Bei öffentlichen Vorabversionen bleiben die Downloadnamen pro Version fest. Die Build-IDs stehen in den neuen Release-Hinweisen und als `buildId` in der jeweiligen Plattform-JSON neben Commit und Prüfsummen. Linux-AppImage und DEB enthalten denselben Build. Zur Prüfung einer einzelnen Datei dient weiterhin ihr SHA-256-Wert.

## Freigegebenes Tag und Veröffentlichung

1. Versionsänderung per PR freigeben. `package.json`, beide Versionsstellen in `package-lock.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml` und der eigene Eintrag in `src-tauri/Cargo.lock` müssen übereinstimmen.
2. Nach grünen Tests/Review mergen. Für den ersten Durchlauf ist `0.1.0` vorgesehen. Erlaubt sind ausschließlich `0.x.y` mit Minor/Patch bis 999. Eine spätere stabile 1.x-Veröffentlichung erfordert eine bewusste Änderung des Workflows.
3. Das Tag **v0.1.0** ausdrücklich freigeben und von Codex in der Cloud auf dem gewünschten freigegebenen `main`-Commit erstellen und pushen lassen. Dafür braucht der Eigentümer kein lokales Git. Noch kein Tag im Rahmen des Infrastruktur-PR erzeugen.
4. Der Tag-Push startet dieselben Browserprüfungen sowie alle Paket-Builds. Validierung lehnt unpassende Versionen und Commits außerhalb der `main`-Historie ab. Ein Tag allein umgeht keine fehlgeschlagenen Tests.
5. Erst nach erfolgreichen Prüfungen und Plattform-Builds lädt der Job `publish` die Installer desselben Laufs. Er prüft Version, Commit, Inventar und SHA-256 jedes Pakets, erstellt einen Entwurf und veröffentlicht ihn als **Vorabversion** mit deaktiviertem **Latest**. Die Quellcode-Archive gehören zum selben Git-Tag. Die Desktop-Pakete enthalten die AGPL-Lizenz.
6. Anschließend prüft der Job `downloads` die öffentlichen Installer und öffnet oder aktualisiert einen Pull Request für den Downloadabschnitt der README. Mit dem Review und Merge dieses PR werden die Links auf der Projektstartseite sichtbar.

Kein automatisches Merge und keine stabile Veröffentlichung. `v1.*` startet diesen Workflow nicht. PRs und manuelle Builds haben keinen Veröffentlichungspfad. Veröffentlichte Versionen werden nicht überschrieben. Nach einem Fehler im Upload kann ein unvollständiger Draft verbleiben: prüfen, diesen Draft löschen (nicht das Tag) und den fehlgeschlagenen Lauf erneut starten. Bestehende öffentliche Releases bleiben unangetastet.

Unter **Settings → Rules → Rulesets** empfiehlt sich eine Tag-Regel für `v*`, die Erstellung auf freigabeberechtigte Personen beschränkt und Änderung/Löschung verbietet. Branchschutz/Review für `main` verwenden. Diese Repository-Regeln werden durch den PR nicht automatisch verändert. Ein mit dem normalen Workflow-`GITHUB_TOKEN` gepushtes Tag löst keinen weiteren Workflow aus; Tags deshalb durch einen berechtigten Menschen/Codex-Zugang erstellen, nicht über einen solchen Bot-Token. Eine GitHub-Release-Seite vorab manuell zu veröffentlichen ist nicht Teil dieses Ablaufs.

### Automatische Wiederholung bei Kapazitätsengpässen

Nach einem fehlgeschlagenen Release-Tag-Lauf prüft **Retry release on runner shortage** die Jobdaten des jeweiligen Versuchs. Nur wenn alle betroffenen Jobs ohne Runner und ohne ausgeführte Schritte geblieben sind und GitHub sowohl die gescheiterte Runner-Zuteilung als auch den Kapazitätsengpass meldet, startet der Workflow **Re-run failed jobs**. Erfolgreiche Jobs bleiben erhalten. Insgesamt sind bis zu drei Versuche einschliesslich manueller Wiederholungen für die Automatik vorgesehen.

Test- und Buildfehler, gemischte Fehler, manuelle Abbrüche und unbekannte Meldungen lösen keine Wiederholung aus. Die Freigabeprüfungen bleiben unverändert. Unter **Actions** zeigt der ursprüngliche Lauf die Versuche. Der separate Workflow verwendet ausschliesslich Code vom Standardbranch und benötigt keine zusätzlichen Secrets.

### Welche Version erscheint in der README?

Es gilt die numerisch höchste veröffentlichte Vorabversion mit einem gültigen `v0.x.y`-Tag und dem vollständigen Release-Inventar. Dieses umfasst sechs versionierte Installer für fünf Plattform-/Architektur-Kombinationen, die zugehörigen fünf Manifeste und `SHA256SUMS.txt`. Alle Dateien müssen von GitHub als vollständig hochgeladen gemeldet sein. Entwürfe, unvollständige Versionen und stabile Releases sind von der Auswahl ausgeschlossen. Vor dem Schreiben prüft der Job die sechs von GitHub gemeldeten, taggebundenen Installer-URLs mit anonymen HTTP-Anfragen. Ein Zugriffsfehler lässt die bisherige Tabelle stehen.

Alle Tags teilen sich für die README einen serialisierten Job und den reservierten PR-Branch `automation/release-downloads`. Jeder Lauf liest das Release-Archiv erneut und berücksichtigt die Version auf `main` sowie im ausstehenden Vorschlag. Auch ein verspäteter Lauf kann so keine ältere Version eintragen. Eine Wiederholung verwendet das bereits vollständig veröffentlichte Release und den vorhandenen PR. Bei einem Fehler nach erfolgreicher Veröffentlichung genügt **Re-run failed jobs**.

Der Tag-Job `publish` erhält `contents: write`. Nur der nachgelagerte README-Job erhält zusätzlich `pull-requests: write`. Er schreibt ausschließlich auf den reservierten PR-Branch. Für automatische Vorschläge muss GitHub unter **Settings → Actions → General → Workflow permissions** die Option **Allow GitHub Actions to create and approve pull requests** erlauben. Der Job erstellt Vorschläge, das Review erfolgt durch einen Menschen. Ist die Option gesperrt, lässt sich der bereits gepushte Branch in GitHub manuell als PR gegen `main` öffnen. Erforderliche Reviews und Prüfungen gelten wie bei anderen PRs. Nur ein neuer freigegebener Tag oder die Wiederholung seines Laufs kann den Veröffentlichungspfad auslösen.

## Signierung und Notarisierung

Anfangs sind Desktop-Artefakte **unsigniert bzw. auf Apple Silicon ad-hoc-signiert**. Gatekeeper/SmartScreen können sie blockieren oder warnen; eine Prüfsumme ersetzt kein Herausgeberzertifikat. Es gibt keinen Updater und keinen Tauri-Updater-Schlüssel.

Secrets unter **Settings → Secrets and variables → Actions → Secrets** hinterlegen, Schalter unter **Variables**. Keine Schlüssel in Git, Issues, PR-Kommentaren, Logs oder normalen Artefakten. Base64 ist nur eine Transportdarstellung, keine Verschlüsselung. Schlüssel und Passwörter separat sicher sichern. Optional kann die Organisation zusätzlich geschützte GitHub-Environments vorsehen.

### Windows

- `WINDOWS_CERTIFICATE_BASE64`: PFX/P12 mit privatem Code-Signing-Schlüssel, einzeilig Base64.
- `WINDOWS_CERTIFICATE_PASSWORD`: PFX-Passwort.
- Variable `SIGN_WINDOWS=true` erst nach Einrichtung setzen.

Der Windows-Job importiert das Zertifikat in den kurzlebigen Benutzer-Zertifikatsspeicher, erzeugt eine temporäre Tauri-Konfiguration mit Thumbprint, SHA-256 und RFC-3161-Zeitstempel (`timestamp.digicert.com`) und prüft die fertige EXE mit `Get-AuthenticodeSignature`. Die PFX-Datei wird direkt nach dem Import gelöscht. Verlangt der Anbieter HSM/Token/Cloud-Signing statt eines exportierbaren PFX, muss dessen OIDC-/Signierintegration ergänzt werden; dieser PFX-Pfad ersetzt sie nicht. SmartScreen-Reputation ist auch mit gültiger Signatur nicht garantiert.

### macOS

Die öffentlichen macOS-Testversionen werden ohne kostenpflichtige Apple-Mitgliedschaft verteilt. Die [Installation mit Gatekeeper-Freigabe](../README.md#downloads) gilt für die Intel- und die Apple-Silicon-DMG. Die bereits vorhandene optionale Developer-ID-Konfiguration würde eine entsprechende Apple-Mitgliedschaft, ein **Developer ID Application**-Zertifikat samt privatem Schlüssel und die Berechtigung zur Notarisierung voraussetzen.

- `APPLE_CERTIFICATE`: P12, einzeilig Base64.
- `APPLE_CERTIFICATE_PASSWORD`: P12-Passwort.
- `APPLE_SIGNING_IDENTITY`: vollständiger Developer-ID-Name inklusive Team-ID.
- `APPLE_API_ISSUER`: Issuer-ID des App-Store-Connect-Teams.
- `APPLE_API_KEY`: Key-ID.
- `APPLE_API_KEY_BASE64`: Inhalt des zugehörigen privaten `.p8`-Schlüssels als Base64.
- Variable `SIGN_MACOS=true`.

Tauri übernimmt Code-Signing und Notarisierung für beide Architekturen. Der Job prüft das angeheftete Notarisierungsticket mit `xcrun stapler validate`. Der `.p8`-Schlüssel wird ausschließlich im temporären Runner-Verzeichnis abgelegt und auch bei Fehlern entfernt. `APPLE_API_KEY_PATH` wird daraus zur Laufzeit erzeugt. Kein persönliches Apple-ID-Passwort speichern.

### Android

Tauri 2 verwendet den gemeinsamen Rust-Library-Einstieg mit `mobile_entry_point`. Der Android-Gradle-Unterbau und die Launcher-Icons aus dem eingecheckten SVG werden mit der im Lockfile fixierten Tauri-CLI in CI neu erzeugt; `src-tauri/gen/` und Build-Verzeichnisse bleiben aus Git ausgeschlossen. Compile-SDK 36, Build Tools 35, NDK 28 und Java 17 werden im Runner installiert. Zunächst wird nur `aarch64` gebaut; kein x86-Emulator- oder 32-Bit-APK.

Jede installierbare APK braucht eine Signatur. Ohne eigene Secrets erzeugt CI einen **neuen 30 Tage gültigen Testschlüssel pro Lauf**, signiert die Release-APK, prüft `apksigner verify` und 16-KB-Zip-Ausrichtung und verwirft den privaten Schlüssel. Diese APKs heißen **PDF Viewer Test** und verwenden die Produktionskennung mit zusätzlichem `.test`. So können sie neben der bisherigen Haupt-App installiert werden. `android-config.mjs` liefert dieselbe Konfiguration an Init und Build; vor Artefaktfreigabe wird die tatsächliche Paketkennung aus `aapt dump badging` geprüft. Dauerhaft signierte Builds behalten die ursprüngliche Produktionskennung.

**Updates zwischen temporären Testläufen benötigen weiterhin eine Deinstallation der Test-App**, weil deren Schlüssel wechselt; vorher deren PDFs speichern. Die Haupt-App muss dafür nicht entfernt werden. Ungesicherte Inhalte einer alten App werden nicht automatisch übernommen; ein privater temporärer Export-Cache ist kein Recovery-Journal. Nicht als dauerhaft verteilte Android-Version verwenden.

Für dauerhaft aktualisierbare APKs einmal einen eigenen Schlüssel erzeugen (z. B. in einem vertrauenswürdigen Cloud-Terminal mit `keytool -genkeypair -keystore release.jks -alias pdf-editor -keyalg RSA -keysize 2048 -validity 10000 -storetype JKS`; Passwörter interaktiv eingeben). Den Schlüssel sicher herunterladen/sichern, aus dem Cloud-Arbeitsverzeichnis entfernen und über GitHub als Secrets hinterlegen. Niemals als Workflow-Artefakt veröffentlichen. Die Erzeugung und Sicherung eines langfristigen privaten Schlüssels erfolgt durch den Verantwortlichen; der Infrastruktur-PR erzeugt keinen solchen Schlüssel.

- `ANDROID_KEYSTORE_BASE64`: JKS/P12 als einzeiliges Base64.
- `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`.
- Variable `SIGN_ANDROID=true`.

`sign-android.sh` benutzt dann ausschließlich diesen Schlüssel; fehlende Secrets führen zum Fehler, nicht zum stillen Wechsel auf einen Testschlüssel. Der öffentliche Zertifikat-Fingerprint steht im Prüflog; vor dauerhafter Verteilung gegen die eigene gesicherte Identität prüfen. Für Updates Paket-ID und Schlüssel beibehalten und Versionsnummer/versionCode erhöhen. Tauri leitet den versionCode aus Major/Minor/Patch ab; Tags werden nicht wiederverwendet. Für Play Store sind AAB, Play App Signing und weitere Geräte-/Policy-Prüfungen gesondert einzurichten; hier ist nur APK/Sideload vorgesehen.

### iOS / iPadOS

**iPadOS builds and native PDF tests** baut mit dem fixierten Tauri-CLI für ARM64-Simulator und ARM64-Gerät. Es führt Swift-Dateitests aus, prüft die erzeugten Bundles auf Plattform, Mindestversion, iPad-Gerätefamilie, Ausrichtungen und PDF-Zuordnung und installiert die Simulator-App auf einem iPad-Simulator. Das Simulator-ZIP verbleibt unter `ios-simulator-app-and-test-evidence`.

Für ein installierbares Ad-Hoc-IPA den Workflow in einem privaten Repository mit aktiviertem `sign_device` ausführen. Die geschützte GitHub-Umgebung `ios-device-signing` stellt `IOS_APPLE_TEAM_ID`, `IOS_CERTIFICATE`, `IOS_CERTIFICATE_PASSWORD` und `IOS_MOBILE_PROVISION` bereit. CI prüft die Signatur und das Profil und stellt das Paket als `ipados-arm64-ad-hoc-…` bereit. Der öffentliche Test-Release veröffentlicht keine iPad-Geräteinstallationsdatei. [Apple-Konfiguration, Installation und TestFlight](IPADOS.md#auf-einem-ipad-installieren).

### Signierung vor einer Tag-Freigabe prüfen

Nach Hinterlegen der Secrets und passenden `SIGN_*`-Variablen den Release-Workflow manuell mit `signed=true` ausführen. Das ist weiterhin ein reiner Artefakt-Build ohne Veröffentlichung. Erst nach Prüfung von Identität, Signaturen/Notarisierung und Installation das Versions-Tag freigeben. Im Infrastruktur-PR stehen keine privaten Zertifikate zur Verfügung; deren erfolgreiche Verwendung darf daher nicht behauptet werden.

## Offline-Nutzung und Grenzen

`frontendDist=../dist`, relative Vite-Pfade und lokal eingebundene MuPDF-WASM-/Worker-Dateien machen die installierte App unabhängig von GitHub Pages oder einem laufenden Entwicklungsserver. PDF-Dateien bleiben auf dem Gerät. Keine CDN-Laufzeitbibliotheken, keine Anmeldung, Telemetrie oder Online-Konvertierung. Internet wird für den CI-Build und den einmaligen Paketdownload benötigt, danach nicht zum Öffnen, Kommentieren und Exportieren von PDFs. Optionale Quellcode-Links sind selbstverständlich offline nicht erreichbar.

`tests/e2e/offline.spec.ts` startet einen frischen Browserkontext, stellt ausschließlich die tatsächlichen `dist`-Dateien wie ein lokaler App-Asset-Server bereit, lädt Worker/WASM kalt und prüft PDF-Anzeige, native Annotation und Export. Jeder andere Zugriff wird abgewiesen; die Test-Origin ist absichtlich nicht auflösbar. Chromium verwendet zusätzlich den Browser-Offline-Schalter. Firefox verweigert damit bereits die Navigation vor der lokalen Bereitstellung und verwendet deshalb ausschließlich die vollständige Request-Abfangung ohne diesen Schalter. Der Test ersetzt weder eine Betriebssysteminstallation noch eine Geräteprüfung. Windows enthält den WebView2-Offline-Installer; macOS nutzt das System-WebKit, Android den System-WebView. Linux-DEB-Pakete haben Systemabhängigkeiten; AppImage bündelt mehr Bibliotheken, ist aber kein vollständiges Betriebssystem. Kein pauschales Versprechen für beliebige alte WebViews, Distributionen oder CPUs.

Die Android-App berücksichtigt Status-/Navigationsleisten und Displayausschnitte über native WindowInsets. „Bild aus Zwischenablage“ liest PNG/JPEG über einen lokalen Android-Plugin aus freigegebenen content://-URIs; es verlangt keine Browser-Clipboard-Freigabe und keine allgemeinen Speicherrechte. Der Zugriff erfolgt ausschließlich nach dem Einfügebefehl bei fokussierter App. Abgelaufene URI-Freigaben benötigen erneutes Kopieren oder den Bild-Dateidialog. Die Android-Dateiauswahl, Blob-Download-/Exportübergabe, Zwischenablage und Gesten müssen weiterhin auf einem realen Gerät geprüft werden. [Android-Prüfung und Fehlergrenzen](ANDROID.md). Ein erfolgreich signiertes APK beweist noch keine vollständige Android-Bedienung. Desktop-Installationen und Betriebssystem-Sicherheitsdialoge sind ebenfalls separat zu prüfen. Das Browser-Pages-Angebot bleibt zunächst ohne Offline-PWA; die Offline-Zusage in diesem Schritt bezieht sich auf installierte Pakete und deren eingebettete Dateien.
