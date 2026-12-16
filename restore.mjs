// Erstellt eine geprüfte Wiederherstellungskopie, ersetzt niemals die laufende Datenbank.
import { DatabaseSync, backup } from 'node:sqlite';
import { openSync,closeSync,unlinkSync,chmodSync } from 'node:fs';
import { resolve } from 'node:path';
process.umask(0o077);
const [sourceArg,targetArg]=process.argv.slice(2);
if(!sourceArg||!targetArg||process.argv.length!==4)throw Error('Aufruf: node restore.mjs QUELLE.sqlite NEUE-DATEI.sqlite');
const source=resolve(sourceArg),target=resolve(targetArg);
if(!target.endsWith('.sqlite')||source===target)throw Error('Neuer, separater .sqlite-Dateiname nötig.');
const db=new DatabaseSync(source,{readOnly:true});
let created=false;
try{
 if(db.prepare('PRAGMA integrity_check').get().integrity_check!=='ok')throw Error('Sicherung defekt.');
 for(const table of ['users','sessions','audit'])if(!db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(table))throw Error('Keine vollständige Sonnenbume-Sicherung.');
 if(!db.prepare("SELECT id FROM users WHERE role='owner' AND status='approved'").get())throw Error('Kein freigegebener Hauptadministrator in Sicherung.');
 const fd=openSync(target,'wx',0o600);created=true;closeSync(fd);
 await backup(db,target);
 const copy=new DatabaseSync(target);
 try{
  copy.exec('PRAGMA journal_mode=DELETE; DELETE FROM sessions;');
  if(copy.prepare('PRAGMA integrity_check').get().integrity_check!=='ok')throw Error('Wiederherstellung defekt.');
 }finally{copy.close();}
 chmodSync(target,0o600);console.log('Geprüfte Kopie erstellt; alle alten Anmeldesitzungen gelöscht:',target);
}catch(e){if(created)unlinkSync(target);throw e;}finally{db.close();}
