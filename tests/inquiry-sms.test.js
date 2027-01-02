const test = require('node:test');
const assert = require('node:assert/strict');
const { createHmac } = require('node:crypto');
const load = () => import('../scripts/inquiry-sms-relay/provider.mjs');
const base={apiKey:'FAKEKEY',apiSecret:'FAKESECRET',sender:'01000000000',phone:'01011112222',text:'다함 인테리어 견적문의가 접수됐습니다. 감사합니다.',inquiryId:'00000000-0000-4000-8000-000000000001'};
test('HMAC signature uses exact datetime plus salt', async()=>{
 const {authorization}=await load();
 const date='2027-01-03T00:00:00.000Z',salt='fixedsalt';
 const expected=createHmac('sha256',base.apiSecret).update(date+salt).digest('hex');
 assert.equal(await authorization(base.apiKey,base.apiSecret,date,salt),`HMAC-SHA256 apiKey=FAKEKEY, date=${date}, salt=${salt}, signature=${expected}`);
});
test('one fixed SMS with no arbitrary personalization, and accepted is not delivered',async()=>{
 const {sendReceipt}=await load();
 let request;
 const result=await sendReceipt(base,async(url,init)=>{
  request={url,init};
  return new Response(JSON.stringify({groupInfo:{count:{registeredSuccess:1,registeredFailed:0}},failedMessageList:[],messageList:[{messageId:'MTEST1',statusCode:'2000'}]}),{status:200});
 });
 assert.equal(request.url,'https://api.solapi.com/messages/v4/send-many/detail');
 assert.deepEqual(JSON.parse(request.init.body),{messages:[{to:base.phone,from:base.sender,text:base.text,type:'SMS',country:'82',autoTypeDetect:false,customFields:{inquiryId:base.inquiryId}}],strict:true,allowDuplicates:false,showMessageList:true});
 assert.deepEqual(result,{status:'accepted',messageId:'MTEST1'});
});
test('invalid recipient and oversize text never contact provider',async()=>{
 const {sendReceipt}=await load();
 let called=0;
 for(const patch of [{phone:'010xxx'},{phone:'01011112222,01011112223'},{text:'가'.repeat(667)}]){
  assert.deepEqual(await sendReceipt({...base,...patch},async()=>{called++;}),{status:'failed',messageId:null});
 }
 assert.equal(called,0);
});
test('definitive registration failure records failed without raw provider data',async()=>{
 const {sendReceipt}=await load();
 const r=await sendReceipt(base,async()=>new Response(JSON.stringify({groupInfo:{count:{registeredSuccess:0,registeredFailed:1}},failedMessageList:[{to:base.phone,statusCode:'3040'}]}),{status:200}));
 assert.deepEqual(r,{status:'failed',messageId:null});
});
test('network timeout or ambiguous response is uncertain and never retried',async()=>{
 const {sendReceipt}=await load();
 let calls=0;
 assert.deepEqual(await sendReceipt(base,async()=>{calls++;throw new Error('timeout');}),{status:'uncertain',messageId:null});
 assert.equal(calls,1);
 assert.deepEqual(await sendReceipt(base,async()=>new Response('{}',{status:200})),{status:'uncertain',messageId:null});
 assert.deepEqual(await sendReceipt(base,async()=>new Response('{}',{status:503})),{status:'uncertain',messageId:null});
});
test('disabled worker never claims or sends, returns counts only',async()=>{
 const {processReceipts}=await load();
 const fail=async()=>{throw new Error('should not be called');};
 assert.deepEqual(await processReceipts({enabled:false,claim:fail,finish:fail,send:fail}),{accepted:0,failed:0,uncertain:0});
});
test('worker uses claimed recipient, finalizes state and stops on persistence failure',async()=>{
 const {processReceipts}=await load();
 let jobs=[{inquiry_id:'one',phone:'01011112222',receipt_text:'안내'}];
 let finished=[];
 const result=await processReceipts({enabled:true,claim:async()=>jobs.shift(),send:async job=>{assert.equal(job.phone,'01011112222');return {status:'accepted',messageId:'M1'};},finish:async(...args)=>{finished.push(args);}});
 assert.deepEqual(finished,[['one','accepted','M1']]);
 assert.deepEqual(result,{accepted:1,failed:0,uncertain:0});
 let claimed=0;
 await assert.rejects(processReceipts({enabled:true,claim:async()=>{claimed++;return {inquiry_id:'two'};},send:async()=>({status:'uncertain',messageId:null}),finish:async()=>{throw Error('db');}}));
 assert.equal(claimed,1);
});
const relay=()=>import('../scripts/inquiry-sms-relay/worker.mjs');
const broker=()=>import('../supabase/functions/send-inquiry-sms/broker.mjs');
const token='a'.repeat(64),claimId='00000000-0000-4000-8000-000000000002';
const env={INQUIRY_SMS_ENABLED:'true',RELAY_URL:'https://example.supabase.co/functions/v1/send-inquiry-sms',RELAY_TOKEN:token,RELAY_MODE:'test',SOLAPI_API_KEY:base.apiKey,SOLAPI_API_SECRET:base.apiSecret,SOLAPI_SENDER_NUMBER:base.sender};
const job={inquiry_id:base.inquiryId,phone:base.sender,receipt_text:base.text,is_test:true,claim_id:claimId,attach_card:false};
const resp=(body,status=200)=>new Response(JSON.stringify(body),{status});
test('broker hashes token, exposes only job projection and accepts no arbitrary query or recipient',async()=>{
 const {handleRelay}=await broker();
 const req=(body,secret=token)=>new Request(env.RELAY_URL,{method:'POST',headers:{'x-relay-token':secret},body:JSON.stringify(body)});
 const calls=[];
 const rpc=async(name,args)=>{calls.push([name,args]);return {data:[{...job,customer_name:'hidden'}]};};
 assert.equal((await handleRelay(req({action:'claim',mode:'test'},'bad'),{enabled:true,rpc})).status,401);
 assert.equal((await handleRelay(req({action:'claim',mode:'test',phone:base.phone}),{enabled:true,rpc})).status,400);
 assert.equal((await handleRelay(req({action:'claim',mode:'test'}),{enabled:false,rpc})).status,503);
 assert.equal(calls.length,0);
 const reply=await handleRelay(req({action:'claim',mode:'test'}),{enabled:true,rpc});
 assert.deepEqual(await reply.json(),{job});
 assert.equal(calls[0][0],'claim_inquiry_sms_relay_v2');
 assert.equal(calls[0][1].p_hash,require('node:crypto').createHash('sha256').update(token).digest('hex'));
 assert.equal((await handleRelay(req({action:'claim',mode:'test'}),{enabled:true,rpc:async()=>({error:{code:'42501'}})})).status,401);
 const finish=await handleRelay(req({action:'finish',inquiry_id:base.inquiryId,claim_id:claimId,status:'accepted',message_id:'M1'}),{enabled:true,rpc:async(name,args)=>{assert.equal(name,'finish_inquiry_sms_relay');assert.equal(args.p_claim_id,claimId);return {data:true};}});
 assert.deepEqual(await finish.json(),{finished:true});
});
test('VPS relay test mode sends single sender-only SMS and never forwards relay token to provider',async()=>{
 const {runRelay}=await relay();
 let sends=0,claims=0,finishes=0;
 const summary=await runRelay(env,async(url,init)=>{
  const body=JSON.parse(init.body);
  if(url===env.RELAY_URL){
   assert.equal(init.headers['x-relay-token'],token);
   if(body.action==='claim'){claims++;assert.equal(body.mode,'test');return resp({job});}
   finishes++;assert.equal(body.claim_id,claimId);return resp({finished:true});
  }
  sends++;assert.equal(init.headers['x-relay-token'],undefined);assert.equal(body.messages[0].to,base.sender);
  return resp({groupInfo:{count:{registeredSuccess:1,registeredFailed:0}},failedMessageList:[],messageList:[{messageId:'M1',statusCode:'2000'}]});
 });
 assert.deepEqual(summary,{accepted:1,failed:0,uncertain:0});assert.deepEqual([claims,sends,finishes],[1,1,1]);
});
test('test recipient or mode mismatch stops without provider or finish; disabled does no I/O',async()=>{
 const {runRelay}=await relay();
 let calls=0;
 for(const bad of [{...job,phone:base.phone},{...job,is_test:false}]){
  await assert.rejects(runRelay(env,async(url)=>{calls++;assert.equal(url,env.RELAY_URL);return resp({job:bad});}),/mismatch/);
 }
 assert.equal(calls,2);
 assert.deepEqual(await runRelay({...env,INQUIRY_SMS_ENABLED:'false'},async()=>{throw Error('no calls');}),{disabled:true});
});
test('uncertain provider result finalized once, no repeat; failed finish stops',async()=>{
 const {runRelay}=await relay();
 let sends=0,finishes=0;
 await assert.rejects(runRelay(env,async(url,init)=>{
  if(url===env.RELAY_URL){
   if(JSON.parse(init.body).action==='claim')return resp({job});
   finishes++;assert.equal(JSON.parse(init.body).status,'uncertain');return resp({},500);
  }
  sends++;throw Error('network');
 }),/broker_failed/);
 assert.deepEqual([sends,finishes],[1,1]);
});
test('authorized text can use LMS and rejects >2000 UTF-8 bytes',async()=>{
 const {sendReceipt}=await load();
 const text='안녕하세요 다함 인테리어입니다. 견적문의 감사합니다. '.repeat(5);
 let used=0;
 const result=await sendReceipt({...base,text},async(url,init)=>{
  used++;
  const m=JSON.parse(init.body).messages[0];
  assert.equal(m.type,'LMS'); assert.equal(m.text,text);
  assert.equal(m.to,base.phone); assert.equal(m.from,base.sender);
  return resp({groupInfo:{count:{registeredSuccess:1,registeredFailed:0}},failedMessageList:[],messageList:[{messageId:'MLMS1',statusCode:'2000'}]});
 });
 assert.equal(used,1); assert.deepEqual(result,{status:'accepted',messageId:'MLMS1'});
 assert.deepEqual(await sendReceipt({...base,text:'가'.repeat(667)},async()=>{throw Error('must not send');}),{status:'failed',messageId:null});
});
test('approved card uses MMS with the server-configured image ID only',async()=>{
 const {sendReceipt}=await load();
 const {runRelay}=await relay();
 const card='ST01FZ_SYNTHETIC_CARD_IMAGE_1234';let calls=0;
 const reply={groupInfo:{count:{registeredSuccess:1,registeredFailed:0}},failedMessageList:[],messageList:[{messageId:'MMMS1',statusCode:'2000'}]};
 assert.deepEqual(await sendReceipt({...base,imageId:card},async(url,init)=>{
  calls++;const m=JSON.parse(init.body).messages[0];assert.equal(m.type,'MMS');assert.equal(m.imageId,card);assert.equal(m.subject,'다함 인테리어 견적문의');return resp(reply);
 }),{status:'accepted',messageId:'MMMS1'});
 assert.equal(calls,1);
 await assert.rejects(runRelay(env,async(url,init)=>{if(url===env.RELAY_URL)return resp({job:{...job,attach_card:true}});throw Error('must not send');}),/card/);
 const summary=await runRelay({...env,SOLAPI_BUSINESS_CARD_IMAGE_ID:card},async(url,init)=>{
  if(url===env.RELAY_URL){return JSON.parse(init.body).action==='claim'?resp({job:{...job,attach_card:true,imageId:'ATTACKER'}}):resp({finished:true});}
  const m=JSON.parse(init.body).messages[0];assert.equal(m.type,'MMS');assert.equal(m.imageId,card);assert.equal(m.subject,'다함 인테리어 견적문의');return resp(reply);
 });
 assert.deepEqual(summary,{accepted:1,failed:0,uncertain:0});
});
