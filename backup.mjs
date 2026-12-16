import { DatabaseSync, backup } from 'node:sqlite';
import { mkdirSync, chmodSync, readdirSync, statSync, renameSync, unlinkSync } from 'node:fs';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
process.umask(0o077);
const dir=resolve('data/backups'), day=86400000;
mkdirSync(dir,{recursive:true,mode:0o700});
function files(){return readdirSync(dir).filter(n=>/^\d{4}-\d{2}-\d{2}T[\d-]+\.\d{3}Z(?:-[a-f0-9-]+)?\.sqlite$/.test(n)).map(n=>({path:resolve(dir,n),time:statSync(resolve(dir,n)).mtimeMs})).sort((a,b)=>b.time-a.time);}
async function save(){
 const target=resolve(dir,new Date().toISOString().replaceAll(':','-')+'-'+randomUUID()+'.sqlite'), temp=target+'.partial';
 const db=new DatabaseSync('data/sonnenbume.db',{readOnly:true});
 try {
  await backup(db,temp);
  const check=new DatabaseSync(temp,{readOnly:true});
  try {if(check.prepare('PRAGMA integrity_check').get().integrity_check!=='ok')throw Error('Sicherung beschädigt');} finally {check.close();}
  chmodSync(temp,0o600);renameSync(temp,target);console.log(target);
 } finally {db.close();try{unlinkSync(temp);}catch(e){if(e.code!=='ENOENT')throw e;}}
}
if(process.argv[2]==='--daily'){
 while(true){
  try{
   const latest=files()[0];if(!latest||Date.now()-latest.time>=day)await save();
   const snapshots=files();for(const f of snapshots.slice(1))if(Date.now()-f.time>14*day)unlinkSync(f.path);
  }catch(e){console.error('Automatische Sicherung fehlgeschlagen:',e.code||e.name);}
  await sleep(15*60*1000);
 }
}else if(process.argv.length===2){await save();}else{throw Error('Aufruf: node backup.mjs [--daily]');}
