// Run against a freshly created in-memory database only; no network or DB URL.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const modulePath=process.env.PGLITE_MODULE;
if(!modulePath||!path.isAbsolute(modulePath)){
  throw new Error('Set PGLITE_MODULE to the absolute path of pinned PGlite dist/index.js');
}
const {PGlite}=await import(pathToFileURL(modulePath).href);
const parent=path.dirname(fileURLToPath(import.meta.url));
const migration=path.resolve(parent,'../migrations/20270102152141_inquiry_reader_isolated.sql');
const db=new PGlite();
try{
  for(const file of [
    path.join(parent,'inquiry_reader_security_fixture.sql'),
    migration,
    path.join(parent,'inquiry_reader_security.sql')
  ]){
    await db.exec(fs.readFileSync(file,'utf8'));
    console.log('PASS '+path.basename(file));
  }
}catch(error){
  console.error(error.message);
  process.exitCode=1;
}finally{
  await db.close();
}
