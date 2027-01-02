import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const {PGlite}=await import(pathToFileURL(process.env.PGLITE_MODULE).href);
const parent=path.dirname(fileURLToPath(import.meta.url));
const db=new PGlite();
try {
 for(const file of ['inquiry_sms_fixture.sql','../migrations/20270102154000_website_inquiry_sms.sql','../migrations/20270102170000_inquiry_sms_explicit_test_repeat.sql','inquiry_sms_security.sql']) {
  await db.exec(fs.readFileSync(path.resolve(parent,file),'utf8'));
  console.log('PASS '+file);
 }
} finally {await db.close()}
