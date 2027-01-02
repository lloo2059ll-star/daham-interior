// Public capability endpoint: the token is never passed to SQL or logged.
const ORIGIN='https://daham-interior.com';
const TOKEN=/^[A-Za-z0-9_-]{43}$/;
const SLOTS=['14:00','15:00','16:00','17:00','18:00','19:00'];
const MAX_BODY=2048;
const te=new TextEncoder();
const generic=action=>action==='submit'?{accepted:false}:{usable:false};
const cors={'Access-Control-Allow-Origin':ORIGIN,'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'Content-Type','Access-Control-Max-Age':'600','Vary':'Origin'};
function json(body,allow,status=200){
  return new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff',...(allow?cors:{'Vary':'Origin'})}});
}
function validDate(value,now){
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||value.startsWith('0000'))return false;
  const millis=Date.parse(value+'T00:00:00Z');
  return Number.isFinite(millis)&&new Date(millis).toISOString().slice(0,10)===value&&value>=new Date(now.getTime()+9*3600000).toISOString().slice(0,10)&&value<=new Date(now.getTime()+9*3600000+90*86400000).toISOString().slice(0,10);
}
function exact(body,keys){return Object.keys(body).length===keys.length&&keys.every(key=>Object.hasOwn(body,key));}
function addressValue(value,max){return value===null||(typeof value==='string'&&value===value.trim()&&value.length>0&&value.length<=max&&!/[\x00-\x1f\x7f]/.test(value));}
async function readBody(request){
  const declared=request.headers.get('content-length');
  if(declared!==null&&(!/^\d+$/.test(declared)||Number(declared)>MAX_BODY))throw Error('size');
  if(!request.body)throw Error('body');
  const reader=request.body.getReader(),chunks=[];let total=0;
  try{
    while(true){
      const {done,value}=await reader.read();if(done)break;
      total+=value.byteLength;if(total>MAX_BODY){await reader.cancel();throw Error('size');}
      chunks.push(value);
    }
  }finally{reader.releaseLock();}
  const bytes=new Uint8Array(total);let offset=0;
  for(const part of chunks){bytes.set(part,offset);offset+=part.length;}
  return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
}
async function sha256(raw){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',te.encode(raw))),b=>b.toString(16).padStart(2,'0')).join('');}
export async function handleAppointmentLink(request,{enabled=false,rpc,now=new Date()}={}){
  const allowed=request.headers.get('origin')===ORIGIN;
  if(!allowed)return json(generic(),false,403);
  if(request.method==='OPTIONS'){
    if(request.headers.get('access-control-request-method')!=='POST')return json(generic(),true,405);
    const headers=request.headers.get('access-control-request-headers')||'';
    if(headers.split(',').some(x=>x.trim()&&x.trim().toLowerCase()!=='content-type'))return json(generic(),true,403);
    return new Response(null,{status:204,headers:{...cors,'Cache-Control':'no-store'}});
  }
  if(request.method!=='POST'||!enabled||typeof rpc!=='function')return json(generic(),true);
  let action='';
  try{
    const limit=async(bucket,max,seconds)=>{
      const {data,error}=await rpc('rate_limit_inquiry_appointment_link',{p_bucket:await sha256(bucket),p_limit:max,p_window_seconds:seconds});
      return !error&&data===true;
    };
    // Bound malformed traffic too; per-token limit uses only its digest.
    if(!await limit('global',240,60))return json(generic(),true);
    if(!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers.get('content-type')||''))return json(generic(),true);
    const body=await readBody(request);
    if(!body||typeof body!=='object'||Array.isArray(body))return json(generic(),true);
    action=body.action;
    if(!['inspect','availability','submit'].includes(action)||typeof body.token!=='string'||!TOKEN.test(body.token))return json(generic(action),true);
    const hash=await sha256(body.token);
    if(!await limit('token:'+hash,30,60))return json(generic(action),true);
    if(action==='inspect'){
      if(!exact(body,['action','token']))return json(generic(action),true);
      const {data,error}=await rpc('inspect_inquiry_appointment_link',{p_hash:hash});
      return json({usable:!error&&data?.usable===true},true);
    }
    const commonValid=validDate(body.date,now)&&['site','office'].includes(body.method);
    if(action==='availability'){
      if(!commonValid||!exact(body,['action','token','date','method']))return json(generic(action),true);
      const {data,error}=await rpc('available_inquiry_appointment_link',{p_hash:hash,p_date:body.date,p_method:body.method});
      if(error||data?.usable!==true||!Array.isArray(data.slots)||typeof data.onsite_address_needed!=='boolean')return json(generic(action),true);
      return json({usable:true,slots:SLOTS.filter(s=>data.slots.includes(s)),onsite_address_needed:body.method==='site'&&data.onsite_address_needed===true},true);
    }
    if(!commonValid||!exact(body,['action','token','date','time','method','address','detail','attested'])||
       !SLOTS.includes(body.time)||body.attested!==true||
       !addressValue(body.address,300)||!addressValue(body.detail,200)||
       ((body.address===null)!==(body.detail===null))||
       (body.method==='office'&&(body.address!==null||body.detail!==null)))return json(generic(action),true);
    if(!await limit('submit:'+hash,5,60))return json(generic(action),true);
    const {data,error}=await rpc('submit_inquiry_appointment_link',{p_hash:hash,p_date:body.date,p_time:body.time,p_method:body.method,p_address:body.address,p_detail:body.detail,p_attested:true});
    return json({accepted:!error&&data?.accepted===true},true);
  }catch{return json(generic(action),true);}
}


// Explicit stage deployment never calls a live-capable public RPC.
export async function handleStagedAppointmentLink(request,{enabled=false,rpc,now=new Date()}={}){
  const stageNames={
    inspect_inquiry_appointment_link:'inspect_inquiry_appointment_link_stage',
    available_inquiry_appointment_link:'available_inquiry_appointment_link_stage',
    submit_inquiry_appointment_link:'submit_inquiry_appointment_link_stage',
    rate_limit_inquiry_appointment_link:'rate_limit_inquiry_appointment_link'
  };
  return handleAppointmentLink(request,{enabled,now,rpc:(name,args)=>{
    if(!Object.hasOwn(stageNames,name)||typeof rpc!=='function')throw Error('unavailable');
    return rpc(stageNames[name],args);
  }});
}

// Explicit live deployment never calls a stage-capable public RPC.
export async function handleLiveAppointmentLink(request,{enabled=false,rpc,now=new Date()}={}){
  const liveNames={
    inspect_inquiry_appointment_link:'inspect_inquiry_appointment_link_live',
    available_inquiry_appointment_link:'available_inquiry_appointment_link_live',
    submit_inquiry_appointment_link:'submit_inquiry_appointment_link_live',
    rate_limit_inquiry_appointment_link:'rate_limit_inquiry_appointment_link'
  };
  return handleAppointmentLink(request,{enabled,now,rpc:(name,args)=>{
    if(!Object.hasOwn(liveNames,name)||typeof rpc!=='function')throw Error('unavailable');
    return rpc(liveNames[name],args);
  }});
}
