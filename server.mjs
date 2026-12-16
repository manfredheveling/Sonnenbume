import express from 'express';
import { DatabaseSync } from 'node:sqlite';
import { randomBytes, randomUUID, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { cpus, totalmem, freemem, loadavg, uptime } from 'node:os';
import { AccessToken, RoomServiceClient, TrackSource, WebhookReceiver } from 'livekit-server-sdk';
const app=express(), room='sonnenbume', maxParticipants=200;
const env=process.env, origin=env.APP_ORIGIN||'http://localhost:3000', secure=env.COOKIE_SECURE!=='false';
if (!secure && !/^http:\/\/localhost(?::\d+)?$/.test(origin)) throw Error('Unsichere Cookies nur für localhost.');
mkdirSync('data',{recursive:true,mode:0o700});
const db=new DatabaseSync('data/sonnenbume.db');
db.exec(`PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, name TEXT UNIQUE COLLATE NOCASE, password TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'member', status TEXT NOT NULL DEFAULT 'pending'); CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user_id TEXT NOT NULL, expiry INTEGER NOT NULL);`);
const columns=db.prepare('PRAGMA table_info(users)').all().map(c=>c.name);
if(!columns.includes('muted'))db.exec('ALTER TABLE users ADD COLUMN muted INTEGER NOT NULL DEFAULT 0');
if(!columns.includes('can_restart'))db.exec('ALTER TABLE users ADD COLUMN can_restart INTEGER NOT NULL DEFAULT 0');
db.exec('CREATE TABLE IF NOT EXISTS audit (id INTEGER PRIMARY KEY, at TEXT NOT NULL, actor TEXT NOT NULL, action TEXT NOT NULL, target TEXT NOT NULL)');
const log=(actor,action,target)=>db.prepare('INSERT INTO audit(at,actor,action,target) VALUES(?,?,?,?)').run(new Date().toISOString(),actor,action,target);
const hash=x=>createHash('sha256').update(x).digest('hex');
function passwordHash(p){const salt=randomBytes(16).toString('hex');return salt+':'+scryptSync(p,salt,64).toString('hex');}
function verify(p,h){const [s,d]=h.split(':');return timingSafeEqual(scryptSync(p,s,64),Buffer.from(d,'hex'));}
const users=db.prepare('SELECT * FROM users WHERE name=?'), byId=db.prepare('SELECT * FROM users WHERE id=?');
const credentials=(name,p)=>typeof name==='string'&&/^[\p{L}\p{N}_. -]{3,32}$/u.test(name)&&typeof p==='string'&&p.length>=12&&p.length<=128;
if(!db.prepare("SELECT id FROM users WHERE role='owner'").get()){
 const old=db.prepare("SELECT id FROM users WHERE role='admin' ORDER BY rowid LIMIT 1").get();
 if(old){db.prepare("UPDATE users SET role='owner', can_restart=1 WHERE id=?").run(old.id);}else{
 if(!credentials(env.ADMIN_NAME,env.ADMIN_PASSWORD))throw Error('Beim ersten Start ADMIN_NAME und ADMIN_PASSWORD (mindestens 12 Zeichen) setzen.');
 db.prepare("INSERT INTO users(id,name,password,role,status,can_restart) VALUES (?,?,?,'owner','approved',1)").run(randomUUID(),env.ADMIN_NAME,passwordHash(env.ADMIN_PASSWORD));
 }}
const lk=env.LIVEKIT_HTTP_URL&&env.LIVEKIT_WS_URL&&env.LIVEKIT_API_KEY&&env.LIVEKIT_API_SECRET?new RoomServiceClient(env.LIVEKIT_HTTP_URL,env.LIVEKIT_API_KEY,env.LIVEKIT_API_SECRET):null;
const permission=(screen=false,muted=false)=>({canPublish:!muted,canPublishData:false,canSubscribe:true,canUpdateMetadata:false,canPublishSources:screen?[TrackSource.MICROPHONE,TrackSource.SCREEN_SHARE,TrackSource.SCREEN_SHARE_AUDIO]:[TrackSource.MICROPHONE]});
let queue=Promise.resolve();
function serialized(f){const next=queue.then(f);queue=next.catch(()=>{});return next;}
const publicUser=u=>({id:u.id,name:u.name,role:u.role,status:u.status,muted:!!u.muted,canRestart:u.role==='owner'||!!u.can_restart});
const fail=(res,status,message)=>res.status(status).json({error:message});
app.disable('x-powered-by');
app.set('trust proxy','loopback');
app.use((req,res,next)=>{res.set({'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY','Permissions-Policy':'camera=(), microphone=(self), display-capture=(self)'});if(secure)res.set('Strict-Transport-Security','max-age=31536000');next();});
const receiver=lk?new WebhookReceiver(env.LIVEKIT_API_KEY,env.LIVEKIT_API_SECRET):null;
app.post('/livekit-webhook',express.text({type:['application/webhook+json','application/json'],limit:'128kb'}),async(req,res)=>{
 if(!receiver)return res.sendStatus(503);
 let event;try{event=await receiver.receive(req.body,req.headers.authorization);}catch{return res.sendStatus(401);}
 if(event.room?.name===room&&event.event==='participant_joined'&&event.participant?.identity){
  await serialized(async()=>{const id=event.participant.identity,u=byId.get(id);
   if(!u||u.status!=='approved')await lk.removeParticipant(room,id);
   else if(u.muted)await lk.updateParticipant(room,id,{permission:permission(false,true)});
  });
 }res.sendStatus(200);
});
app.use(express.json({limit:'8kb'}));
app.use('/api',(req,res,next)=>{res.set('Cache-Control','no-store');if(!['GET','HEAD'].includes(req.method)&&req.headers.origin!==origin)return fail(res,403,'Ungültiger Ursprung.');next();});
const limits=new Map();
function limit(req,res,next){const key=req.ip;const now=Date.now();if(limits.size>10000)for(const[k,v]of limits)if(v.until<now)limits.delete(k);let row=limits.get(key);if(!row||row.until<now)row={until:now+60000,count:0};limits.set(key,row);if(++row.count>8)return fail(res,429,'Bitte eine Minute warten.');next();}
function session(req){let t=(req.headers.cookie||'').match(/(?:^|;\s*)sb_session=([a-f0-9]{64})(?:;|$)/)?.[1];return t?db.prepare('SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=? AND s.expiry>?').get(hash(t),Date.now()):null;}
function auth(req,res,next){req.user=session(req);if(!req.user||req.user.status!=='approved')return fail(res,401,'Bitte anmelden.');next();}
function admin(req,res,next){if(!['owner','admin'].includes(req.user.role))return fail(res,403,'Keine Berechtigung.');next();}
function owner(req,res,next){if(req.user.role!=='owner')return fail(res,403,'Nur der Hauptadministrator darf dies ändern.');next();}
function media(req,res,next){if(!lk)return fail(res,503,'Sprachserver ist noch nicht eingerichtet.');next();}
function cookie(res,t,maxAge){res.cookie('sb_session',t,{httpOnly:true,secure,sameSite:'strict',maxAge,path:'/'});}
app.get('/api/me',(req,res)=>{const u=session(req);res.json({user:u&&u.status==='approved'?publicUser(u):null,mediaReady:!!lk});});
app.post('/api/register',limit,(req,res)=>{const{name,password}=req.body||{};if(!credentials(name,password))return fail(res,400,'Name 3–32 Zeichen, Passwort mindestens 12 Zeichen.');if(users.get(name))return fail(res,409,'Name bereits vergeben.');db.prepare('INSERT INTO users(id,name,password) VALUES(?,?,?)').run(randomUUID(),name,passwordHash(password));res.json({message:'Registriert. Bitte auf die Freigabe warten.'});});
app.post('/api/login',limit,(req,res)=>{const{name,password}=req.body||{};if(!credentials(name,password))return fail(res,400,'Ungültige Eingabe.');const u=users.get(name);if(!u||!verify(password,u.password))return fail(res,401,'Anmeldung fehlgeschlagen.');if(u.status!=='approved')return fail(res,403,'Konto noch nicht freigegeben oder gesperrt.');const t=randomBytes(32).toString('hex');db.prepare('DELETE FROM sessions WHERE expiry<?').run(Date.now());db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(hash(t),u.id,Date.now()+86400000);cookie(res,t,86400000);res.json({user:publicUser(u),mediaReady:!!lk});});
app.post('/api/logout',(req,res)=>{const u=session(req);const t=(req.headers.cookie||'').match(/(?:^|;\s*)sb_session=([a-f0-9]{64})(?:;|$)/)?.[1];if(t)db.prepare('DELETE FROM sessions WHERE token=?').run(hash(t));cookie(res,'',0);res.json({ok:true});});
app.post('/api/token',auth,media,async(req,res)=>{const token=await serialized(async()=>{const fresh=byId.get(req.user.id);if(!fresh||fresh.status!=='approved')throw Error('Konto nicht freigegeben');const rooms=await lk.listRooms([room]);if(!rooms.length)await lk.createRoom({name:room,maxParticipants,emptyTimeout:300});const at=new AccessToken(env.LIVEKIT_API_KEY,env.LIVEKIT_API_SECRET,{identity:req.user.id,name:req.user.name,ttl:'1m'});at.addGrant({room,roomJoin:true,canSubscribe:true,canPublish:!fresh.muted,canPublishData:false,canPublishSources:[TrackSource.MICROPHONE],canUpdateOwnMetadata:false});return at.toJwt();});res.json({token,url:env.LIVEKIT_WS_URL});});
app.post('/api/share/start',auth,media,async(req,res)=>{const result=await serialized(async()=>{const list=await lk.listParticipants(room);const own=list.find(p=>p.identity===req.user.id);const fresh=byId.get(req.user.id);if(!fresh||fresh.status!=='approved'||fresh.muted)return {error:'Freigabe nicht erlaubt.'};if(!own)return {error:'Bitte zuerst den Raum betreten.'};const active=list.find(p=>p.identity!==req.user.id&&(p.permission?.canPublishSources?.includes(TrackSource.SCREEN_SHARE)||p.tracks.some(t=>t.source===TrackSource.SCREEN_SHARE)));if(active)return {error:'Ein anderer Teilnehmer hat bereits die Bildschirmfreigabe.'};if(!own.permission?.canPublish)return {error:'Mikrofon und Freigabe wurden gesperrt.'};await lk.updateParticipant(room,req.user.id,{permission:permission(true)});return {ok:true};});if(result.error)return fail(res,409,result.error);res.json(result);});
app.post('/api/share/stop',auth,media,async(req,res)=>{await serialized(async()=>{const list=await lk.listParticipants(room);const own=list.find(p=>p.identity===req.user.id);if(own)await lk.updateParticipant(room,req.user.id,{permission:permission(false,!own.permission?.canPublish)});});res.json({ok:true});});
app.get('/api/admin/users',auth,admin,(req,res)=>res.json({users:db.prepare('SELECT id,name,role,status,muted,can_restart FROM users ORDER BY name').all().map(publicUser)}));
app.post('/api/admin/user',auth,admin,async(req,res)=>{const{id,status}=req.body||{};const u=typeof id==='string'?byId.get(id):null;if(!u||u.role==='owner'||(u.role==='admin'&&req.user.role!=='owner')||!['approved','blocked'].includes(status))return fail(res,400,'Ungültige Aktion.');db.prepare('UPDATE users SET status=? WHERE id=?').run(status,id);log(req.user.id,'account:'+status,id);if(status==='blocked'){db.prepare('DELETE FROM sessions WHERE user_id=?').run(id);if(lk){await serialized(async()=>{if((await lk.listRooms([room])).length){const list=await lk.listParticipants(room);if(list.some(p=>p.identity===id))await lk.removeParticipant(room,id);}});}}res.json({ok:true});});
app.post('/api/admin/mic',auth,admin,media,async(req,res)=>{const{id,muted}=req.body||{};const target=typeof id==='string'?byId.get(id):null;if(typeof muted!=='boolean'||!target||id===req.user.id||target.role==='owner'||(target.role==='admin'&&req.user.role!=='owner'))return fail(res,400,'Ungültige Aktion.');db.prepare('UPDATE users SET muted=? WHERE id=?').run(muted?1:0,id);log(req.user.id,muted?'mic:mute':'mic:allow',id);await serialized(async()=>{if((await lk.listRooms([room])).length&&(await lk.listParticipants(room)).some(p=>p.identity===id))await lk.updateParticipant(room,id,{permission:permission(false,muted)});});res.json({ok:true});});
app.post('/api/admin/role',auth,owner,(req,res)=>{
 const {id,role,canRestart}=req.body||{},u=typeof id==='string'?byId.get(id):null;
 if(!u||u.role==='owner'||u.status!=='approved'||!['admin','member'].includes(role)||typeof canRestart!=='boolean')return fail(res,400,'Ungültige Rollenänderung.');
 db.prepare('UPDATE users SET role=?,can_restart=? WHERE id=?').run(role,role==='admin'&&canRestart?1:0,id);log(req.user.id,'role:'+role+(canRestart?':restart':''),id);res.json({ok:true});
});
app.post('/api/admin/restart-room',auth,admin,media,async(req,res)=>{
 const u=byId.get(req.user.id);if(u.role!=='owner'&&!u.can_restart)return fail(res,403,'Keine Neustart-Berechtigung.');
 if(req.body?.confirm!=='NEUSTART')return fail(res,400,'Neustart muss bestätigt werden.');
 await serialized(async()=>{if((await lk.listRooms([room])).length)await lk.deleteRoom(room);log(u.id,'room:restart',room);});
 res.json({ok:true,message:'Sprachraum zurückgesetzt. Teilnehmer können erneut beitreten.'});
});
app.get('/api/admin/health',auth,admin,(req,res)=>{
 const network=(()=>{try{return readFileSync('/proc/net/dev','utf8').split('\n').slice(2).filter(l=>l.includes(':')).map(l=>{const [iface,stats]=l.split(':');const a=stats.trim().split(/\s+/);return {iface:iface.trim(),receivedBytes:Number(a[0]),sentBytes:Number(a[8])};}).filter(x=>x.iface!=='lo');}catch{return [];}})();
 res.json({cpuCores:cpus().length,load1m:loadavg()[0],ramTotal:totalmem(),ramUsed:totalmem()-freemem(),uptimeSeconds:uptime(),network,mediaReady:!!lk});
});
app.get('/api/admin/audit',auth,owner,(req,res)=>res.json({events:db.prepare('SELECT at, actor, action,target FROM audit ORDER BY id DESC LIMIT 100').all()}));
app.get('/healthz',(req,res)=>res.json({ok:true}));
app.use(express.static('dist'));
app.use((err,req,res,next)=>{console.error('Request failed:',err.name);if(!res.headersSent)fail(res,500,'Technischer Fehler. Bitte später erneut versuchen.');});
app.listen(Number(env.PORT||3000),'127.0.0.1',()=>console.log('Sonnenbume bereit (lokal).'));
