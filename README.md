# Sonnenbume 🌻

Eigenständiger Sprachchat, unabhängig von allen anderen Projekten. Ziel: ein gemeinsamer Raum für 200 gleichzeitig verbundene Personen, Audio und maximal eine HD-Bildschirmfreigabe, keine Webcam, Serverbudget bis 50 EUR/Monat.

## Entwicklungsstand
Erster Entwicklungsstand: Weboberfläche und serverseitige Anmeldung mit Freigabe durch den Administrator, LiveKit-Anbindung. Noch nicht produktiv. Keine Teilnehmerkapazität garantiert, keine Serverbuchung. Zugangsdaten ausschließlich auf dem Server, niemals in GitHub.

## Lokal starten
Node.js 22.13+ (SQLite integriert), npm. `npm install`, `npm run build`, dann Umgebungsvariablen aus .env.example in eine lokale .env kopieren und konfigurieren, `npm start`. Für lokalen Test APP_ORIGIN=http://localhost:3000 und COOKIE_SECURE=false. Kein Sprachbetrieb ohne LiveKit. Für produktiven Betrieb gültiges HTTPS/WSS, sichere Cookies und getrennte LiveKit-API-Adresse konfigurieren.

## Vor Veröffentlichung
- Server, Domain, TLS, TURN und Firewall gemäß https://docs.livekit.io/transport/self-hosting/vm/ einrichten.
- Abhängigkeiten installieren, Lockfile erzeugen, Sicherheitsprüfung und Integrationstests.
- Sicherung der SQLite-Datenbank und Überwachung von CPU, Traffic, RAM und Paketverlust einrichten.
- 200 Benutzer mit mehreren Sprechern und genau einer Bildschirmfreigabe im Lasttest prüfen; Browser-Kompatibilität inklusive Android und iPhone überprüfen. Hintergrundbetrieb und Bildschirmfreigabe sind browserabhängig.
- Datenschutz und Nutzungsregeln vor Einladungen festlegen.
- Keine Aufzeichnung, keine Webcam. Administrator-Freigabe ist zunächst eine vorgeschlagene Zugangslösung.

## Offene Sicherheits- und Funktionstests
Admin-Mikrofonsperren wirken im ersten Entwurf nur auf die aktuelle Medienverbindung. Sperren, Token-Widerruf/Rejoin, Bildschirmfreigabe-Berechtigungen bei Verbindungsabbruch und Browser-Benutzeraktivierung müssen vor dem produktiven Einsatz mit echtem LiveKit geprüft werden. Der Entwurf setzt eine einzelne Backend-Instanz voraus. Frontend und Login-API werden zunächst vom selben HTTPS-Server ausgeliefert; GitHub dient zur Versionsverwaltung.

## Verifizierter Stand 0.1 (16.12.2026)
- npm-Abhängigkeiten installiert; `package-lock.json` liegt vor.
- `npm run check` und `npm run build` erfolgreich (Hinweis: großer Client-Bundle, Optimierung offen).
- Lokaler HTTP-Integrationstest: Startseite, Registrierung, Admin-Anmeldung, Freigabe, Nutzer-Anmeldung, Ablehnung unberechtigter Admin-Aufrufe, Ablehnung fremder Origins, Kontosperre und Sitzungsentzug bestanden. Token-Endpunkt meldet ohne LiveKit korrekt 503.
- Echte WebRTC-Verbindungen, Bildschirmfreigabe, Audio, Medienmoderation, Sicherheits-Härtung und Lasttest bleiben offen.

## 0.2 – Servervorbereitung und Administratoren
Hauptadministrator (Owner), delegierbare Adminrechte und einzeln aktivierbares Recht, den Sprachraum neu zu starten. Kein Neustart des Betriebssystems durch die App. Rollenänderungen und Raumneustarts werden protokolliert. Container-Installationsentwurf und Konfigurationsgenerator: deploy/README.md. Lokal vorbereitete Bildschirmfreigabe fragt die Browser-Berechtigung vor dem Medienserver an; persistente Mikrofonsperren und signierter Join-Webhook sind ergänzt. Tests am realen Medienserver bleiben erforderlich.

Verifiziert 0.2: npm-Build und Syntaxprüfung erfolgreich; `python3 test/smoke.py` nach Build prüft 22 lokale Fälle inklusive Owner-Rechte, Delegation, Audit, Sicherung und Sitzungssperre. Compose-YAML statisch geprüft. Kein echter Neustart oder Live-Medienversuch ohne gemieteten Server durchgeführt.


## Datensicherung und Wiederherstellung (16.12.2026)
Tägliche lokale SQLite-Sicherung mit Integritätsprüfung und 14-Tage-Aufbewahrung, separater netzloser Backup-Dienst im Compose-Entwurf. Wiederherstellung nur als neue geprüfte Kopie, ohne alte Anmeldesitzungen. Konten, Rollen und Sperren bleiben erhalten. Lokale Tests inklusive defekter Sicherung, Schutz vor Überschreiben und automatischer Sicherung bestanden. Externe verschlüsselte Sicherungen, Compose-Laufzeit und echter Wechsel auf dem Zielserver bleiben offen.
