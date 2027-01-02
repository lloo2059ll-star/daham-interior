const test=require('node:test'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const base={inquiry_id:'12345678-1234-1234-1234-123456789abc',phone:'01000000000',receipt_text:'다함 인테리어 문의',is_test:false,claim_id:'12345678-1234-1234-1234-123456789abd',attach_card:true};
const secret='a'.repeat(64),make=(body)=>new Request('https://example.invalid',{method:'POST',headers:{'x-relay-token':secret},body:JSON.stringify(body)});
const claim=()=>make({action:'claim',mode:'live'});
test('opt-in live broker generates one 256-bit token in memory; DB receives only ASCII SHA256 digest',async()=>{
 const {handleRelay}=await import('../supabase/functions/send-inquiry-sms/broker.mjs');
 const calls=[];
 const res=await handleRelay(claim(),{enabled:true,linkEnabled:true,rpc:async(name,args)=>{calls.push([name,args]);return {data:[{...base,link_issued:true}]};}});
 assert.equal(res.status,200);
 const {job}=await res.json(),raw=job.receipt_text.split('#').at(-1);
 assert.match(raw,/^[\w-]{43}$/);assert.equal(Buffer.from(raw,'base64url').length,32);
 assert.deepEqual(calls,[['claim_inquiry_sms_relay_v3',{p_hash:createHash('sha256').update(secret).digest('hex'),p_mode:'live',p_schedule_token_hash:createHash('sha256').update(raw).digest('hex')}]]);
 assert.equal(job.receipt_text,base.receipt_text+'\nhttps://daham-interior.com/appointment/#'+raw);
 assert.equal(Buffer.byteLength(job.receipt_text)-Buffer.byteLength(base.receipt_text),84);assert.equal('link_issued' in job,false);
 assert.equal(JSON.stringify(calls).includes(raw),false);
});
test('enabled broker does not add URL when no link issued and default broker still uses v2',async()=>{
 const {handleRelay}=await import('../supabase/functions/send-inquiry-sms/broker.mjs');
 for(const linkEnabled of [false,true]){
  let name;const res=await handleRelay(claim(),{enabled:true,linkEnabled,rpc:async(n)=>{name=n;return {data:[linkEnabled?{...base,link_issued:false}:base]};}});
  assert.equal(name,linkEnabled?'claim_inquiry_sms_relay_v3':'claim_inquiry_sms_relay_v2');assert.deepEqual(await res.json(),{job:base});
 }
});
test('link-enabled claim rejects missing issuance decision or oversized assembled message',async()=>{
 const {handleRelay}=await import('../supabase/functions/send-inquiry-sms/broker.mjs');
 for(const job of [base,{...base,receipt_text:'a'.repeat(1917),link_issued:true}]){
  const res=await handleRelay(claim(),{enabled:true,linkEnabled:true,rpc:async()=>({data:[job]})});
  assert.equal(res.status,500);assert.deepEqual(await res.json(),{error:'broker_failed'});
 }
});
test('link-enabled broker never issues for test claim and definitive finish uses v3',async()=>{
 const {handleRelay}=await import('../supabase/functions/send-inquiry-sms/broker.mjs');let called;
 await handleRelay(make({action:'claim',mode:'test'}),{enabled:true,linkEnabled:true,rpc:async(n)=>{called=n;return {data:[]};}});
 assert.equal(called,'claim_inquiry_sms_relay_v2');
 await handleRelay(make({action:'finish',inquiry_id:base.inquiry_id,claim_id:base.claim_id,status:'failed',message_id:null}),{enabled:true,linkEnabled:true,rpc:async(n)=>{called=n;return {data:true};}});
 assert.equal(called,'finish_inquiry_sms_relay_v3');
});
test('reader keeps normal RPC default; explicitly opted-in request uses versioned RPC',async()=>{
 const fs=require('node:fs'),vm=require('node:vm'),calls=[];
 const context={window:{},fetch:async(url,opt)=>{calls.push({url,body:JSON.parse(opt.body)});return new Response(JSON.stringify(url.includes('/auth/')?{access_token:'synthetic'}:url.includes('read_website')?[]:url.includes('status_v3')?[{link_available:true}]:'pending'));}};
 vm.runInNewContext(fs.readFileSync('inquiry-reader/client.js','utf8'),context);
 const api=context.window.DAHAM_INQUIRY_READER;
 await api.login('x','y');
 await api.smsStatus([base.inquiry_id]);await api.requestSms(base.inquiry_id,'text',true);await api.requestSms(base.inquiry_id,'text',true,true);
 assert.match(calls[2].url,/status_v3$/);assert.match(calls[3].url,/request_website_inquiry_sms$/);
 assert.match(calls[4].url,/request_website_inquiry_sms_v3$/);assert.equal(calls[4].body.p_include_schedule_link,true);
 assert.equal('p_include_schedule_link' in calls[3].body,false);
});
test('explicit stage broker claims test link only with both flags and returns test-marked job',async()=>{
 const {handleRelay}=await import('../supabase/functions/send-inquiry-sms/broker.mjs');let calls=[];
 const req=()=>make({action:'claim',mode:'test'});
 let res=await handleRelay(req(),{enabled:true,linkEnabled:true,linkTestEnabled:true,rpc:async(name,args)=>{calls.push([name,args]);return {data:[{...base,is_test:true,link_issued:true}]};}});
 assert.equal(res.status,200);const {job}=await res.json();assert.equal(job.is_test,true);
 assert.match(job.receipt_text,/appointment\/#[-_A-Za-z0-9]{43}$/);
 assert.equal(calls[0][0],'claim_inquiry_sms_relay_v3');assert.equal(calls[0][1].p_mode,'test');
 res=await handleRelay(req(),{enabled:true,linkEnabled:true,linkTestEnabled:true,rpc:async()=>({data:[{...base,is_test:false,link_issued:true}]})});
 assert.equal(res.status,500);
 calls=[];await handleRelay(req(),{enabled:true,linkEnabled:false,linkTestEnabled:true,rpc:async(name)=>{calls.push(name);return {data:[]};}});
 assert.deepEqual(calls,['claim_inquiry_sms_relay_v2']);
});
