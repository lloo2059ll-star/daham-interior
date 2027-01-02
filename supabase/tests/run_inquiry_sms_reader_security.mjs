import fs from 'node:fs'; import path from 'node:path'; import {fileURLToPath,pathToFileURL} from 'node:url';
const {PGlite}=await import(pathToFileURL(process.env.PGLITE_MODULE).href);
const p=path.dirname(fileURLToPath(import.meta.url));const db=new PGlite();
try { for(const n of ['inquiry_sms_fixture.sql','inquiry_sms_reader_fixture.sql','../migrations/20270102154000_website_inquiry_sms.sql','../migrations/20270102170000_inquiry_sms_explicit_test_repeat.sql','../migrations/20270102171000_inquiry_sms_reader_lms.sql','inquiry_sms_reader_security.sql']) {if(!fs.existsSync(path.resolve(p,n)) && n.includes('reader_lms'))continue; await db.exec(fs.readFileSync(path.resolve(p,n),'utf8')); console.log('PASS '+n);} } finally {await db.close();}
