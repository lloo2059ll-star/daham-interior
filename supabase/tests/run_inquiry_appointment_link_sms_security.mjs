import fs from 'node:fs';import path from 'node:path';import {fileURLToPath,pathToFileURL} from 'node:url';
const {PGlite}=await import(pathToFileURL(process.env.PGLITE_MODULE).href);
const p=path.dirname(fileURLToPath(import.meta.url));const db=new PGlite();
try{
 await db.exec('create role service_role;');
 for(const n of ['inquiry_reader_security_fixture.sql','../migrations/20270102152141_inquiry_reader_isolated.sql','../migrations/20270102154000_website_inquiry_sms.sql','../migrations/20270102170000_inquiry_sms_explicit_test_repeat.sql','../migrations/20270102171000_inquiry_sms_reader_lms.sql','../migrations/20270102172000_inquiry_sms_fixed_card_mms.sql','../migrations/20270102174000_inquiry_appointments_isolated.sql','../migrations/20270102174100_inquiry_address_presence.sql','../migrations/20270102174200_inquiry_appointment_requests.sql','../migrations/20270102175000_inquiry_appointment_link.sql','../migrations/20270102175100_inquiry_appointment_link_sms.sql','inquiry_appointment_link_sms_security.sql','../migrations/20270102175200_inquiry_appointment_link_stage.sql','inquiry_appointment_link_stage_security.sql','../migrations/20270102175300_inquiry_appointment_explicit_stage_entrypoints.sql','inquiry_appointment_explicit_stage_security.sql','../migrations/20270102175400_inquiry_appointment_explicit_live_entrypoint.sql','inquiry_appointment_explicit_live_security.sql']){
  await db.exec(fs.readFileSync(path.resolve(p,n),'utf8'));console.log('PASS '+n);
 }
} finally{await db.close();}
