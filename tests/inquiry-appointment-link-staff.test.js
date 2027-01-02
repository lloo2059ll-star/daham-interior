const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');
const {load}=require('../inquiry-appointment-staff.js');
class Node{constructor(tag=''){this.tag=tag;this.children=[];this.textContent='';this.handlers={};}append(...items){this.children.push(...items);}replaceChildren(){this.children=[];}addEventListener(ev,fn){this.handlers[ev]=fn;}}
test('staff panel labels customer-link hold separately and releases without deleting pending request',async()=>{
 const oldDocument=global.document,oldConfirm=global.confirm;
 global.document={createElement:tag=>new Node(tag),createTextNode:text=>Object.assign(new Node('text'),{textContent:text})};global.confirm=()=>true;
 const status=new Node(),list=new Node(),container={querySelector:s=>s==='[data-appointment-status]'?status:list};
 const rid='00000000-0000-4000-8000-000000000001',iid='00000000-0000-4000-8000-000000000002';
 let released=false,calls=[];
 const res=data=>({ok:true,json:async()=>data});
 const request=async(url,options)=>{calls.push([url,JSON.parse(options.body)]);if(url.endsWith('list_website_inquiry_appointments'))return res([]);if(url.endsWith('list_website_inquiry_appointment_requests'))return res([{request_id:rid,inquiry_id:iid,consultation_id:'web_'+iid.replaceAll('-',''),site_name:'Synthetic',requested_date:'2027-01-10',requested_time:'14:00',method:'office'}]);if(url.endsWith('list_inquiry_appointment_link_holds_v2'))return res([{request_id:rid,inquiry_id:iid,hold_until:'2099-01-01T00:00:00Z',hold_released_at:released?'2027-01-03T00:00:00Z':null}]);if(url.endsWith('release_inquiry_appointment_link_hold')){released=true;return res(true);}throw Error('unexpected call');};
 try{
  await load(container,{getAccessToken:()=> 'test',getSupabaseConfig:()=>({url:'https://example.invalid',key:'fake'})},request);
  const text=list.children.flatMap(x=>x.children).map(x=>x.textContent).join(' ');
  assert.match(text,/고객 링크 요청/);assert.match(text,/확정 전/);assert.match(text,/임시 확보/);
  const button=list.children[0].children.find(x=>x.tag==='button');assert.ok(button);
  await button.handlers.click();assert.equal(released,true);
  assert.deepEqual(calls.find(x=>x[0].endsWith('release_inquiry_appointment_link_hold'))[1],{p_request_id:rid});
  const newText=list.children.flatMap(x=>x.children).map(x=>x.textContent).join(' ');assert.match(newText,/보류 해제/);
  assert.equal(list.children.length,1);
 }finally{global.document=oldDocument;global.confirm=oldConfirm;}
});
