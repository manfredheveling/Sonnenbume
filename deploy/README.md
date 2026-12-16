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
