const test = require('node:test');
const assert = require('node:assert/strict');
const { createHmac } = require('node:crypto');
const load = () => import('../supabase/functions/send-inquiry-sms/provider.mjs');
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
 for(const patch of [{phone:'010xxx'},{phone:'01011112222,01011112223'},{text:'가'.repeat(90)}]){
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
