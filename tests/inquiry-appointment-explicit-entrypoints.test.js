const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const token='a'.repeat(64),id='00000000-0000-4000-8000-000000000001',claimId='00000000-0000-4000-8000-000000000002';
const req=body=>new Request('https://example.invalid',{method:'POST',headers:{'x-relay-token':token},body:JSON.stringify(body)});
const job={inquiry_id:id,claim_id:claimId,phone:'01000000000',receipt_text:'다함 인테리어 문의',is_test:true,attach_card:true,link_issued:true};
test('explicit appointment-test broker rejects live claim before RPC; test uses staged finish',async()=>{
 const {handleAppointmentRelay}=await import('../supabase/functions/send-inquiry-sms/broker.mjs');
 const calls=[],rpc=async(name,args)=>{calls.push([name,args]);return name.includes('claim')?{data:[job]}:{data:true};};
 assert.equal((await handleAppointmentRelay(req({action:'claim',mode:'live'}),{enabled:true,rpc,mode:'test'})).status,403);
 assert.equal(calls.length,0);
 const res=await handleAppointmentRelay(req({action:'claim',mode:'test'}),{enabled:true,rpc,mode:'test'});
 assert.equal(res.status,200);assert.equal((await res.json()).job.is_test,true);
 assert.equal(calls[0][0],'claim_inquiry_sms_relay_v3');assert.equal(calls[0][1].p_mode,'test');
 await handleAppointmentRelay(req({action:'finish',inquiry_id:id,claim_id:claimId,status:'accepted',message_id:'MTEST'}),{enabled:true,rpc,mode:'test'});
 assert.equal(calls[1][0],'finish_inquiry_sms_relay_appointment_test');
});
test('explicit appointment-live broker rejects test and uses narrow live finish',async()=>{
 const {handleAppointmentRelay}=await import('../supabase/functions/send-inquiry-sms/broker.mjs');let calls=[];
 const rpc=async(name,args)=>{calls.push(name);return name.includes('claim')?{data:[{...job,is_test:false,link_issued:false}]}:{data:true};};
 assert.equal((await handleAppointmentRelay(req({action:'claim',mode:'test'}),{enabled:true,rpc,mode:'live'})).status,403);assert.equal(calls.length,0);
 assert.equal((await handleAppointmentRelay(req({action:'claim',mode:'live'}),{enabled:true,rpc,mode:'live'})).status,200);
 await handleAppointmentRelay(req({action:'finish',inquiry_id:id,claim_id:claimId,status:'accepted',message_id:'M1'}),{enabled:true,rpc,mode:'live'});
 assert.deepEqual(calls,['claim_inquiry_sms_relay_v3','finish_inquiry_sms_relay_appointment_live']);
});
test('explicit public stage adapter selects only stage SQL RPCs and retains rate limit',async()=>{
 const {handleStagedAppointmentLink}=await import('../supabase/functions/inquiry-appointment-link/handler.mjs');const calls=[];
 const r=new Request('https://example.invalid',{method:'POST',headers:{origin:'https://daham-interior.com','content-type':'application/json'},body:JSON.stringify({action:'inspect',token:'A'.repeat(43)})});
 const result=await handleStagedAppointmentLink(r,{enabled:true,rpc:async(name,args)=>{calls.push(name);return {data:name.includes('rate_limit')?true:{usable:true}};}});
 assert.deepEqual(await result.json(),{usable:true});assert.deepEqual(calls,['rate_limit_inquiry_appointment_link','rate_limit_inquiry_appointment_link','inspect_inquiry_appointment_link_stage']);
 for(const [file,match] of [['supabase/functions/send-inquiry-sms/index.appointment-test.ts',/mode:'test'/],['supabase/functions/send-inquiry-sms/index.appointment-live.ts',/mode:'live'/],['supabase/functions/inquiry-appointment-link/index.stage.ts',/handleStagedAppointmentLink/]]){
  const source=fs.readFileSync(file,'utf8');assert.match(source,match);assert.doesNotMatch(source,/console\.|INQUIRY_APPOINTMENT_LINK_ENABLED/);
 }
});
test('explicit public live adapter selects only live SQL RPCs and retains rate limit',async()=>{
 const {handleLiveAppointmentLink}=await import('../supabase/functions/inquiry-appointment-link/handler.mjs');const calls=[];
 const r=new Request('https://example.invalid',{method:'POST',headers:{origin:'https://daham-interior.com','content-type':'application/json'},body:JSON.stringify({action:'inspect',token:'A'.repeat(43)})});
 const result=await handleLiveAppointmentLink(r,{enabled:true,rpc:async(name,args)=>{calls.push(name);return {data:name.includes('rate_limit')?true:{usable:true}};}});
 assert.deepEqual(await result.json(),{usable:true});assert.deepEqual(calls,['rate_limit_inquiry_appointment_link','rate_limit_inquiry_appointment_link','inspect_inquiry_appointment_link_live']);
 const source=fs.readFileSync('supabase/functions/inquiry-appointment-link/index.live.ts','utf8');
 assert.match(source,/handleLiveAppointmentLink/);assert.doesNotMatch(source,/console\.|INQUIRY_APPOINTMENT_LINK_ENABLED/);
});
