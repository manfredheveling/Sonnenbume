"""Lokale HTTP-Tests ohne LiveKit, nur temporäre Testdaten. Vorher npm run build."""
import sqlite3,os,subprocess,urllib.request,urllib.error,http.cookiejar,json,time,secrets,tempfile,pathlib,socket
root=pathlib.Path(__file__).resolve().parents[1]
with socket.socket() as sock:
    sock.bind(("127.0.0.1",0)); port=sock.getsockname()[1]
base=f"http://127.0.0.1:{port}"; owner_pw=secrets.token_urlsafe(24); admin_pw=secrets.token_urlsafe(24)
# Cookie-Secure=false ist im Server absichtlich nur fuer localhost zulaessig.
base=f"http://localhost:{port}"
env=dict(os.environ,PORT=str(port),APP_ORIGIN=base,COOKIE_SECURE="false",ADMIN_NAME="TestOwner",ADMIN_PASSWORD=owner_pw,LIVEKIT_HTTP_URL="",LIVEKIT_WS_URL="",LIVEKIT_API_KEY="",LIVEKIT_API_SECRET="")
with tempfile.TemporaryDirectory() as temp:
    p=pathlib.Path(temp); (p/"dist").symlink_to(root/"dist",target_is_directory=True)
    s=subprocess.Popen(["node",str(root/"server.mjs")],cwd=temp,env=env,stdout=subprocess.PIPE,stderr=subprocess.PIPE)
    try:
        def browser(): return urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
        a=browser(); b=browser()
        def call(c,path,data=None,origin=base):
            req=urllib.request.Request(base+path,data=None if data is None else json.dumps(data).encode(),headers={"Origin":origin,"Content-Type":"application/json"})
            try:
                with c.open(req,timeout=2) as r:return r.status,r.read()
            except urllib.error.HTTPError as e:return e.code,e.read()
        for i in range(50):
            try:
                if call(a,"/healthz")[0]==200:break
            except OSError:time.sleep(.1)
        else: raise RuntimeError("Server startet nicht.")
        def check(name,result,expected):
            assert result[0]==expected,(name,result[0],expected,result[1][:200]); print("PASS",name)
            return json.loads(result[1]) if result[1].startswith(b"{") else None
        check("Startseite",call(a,"/"),200)
        own=check("Owner Login",call(a,"/api/login",{"name":"TestOwner","password":owner_pw}),200)["user"]
        assert own["role"]=="owner" and own["canRestart"]
        check("Registrierung",call(b,"/api/register",{"name":"TestAdmin","password":admin_pw}),200)
        check("Konto wartet",call(b,"/api/login",{"name":"TestAdmin","password":admin_pw}),403)
        uid=next(x["id"] for x in check("Benutzerliste",call(a,"/api/admin/users"),200)["users"] if x["name"]=="TestAdmin")
        check("Freigabe",call(a,"/api/admin/user",{"id":uid,"status":"approved"}),200)
        check("Mitglied Login",call(b,"/api/login",{"name":"TestAdmin","password":admin_pw}),200)
        check("Kein Adminrecht",call(b,"/api/admin/users"),403)
        check("Mitglied darf nicht Admin werden",call(b,"/api/admin/role",{"id":uid,"role":"admin","canRestart":True}),403)
        check("Owner vergibt Adminrecht",call(a,"/api/admin/role",{"id":uid,"role":"admin","canRestart":False}),200)
        u=check("Admin ohne Neustartrecht",call(b,"/api/me"),200)["user"]; assert u["role"]=="admin" and not u["canRestart"]
        check("Admin kann nicht Owner demotieren",call(b,"/api/admin/role",{"id":own["id"],"role":"member","canRestart":False}),403)
        check("Owner delegiert Neustart",call(a,"/api/admin/role",{"id":uid,"role":"admin","canRestart":True}),200)
        assert check("Admin mit Neustartrecht",call(b,"/api/me"),200)["user"]["canRestart"]
        check("Serverstatus",call(b,"/api/admin/health"),200)
        check("Audit nur Owner",call(b,"/api/admin/audit"),403)
        check("Owner Audit",call(a,"/api/admin/audit"),200)
        check("Fremder Origin",call(b,"/api/logout",{},origin="https://invalid.example"),403)
        check("Kein LiveKit",call(b,"/api/token",{}),503)
        check("Owner sperrt Admin",call(a,"/api/admin/user",{"id":uid,"status":"blocked"}),200)
        check("Sitzungsentzug",call(b,"/api/admin/health"),401)
        subprocess.run(["node",str(root/"backup.mjs")],cwd=temp,check=True,capture_output=True)
        assert len(list((p/"data/backups").glob("*.sqlite")))==1
        print("PASS SQLite Backup")
        snapshot=next((p/"data/backups").glob("*.sqlite"))
        target=p/"data/restored.sqlite"
        subprocess.run(["node",str(root/"restore.mjs"),str(snapshot),str(target)],cwd=temp,check=True,capture_output=True)
        with sqlite3.connect(target) as recovered:
            assert recovered.execute("PRAGMA integrity_check").fetchone()==("ok",)
            assert recovered.execute("SELECT COUNT(*) FROM users").fetchone()==(2,)
            assert recovered.execute("SELECT COUNT(*) FROM sessions").fetchone()==(0,)
            assert recovered.execute("SELECT role FROM users WHERE name='TestOwner'").fetchone()==("owner",)
        print("PASS Wiederherstellung, Konten und Rollen erhalten, Sitzungen verworfen")
        retry=subprocess.run(["node",str(root/"restore.mjs"),str(snapshot),str(target)],cwd=temp,capture_output=True)
        assert retry.returncode!=0
        with sqlite3.connect(target) as recovered:
            assert recovered.execute("SELECT COUNT(*) FROM users").fetchone()==(2,)
        print("PASS Kein Überschreiben vorhandener Wiederherstellung")
        bad=p/"bad.sqlite";bad.write_bytes(b"not sqlite")
        retry=subprocess.run(["node",str(root/"restore.mjs"),str(bad),str(p/"data/invalid.sqlite")],cwd=temp,capture_output=True)
        assert retry.returncode!=0 and not (p/"data/invalid.sqlite").exists()
        print("PASS Defekte Sicherung abgewiesen")
        # Vorhandene alte Sicherung löst sofort eine tägliche Sicherung aus.
        past=time.time()-15*86400;os.utime(snapshot,(past,past))
        worker=subprocess.Popen(["node",str(root/"backup.mjs"),"--daily"],cwd=temp,stdout=subprocess.PIPE,stderr=subprocess.PIPE)
        try:
            for i in range(50):
                if not snapshot.exists() and len(list((p/"data/backups").glob("*.sqlite")))==1:break
                time.sleep(.1)
            else:raise AssertionError("Automatische Sicherung oder Aufbewahrung fehlgeschlagen.")
            print("PASS Automatische Sicherung und 14-Tage-Aufbewahrung")
        finally:worker.terminate();worker.wait(timeout=5)
    finally:
        s.terminate(); s.wait(timeout=5)
