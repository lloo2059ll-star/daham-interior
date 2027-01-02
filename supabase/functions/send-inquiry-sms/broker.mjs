const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const json=(body,status=200)=>new Response(JSON.stringify(body),{
  status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store'},
});
const schedulePrefix='https://daham-interior.com/appointment/#';
const encoder=new TextEncoder();
function makeScheduleToken(){
  const bytes=crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
}
async function sha256(value){
  const bytes=await crypto.subtle.digest('SHA-256',encoder.encode(value));
  return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
}
export async function handleRelay(request,{enabled,rpc,linkEnabled=false,linkTestEnabled=false,allowedClaimMode=null}) {
  if(request.method!=='POST')return json({error:'method_not_allowed'},405);
  const raw=request.headers.get('x-relay-token')??'';
  if(!/^[0-9a-f]{64}$/.test(raw))return json({error:'unauthorized'},401);
  if(!enabled)return json({error:'disabled'},503);
  const length=Number(request.headers.get('content-length')??0);
  if(length>1024)return json({error:'invalid_request'},400);
  let body;
  try{
    const payload=await request.text();
    if(payload.length>1024)return json({error:'invalid_request'},400);
    body=JSON.parse(payload);
  }catch{return json({error:'invalid_request'},400);}
  if(!body||typeof body!=='object'||Array.isArray(body))return json({error:'invalid_request'},400);
  const hash=await sha256(raw);
  try{
    if(body.action==='claim'&&Object.keys(body).length===2&&['test','live'].includes(body.mode)){
      if(allowedClaimMode&&body.mode!==allowedClaimMode)return json({error:'mode_not_allowed'},403);
      const withLink=linkEnabled===true&&(body.mode==='live'||(body.mode==='test'&&linkTestEnabled===true));
      const token=withLink?makeScheduleToken():null;
      const args={p_hash:hash,p_mode:body.mode};
      if(withLink)args.p_schedule_token_hash=await sha256(token);
      const {data,error}=await rpc(withLink?'claim_inquiry_sms_relay_v3':'claim_inquiry_sms_relay_v2',args);
      if(error)return json({error:error.code==='42501'?'unauthorized':'broker_failed'},error.code==='42501'?401:500);
      const job=data?.[0];
      if(job&&(typeof job.attach_card!=='boolean'||(withLink&&typeof job.link_issued!=='boolean')))return json({error:'broker_failed'},500);
      let receipt=job?.receipt_text;
      if(job&&withLink&&job.link_issued){
        if(job.is_test!==(body.mode==='test')||typeof receipt!=='string'||encoder.encode(receipt).length+84>2000)return json({error:'broker_failed'},500);
        receipt+='\n'+schedulePrefix+token;
      }
      return json({job:job?{inquiry_id:job.inquiry_id,phone:job.phone,receipt_text:receipt,is_test:job.is_test,claim_id:job.claim_id,attach_card:job.attach_card===true}:null});
    }
    if(body.action==='finish'&&Object.keys(body).length===5&&uuid.test(body.inquiry_id??'')&&uuid.test(body.claim_id??'')&&
      ['accepted','failed','uncertain'].includes(body.status)&&
      (body.status==='accepted'?typeof body.message_id==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(body.message_id):body.message_id===null)){
      const {data,error}=await rpc(linkEnabled?'finish_inquiry_sms_relay_v3':'finish_inquiry_sms_relay',{p_hash:hash,p_claim_id:body.claim_id,p_id:body.inquiry_id,p_status:body.status,p_message_id:body.message_id});
      if(error)return json({error:error.code==='42501'?'unauthorized':'broker_failed'},error.code==='42501'?401:500);
      return data===true?json({finished:true}):json({error:'claim_not_found'},409);
    }
    return json({error:'invalid_request'},400);
  }catch{return json({error:'broker_failed'},500);}
}


// Explicit operator-selected deployments. No broad mode switch, no v2 claim,
// and stage completion can only finish its exact test token.
export async function handleAppointmentRelay(request,{enabled,rpc,mode}){
  if(!['test','live'].includes(mode))return json({error:'disabled'},503);
  return handleRelay(request,{enabled,linkEnabled:true,linkTestEnabled:mode==='test',allowedClaimMode:mode,
    rpc:(name,args)=>{
      if(name==='claim_inquiry_sms_relay_v3'&&args.p_mode===mode)return rpc(name,args);
      if(name==='finish_inquiry_sms_relay_v3')return rpc(mode==='test'?'finish_inquiry_sms_relay_appointment_test':'finish_inquiry_sms_relay_appointment_live',args);
      throw Error('mode_not_allowed');
    }
  });
}
