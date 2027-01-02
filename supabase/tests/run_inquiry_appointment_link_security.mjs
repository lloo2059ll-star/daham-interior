import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
const modulePath=process.env.PGLITE_MODULE;
if(!modulePath||!path.isAbsolute(modulePath))throw Error('Set PGLITE_MODULE to absolute PGlite dist/index.js');
const {PGlite}=await import(pathToFileURL(modulePath).href);
const root=path.dirname(fileURLToPath(import.meta.url)),db=new PGlite();
try{
 await db.exec('create role service_role;');
 for(const file of ['inquiry_reader_security_fixture.sql','../migrations/20270102152141_inquiry_reader_isolated.sql','../migrations/20270102174000_inquiry_appointments_isolated.sql','inquiry_appointments_security.sql','../migrations/20270102174100_inquiry_address_presence.sql','inquiry_address_presence_security.sql','../migrations/20270102174200_inquiry_appointment_requests.sql','inquiry_appointment_requests_security.sql','../migrations/20270102175000_inquiry_appointment_link.sql','inquiry_appointment_link_security.sql']){
  await db.exec(fs.readFileSync(path.join(root,file),'utf8'));console.log('PASS '+file);
 }
}catch(e){console.error(e.message);process.exitCode=1;}finally{await db.close();}
