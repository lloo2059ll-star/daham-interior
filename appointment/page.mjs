const ENDPOINT='https://famqvwnsustbxuizohni.supabase.co/functions/v1/inquiry-appointment-link';
const TOKEN=/^[A-Za-z0-9_-]{43}$/;
const SLOTS=['14:00','15:00','16:00','17:00','18:00','19:00'];
const unavailable='링크를 사용할 수 없습니다. 받으신 문자로 회신해 주세요.';
const pending='희망 일정을 접수했습니다. 확정 전 요청이며, 담당자가 확인 후 안내드립니다.';
const kstDate=now=>new Date(now.getTime()+9*3600000).toISOString().slice(0,10);
async function post(body){
  const response=await fetch(ENDPOINT,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',redirect:'error'});
  if(!response.ok)throw Error('unavailable');
  return response.json();
}
export async function mountAppointmentPage({document:doc,location,history,call=post,now=new Date()}){
  let token=String(location.hash||'').slice(1);
  if(!TOKEN.test(token))token=null;
  // Clear both fragment and query immediately, before requests.
  const byId=id=>doc.getElementById(id);
  try{history.replaceState(null,'',location.pathname);}catch{byId('status').textContent=unavailable;byId('form').hidden=true;return;}
  const form=byId('form'),status=byId('status'),date=byId('date'),method=byId('method'),time=byId('time'),fields=byId('address-fields'),address=byId('address'),detail=byId('detail'),attested=byId('attested'),submit=byId('submit');
  let usable=false,needed=false,generation=0,slots=[],busy=false,selection=null;
  form.hidden=true;date.min=kstDate(now);date.max=kstDate(new Date(now.getTime()+90*86400000));
  function resetFields(){
    needed=false;fields.hidden=true;address.required=false;detail.required=false;address.value='';detail.value='';
  }
  function setOptions(values){
    slots=values;time.value='';time.replaceChildren();
    const placeholder=doc.createElement('option');placeholder.value='';placeholder.textContent=values.length?'희망 시간을 선택해 주세요':'선택 가능한 시간이 없습니다';time.append(placeholder);
    for(const value of values){const option=doc.createElement('option');option.value=value;option.textContent=value;time.append(option);}
    time.disabled=values.length===0;
  }
  function canSubmit(){
    return usable&&!busy&&selection?.date===date.value&&selection?.method===method.value&&slots.includes(time.value)&&attested.checked&&(!needed||(address.value.trim()&&detail.value.trim()));
  }
  function updateSubmit(){submit.disabled=!canSubmit();}
  function validSelection(){return /^\d{4}-\d{2}-\d{2}$/.test(date.value)&&date.value>=date.min&&date.value<=date.max&&['site','office'].includes(method.value);}
  async function loadSlots(preserve=false){
    const previous=preserve?{address:address.value,detail:detail.value}:null;
    const own=++generation;selection=null;setOptions([]);resetFields();updateSubmit();
    if(!usable||busy||!validSelection())return;
    const selected={date:date.value,method:method.value};status.textContent='가능한 시간을 확인 중입니다.';
    try{
      const result=await call({action:'availability',token,...selected});
      if(own!==generation||selected.date!==date.value||selected.method!==method.value)return;
      if(result?.usable!==true||!Array.isArray(result.slots)||typeof result.onsite_address_needed!=='boolean'){status.textContent=unavailable;return;}
      selection=selected;
      setOptions(SLOTS.filter(slot=>result.slots.includes(slot)));
      needed=selected.method==='site'&&result.onsite_address_needed===true;
      fields.hidden=!needed;address.required=needed;detail.required=needed;
      if(needed&&previous){address.value=previous.address;detail.value=previous.detail;}
      status.textContent=slots.length?(preserve?'시간이 변경되었습니다. 희망 시간을 다시 선택해 주세요.':'희망 시간을 선택해 주세요.'):'해당 날짜에 선택할 수 있는 시간이 없습니다. 다른 날짜를 선택해 주세요.';
      updateSubmit();
    }catch{if(own===generation)status.textContent=unavailable;}
  }
  date.addEventListener('change',()=>loadSlots());method.addEventListener('change',()=>loadSlots());
  for(const node of [time,attested,address,detail]){node.addEventListener('change',updateSubmit);node.addEventListener('input',updateSubmit);}
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    if(!canSubmit())return;
    const body={action:'submit',token,date:date.value,time:time.value,method:method.value,address:needed?address.value.trim():null,detail:needed?detail.value.trim():null,attested:true};
    busy=true;updateSubmit();status.textContent='접수 중입니다.';
    for(const node of [date,method,time,address,detail,attested])node.disabled=true;
    let refresh=false;
    try{
      const result=await call(body);
      if(result?.accepted===true){usable=false;token=null;selection=null;resetFields();attested.checked=false;form.hidden=true;status.textContent=pending;return;}
      refresh=true;status.textContent='선택한 일정을 접수할 수 없습니다. 다시 선택하거나 받으신 문자로 회신해 주세요.';
    }catch{status.textContent='접수 여부를 확인하지 못했습니다. 같은 내용으로 다시 시도하거나 문자로 회신해 주세요.';}
    finally{
      busy=false;
      for(const node of [date,method,address,detail,attested])node.disabled=false;
      time.disabled=slots.length===0;
      updateSubmit();if(refresh)await loadSlots(true);
    }
  });
  if(!token){status.textContent=unavailable;return;}
  try{
    const result=await call({action:'inspect',token});
    if(result?.usable!==true){status.textContent=unavailable;return;}
    usable=true;form.hidden=false;status.textContent='상담 방식과 희망 날짜를 선택해 주세요.';
    if(validSelection())await loadSlots();
  }catch{status.textContent=unavailable;}
}
if(typeof document!=='undefined'&&typeof window!=='undefined'){
  mountAppointmentPage({document,location:window.location,history:window.history});
}
