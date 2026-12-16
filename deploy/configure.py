"""Erzeugt lokale Konfiguration, ohne vorhandene Schlüssel zu überschreiben."""
import argparse, pathlib, re, secrets, os
parser=argparse.ArgumentParser()
parser.add_argument("app_domain")
parser.add_argument("media_domain")
args=parser.parse_args()
domain=re.compile(r"(?=.{1,253}$)(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,63}$")
for value in (args.app_domain,args.media_domain):
    if not domain.fullmatch(value): parser.error("Bitte vollständigen Domainnamen verwenden.")
if args.app_domain.lower()==args.media_domain.lower(): parser.error("Zwei unterschiedliche Domains nötig.")
root=pathlib.Path(__file__).resolve().parents[1]
env=root/".env.production"; lk=root/"deploy/livekit.generated.yaml"
if env.exists() or lk.exists(): parser.error("Konfiguration existiert bereits; keine Schlüssel überschrieben.")
key="sb_"+secrets.token_hex(16); secret=secrets.token_hex(32); password=secrets.token_hex(16)
envtext=f"""PORT=3000
APP_DOMAIN={args.app_domain}
MEDIA_DOMAIN={args.media_domain}
APP_ORIGIN=https://{args.app_domain}
COOKIE_SECURE=true
ADMIN_NAME=admin
ADMIN_PASSWORD={password}
LIVEKIT_HTTP_URL=http://127.0.0.1:7880
LIVEKIT_WS_URL=wss://{args.media_domain}
LIVEKIT_API_KEY={key}
LIVEKIT_API_SECRET={secret}
"""
yaml=f"""port: 7880
bind_addresses: ["127.0.0.1"]
rtc:
  tcp_port: 7881
  port_range_start: 50000
  port_range_end: 60000
  use_external_ip: true
redis:
  address: "127.0.0.1:6379"
keys:
  {key}: "{secret}"
room:
  auto_create: false
  max_participants: 200
  empty_timeout: 300
turn:
  enabled: true
  udp_port: 3478
webhook:
  api_key: {key}
  urls:
    - http://127.0.0.1:3000/livekit-webhook
"""
for path,content in [(env,envtext),(lk,yaml)]:
    with os.fdopen(os.open(path,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600),"w") as out:out.write(content)
print("Lokale Konfiguration erzeugt. Admin-Passwort und Schlüssel stehen nur in .env.production.")
