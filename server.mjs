import express from 'express';
import { DatabaseSync } from 'node:sqlite';
import { randomBytes, randomUUID, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { AccessToken, RoomServiceClient, TrackSource } from 'livekit-server-sdk';
const app=express(), room='sonnenbume', maxParticipants=200;
const env=process.env, origin=env.APP_ORIGIN||'http://localhost:3000', secure=env.COOKIE_SECURE!=='false';
if (!secure && !/^http:\/\/localhost(?::\d+)?$/.test(origin)) throw Error('Unsichere Cookies nur für localhost.');
mkdirSync('data',{recursive:true,mode:0o700});
const db=new DatabaseSync('data/sonnenbume.db');
db.exec(`PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, name TEXT UNIQUE COLLATE NOCASE, password TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'member', status TEXT NOT NULL DEFAULT 'pending'); CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user_id TEXT NOT NULL, expiry INTEGER NOT NULL);`);
const hash=x=>createHash('sha256').update(x).digest('hex');
function passwordHash(p){const salt=randomBytes(16).toString('hex');return salt+':'+scryptSync(p,salt,64).toString('hex');}
function verify(p,h){const [s,d]=h.split(':');return timingSafeEqual(scryptSync(p,s,64),Buffer.from(d,'hex'));}
const users=db.prepare('SELECT * FROM users WHERE name=?'), byId=db.prepare('SELECT * FROM users WHERE id=?');
const credentials=(name,p)=>typeof name==='string'&&/^[\p{L}\p{N}_. -]{3,32}$/u.test(name)&&typeof p==='string'&&p.length>=12&&p.length<=128;
if(!db.prepare("SELECT id FROM users WHERE role='admin'").get()){
 if(!credentials(env.ADMIN_NAME,env.ADMIN_PASSWORD))throw Error('Beim ersten Start ADMIN_NAME und ADMIN_PASSWORD (mindestens 12 Zeichen) setzen.');
 db.prepare("INSERT INTO users VALUES (?,?,?,'admin','approved')").run(randomUUID(),env.ADMIN_NAME,passwordHash(env.ADMIN_PASSWORD));
}
const lk=env.LIVEKIT_HTTP_URL&&env.LIVEKIT_WS_URL&&env.LIVEKIT_API_KEY&&env.LIVEKIT_API_SECRET?new RoomServiceClient(env.LIVEKIT_HTTP_URL,env.LIVEKIT_API_KEY,env.LIVEKIT_API_SECRET):null;
const permission=(screen=false,muted=false)=>({canPublish:!muted,canPublishData:false,canSubscribe:true,canUpdateMetadata:false,canPublishSources:screen?[TrackSource.MICROPHONE,TrackSource.SCREEN_SHARE,TrackSource.SCREEN_SHARE_AUDIO]:[TrackSource.MICROPHONE]});
let queue=Promise.resolve();
function serialized(f){const next=queue.then(f);queue=next.catch(()=>{});return next;}
const publicUser=u=>({id:u.id,name:u.name,role:u.role,status:u.status});
const fail=(res,status,message)=>res.status(status).json({error:message});
app.disable('x-powered-by');
app.use((req,res,next)=>{res.set({'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY','Permissions-Policy':'camera=(), microphone=(self), display-capture=(self)'});if(secure)res.set('Strict-Transport-Security','max-age=31536000');next();});
app.use(express.json({limit:'8kb'}));
app.use('/api',(req,res,next)=>{res.set('Cache-Control','no-store');if(!['GET','HEAD'].includes(req.method)&&req.headers.origin!==origin)return fail(res,403,'Ungültiger Ursprung.');next();});
const limits=new Map();
function limit(req,res,next){const key=req.ip;const now=Date.now();if(limits.size>10000)for(const[k,v]of limits)if(v.until<now)limits.delete(k);let row=limits.get(key);if(!row||row.until<now)row={until:now+60000,count:0};limits.set(key,row);if(++row.count>8)return fail(res,429,'Bitte eine Minute warten.');next();}
function session(req){let t=(req.headers.cookie||'').match(/(?:^|;\s*)sb_session=([a-f0-9]{64})(?:;|$)/)?.[1];return t?db.prepare('SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=? AND s.expiry>?').get(hash(t),Date.now()):null;}
function auth(req,res,next){req.user=session(req);if(!req.user||req.user.status!=='approved')return fail(res,401,'Bitte anmelden.');next();}
function admin(req,res,next){if(req.user.role!=='admin')return fail(res,403,'Keine Berechtigung.');next();}
function media(req,res,next){if(!lk)return fail(res,503,'Sprachserver ist noch nicht eingerichtet.');next();}
function cookie(res,t,maxAge){res.cookie('sb_session',t,{httpOnly:true,secure,sameSite:'strict',maxAge,path:'/'});}
app.get('/api/me',(req,res)=>{const u=session(req);res.json({user:u&&u.status==='approved'?publicUser(u):null,mediaReady:!!lk});});
app.post('/api/register',limit,(req,res)=>{const{name,password}=req.body||{};if(!credentials(name,password))return fail(res,400,'Name 3–32 Zeichen, Passwort mindestens 12 Zeichen.');if(users.get(name))return fail(res,409,'Name bereits vergeben.');db.prepare('INSERT INTO users(id,name,password) VALUES(?,?,?)').run(randomUUID(),name,passwordHash(password));res.json({message:'Registriert. Bitte auf die Freigabe warten.'});});
app.post('/api/login',limit,(req,res)=>{const{name,password}=req.body||{};if(!credentials(name,password))return fail(res,400,'Ungültige Eingabe.');const u=users.get(name);if(!u||!verify(password,u.password))return fail(res,401,'Anmeldung fehlgeschlagen.');if(u.status!=='approved')return fail(res,403,'Konto noch nicht freigegeben oder gesperrt.');const t=randomBytes(32).toString('hex');db.prepare('DELETE FROM sessions WHERE expiry<?').run(Date.now());db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(hash(t),u.id,Date.now()+86400000);cookie(res,t,86400000);res.json({user:publicUser(u),mediaReady:!!lk});});
app.post('/api/logout',(req,res)=>{const u=session(req);const t=(req.headers.cookie||'').match(/(?:^|;\s*)sb_session=([a-f0-9]{64})(?:;|$)/)?.[1];if(t)db.prepare('DELETE FROM sessions WHERE token=?').run(hash(t));cookie(res,'',0);res.json({ok:true});});
app.post('/api/token',auth,media,async(req,res)=>{const token=await serialized(async()=>{const rooms=await lk.listRooms([room]);if(!rooms.length)await lk.createRoom({name:room,maxParticipants,emptyTimeout:300});const at=new AccessToken(env.LIVEKIT_API_KEY,env.LIVEKIT_API_SECRET,{identity:req.user.id,name:req.user.name,ttl:'1m'});at.addGrant({room,roomJoin:true,canSubscribe:true,canPublish:true,canPublishData:false,canPublishSources:[TrackSource.MICROPHONE],canUpdateOwnMetadata:false});return at.toJwt();});res.json({token,url:env.LIVEKIT_WS_URL});});
app.post('/api/share/start',auth,media,async(req,res)=>{const result=await serialized(async()=>{const list=await lk.listParticipants(room);const own=list.find(p=>p.identity===req.user.id);if(!own)return {error:'Bitte zuerst den Raum betreten.'};const active=list.find(p=>p.identity!==req.user.id&&(p.permission?.canPublishSources?.includes(TrackSource.SCREEN_SHARE)||p.tracks.some(t=>t.source===TrackSource.SCREEN_SHARE)));if(active)return {error:'Ein anderer Teilnehmer hat bereits die Bildschirmfreigabe.'};if(!own.permission?.canPublish)return {error:'Mikrofon und Freigabe wurden gesperrt.'};await lk.updateParticipant(room,req.user.id,{permission:permission(true)});return {ok:true};});if(result.error)return fail(res,409,result.error);res.json(result);});
app.post('/api/share/stop',auth,media,async(req,res)=>{await serialized(async()=>{const list=await lk.listParticipants(room);const own=list.find(p=>p.identity===req.user.id);if(own)await lk.updateParticipant(room,req.user.id,{permission:permission(false,!own.permission?.canPublish)});});res.json({ok:true});});
app.get('/api/admin/users',auth,admin,(req,res)=>res.json({users:db.prepare('SELECT id,name,role,status FROM users ORDER BY name').all()}));
app.post('/api/admin/user',auth,admin,async(req,res)=>{const{id,status}=req.body||{};const u=typeof id==='string'?byId.get(id):null;if(!u||u.role==='admin'||!['approved','blocked'].includes(status))return fail(res,400,'Ungültige Aktion.');db.prepare('UPDATE users SET status=? WHERE id=?').run(status,id);if(status==='blocked'){db.prepare('DELETE FROM sessions WHERE user_id=?').run(id);if(lk){await serialized(async()=>{if((await lk.listRooms([room])).length){const list=await lk.listParticipants(room);if(list.some(p=>p.identity===id))await lk.removeParticipant(room,id);}});}}res.json({ok:true});});
app.post('/api/admin/mic',auth,admin,media,async(req,res)=>{const{id,muted}=req.body||{};if(typeof muted!=='boolean'||typeof id!=='string'||id===req.user.id||!byId.get(id))return fail(res,400,'Ungültige Aktion.');await serialized(async()=>{await lk.updateParticipant(room,id,{permission:permission(false,muted)});});res.json({ok:true});});
app.use(express.static('dist'));
app.use((err,req,res,next)=>{console.error('Request failed:',err.name);if(!res.headersSent)fail(res,500,'Technischer Fehler. Bitte später erneut versuchen.');});
app.listen(Number(env.PORT||3000),'127.0.0.1',()=>console.log('Sonnenbume bereit (lokal).'));
