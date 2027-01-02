const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const json=(body,status=200)=>new Response(JSON.stringify(body),{
  status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store'},
});
export async function handleRelay(request,{enabled,rpc}) {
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
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw));
  const hash=Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
  try{
    if(body.action==='claim'&&Object.keys(body).length===2&&['test','live'].includes(body.mode)){
      const {data,error}=await rpc('claim_inquiry_sms_relay_v2',{p_hash:hash,p_mode:body.mode});
      if(error)return json({error:error.code==='42501'?'unauthorized':'broker_failed'},error.code==='42501'?401:500);
      const job=data?.[0];
      if(job&&typeof job.attach_card!=='boolean')return json({error:'broker_failed'},500);
      return json({job:job?{inquiry_id:job.inquiry_id,phone:job.phone,receipt_text:job.receipt_text,is_test:job.is_test,claim_id:job.claim_id,attach_card:job.attach_card===true}:null});
    }
    if(body.action==='finish'&&Object.keys(body).length===5&&uuid.test(body.inquiry_id??'')&&uuid.test(body.claim_id??'')&&
      ['accepted','failed','uncertain'].includes(body.status)&&
      (body.status==='accepted'?typeof body.message_id==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(body.message_id):body.message_id===null)){
      const {data,error}=await rpc('finish_inquiry_sms_relay',{p_hash:hash,p_claim_id:body.claim_id,p_id:body.inquiry_id,p_status:body.status,p_message_id:body.message_id});
      if(error)return json({error:error.code==='42501'?'unauthorized':'broker_failed'},error.code==='42501'?401:500);
      return data===true?json({finished:true}):json({error:'claim_not_found'},409);
    }
    return json({error:'invalid_request'},400);
  }catch{return json({error:'broker_failed'},500);}
}
