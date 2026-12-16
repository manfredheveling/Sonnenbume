import { DatabaseSync, backup } from 'node:sqlite';
import { mkdirSync, chmodSync } from 'node:fs';
import { resolve,dirname } from 'node:path';
const path=resolve('data/backups',new Date().toISOString().replaceAll(':','-')+'.sqlite');
mkdirSync(dirname(path),{recursive:true,mode:0o700});
const db=new DatabaseSync('data/sonnenbume.db',{readOnly:true});
await backup(db,path);
chmodSync(path,0o600);db.close();console.log(path);
