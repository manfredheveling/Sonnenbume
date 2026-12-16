# Serverinstallation (Entwurf)
Für einen eigenen Linux-Server oder VPS mit öffentlicher IP. Kein Server wurde gebucht. Benötigt Docker Engine und Compose v2, Python 3, zwei DNS-Namen (App / Medien) mit entsprechender IPv4; IPv6 nur eintragen, wenn tatsächlich erreichbar. Eine öffentliche IP und ausreichend Upload sind bei Heimanschlüssen besonders wichtig.

1. Repository ausschließlich auf den neuen Server klonen. Docker aus offizieller Paketquelle installieren.
2. DNS für App und Medien auf die tatsächliche IP setzen. Keine anderen Projekte ändern.
3. `python3 deploy/configure.py chat.example.de media.example.de` generiert individuelle Schlüssel, Admin-Passwort und Konfiguration. Beispielnamen durch echte Namen ersetzen. Dateien bleiben lokal, nicht committen. Sichere Aufbewahrung des Admin-Passworts.
4. Firewall vorher prüfen: SSH nur für erlaubte Administratoren, TCP 80/443/7881, UDP 3478 und 50000–60000. 3000/6379/7880 dürfen nicht extern erreichbar sein. Firewall-Regeln und bestehende Dienste prüfen, damit kein Zugriff ausgesperrt wird.
5. `docker compose --env-file .env.production config --quiet`; Konfiguration nicht ausgeben, da sie Schlüssel enthält.
6. `docker compose --env-file .env.production up -d --build`; danach Containerstatus und HTTPS ohne Zertifikatswarnungen prüfen. Caddy stellt Zertifikate aus; LiveKit signalisiert über HTTPS/WSS. TURN/UDP und ICE/TCP sind vorbereitet. TURN/TLS für restriktive Netzwerke über den offiziellen LiveKit-VM-Generator nachrüsten/prüfen; dieser ist nicht Teil dieses Entwurfs.
7. Test-Admin, zweite Testanmeldung, Bildschirmfreigabe und Netzwechsel prüfen. Vor Freigabe mit 200 Clients testen.
8. Backup: `docker compose --env-file .env.production exec -T app node backup.mjs`. Ausgabe ist der Dateipfad im Volume. Kopien außerhalb des Servers verschlüsselt aufbewahren. Automatisierte externe Sicherung und Wiederherstellungstest sind noch offen.

Nur der Hauptadministrator vergibt Admin- und Raum-Neustartrechte. Ein autorisierter Neustart trennt die Teilnehmer; der VPS und LiveKit bleiben online. Keine Weboberfläche für Root/Host-Kommandos.

Wichtig: Docker ist hier nicht verfügbar, Compose wurde nur statisch geprüft. Tatsächlicher LiveKit-Dienst, Ports, TURN, Zertifikate, Schlüssel und Firewall sind erst auf dem ausgewählten Server zu prüfen. Produktionsfreigabe erst nach Tests. Referenzen: https://docs.livekit.io/transport/self-hosting/vm/ und https://docs.livekit.io/transport/self-hosting/deployment/ .

## Automatische Sicherung und Wiederherstellung
Der zusätzliche Compose-Dienst `backup` verwendet dieselbe lokal gebaute App-Image-Version, ohne Netzwerkzugriff. Er erstellt bei Bedarf nach jeweils 24 Stunden eine konsistente SQLite-Sicherung (Konten, Rollen, Sperren, Protokoll); Prüfintervall 15 Minuten. Nach erfolgreicher Sicherung werden ältere Sicherungen nach 14 Tagen gelöscht, die jüngste bleibt erhalten. Der SQLite-Integritätstest geschieht vor der Veröffentlichung der Sicherungsdatei.

- Kontrolle: `docker compose --env-file .env.production logs --tail=30 backup`.
- Manuelle zusätzliche Sicherung: siehe Schritt 8. Das Volume ist keine externe Sicherung: regelmäßig eine geprüfte Kopie verschlüsselt außerhalb des VPS aufbewahren. Automatischer externer Transfer ist noch nicht eingerichtet.
- Wiederherstellung zunächst als separate Testdatei, niemals direkt in die laufende Datenbank: `docker compose --env-file .env.production exec -T app node restore.mjs data/backups/DATEINAME.sqlite data/restored.sqlite`. Der Befehl prüft die Sicherung, erhält Konten/Rollen, verwirft alle alten Sitzungen und verweigert vorhandene Zieldateien.
- Für tatsächlichen Notfallwechsel erst Wartungsfenster, App und Backup-Dienst vollständig stoppen, ursprüngliche Datenbank inklusive WAL/SHM sicher archivieren, die geprüfte Wiederherstellungskopie als neue Datenbank übernehmen und Dienste neu starten. Vorher kein Löschen; nachher Anmeldung, Rollen, Sperren und LiveKit prüfen. Diesen Austausch erst auf dem Zielserver unter Aufsicht durchführen.
- Keine Sprach- oder Bildschirmaufzeichnungen werden durch dieses Datenbankbackup erstellt.
