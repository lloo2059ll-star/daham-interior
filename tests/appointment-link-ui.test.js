const assert=require('node:assert/strict');
const test=require('node:test');
const fs=require('node:fs');
const root=require('node:path').resolve(__dirname,'..');
const token='A'.repeat(43),origin='https://daham-interior.com';

function req(body,headers={}){
  return new Request(origin+'/edge',{method:'POST',headers:{origin,'content-type':'application/json',...headers},body:JSON.stringify(body)});
}
function mockRpc(){
  const calls=[];
  return {calls,rpc:async(name,args)=>{
    calls.push([name,args]);
    if(name==='rate_limit_inquiry_appointment_link')return {data:true,error:null};
    if(name==='inspect_inquiry_appointment_link')return {data:{usable:true,private_name:'secret'},error:null};
    if(name==='available_inquiry_appointment_link')return {data:{usable:true,slots:['14:00','18:00','09:00'],onsite_address_needed:true,raw_calendar:'secret'},error:null};
    if(name==='submit_inquiry_appointment_link')return {data:{accepted:true,id:'secret'},error:null};
    throw Error('unexpected');
  }};
}
test('public Edge hashes capability, rate limits, projects responses and rejects invalid fields',async()=>{
  const {handleAppointmentLink}=await import('../supabase/functions/inquiry-appointment-link/handler.mjs');
  const {calls,rpc}=mockRpc();
  let result=await handleAppointmentLink(req({action:'inspect',token}),{enabled:true,rpc});
  assert.deepEqual(await result.json(),{usable:true});
  assert.equal(result.headers.get('cache-control'),'no-store');
  assert.equal(result.headers.get('access-control-allow-origin'),origin);
  assert.ok(calls.some(([name])=>name==='rate_limit_inquiry_appointment_link'));
  for(const [name,args] of calls)if(name==='rate_limit_inquiry_appointment_link')assert.match(args.p_bucket,/^[0-9a-f]{64}$/);
  const inspect=calls.find(([name])=>name==='inspect_inquiry_appointment_link')[1];
  assert.match(inspect.p_hash,/^[0-9a-f]{64}$/);
  assert.equal(JSON.stringify(calls).includes(token),false);
  result=await handleAppointmentLink(req({action:'availability',token,date:'2027-02-10',method:'site'}),{enabled:true,rpc,now:new Date('2027-01-03T00:00:00Z')});
  assert.deepEqual(await result.json(),{usable:true,slots:['14:00','18:00'],onsite_address_needed:true});
  result=await handleAppointmentLink(req({action:'submit',token,date:'2027-02-10',time:'19:00',method:'office',address:null,detail:null,attested:true}),{enabled:true,rpc,now:new Date('2027-01-03T00:00:00Z')});
  assert.deepEqual(await result.json(),{accepted:true});
  const submits=calls.filter(([name])=>name==='submit_inquiry_appointment_link');
  for(const body of [
    {action:'submit',token,date:'2027-02-10',time:'13:00',method:'office',address:null,detail:null,attested:true},
    {action:'submit',token,date:'2027-02-30',time:'14:00',method:'office',address:null,detail:null,attested:true},
    {action:'submit',token,date:'2027-04-04',time:'14:00',method:'office',address:null,detail:null,attested:true},
    {action:'submit',token,date:'2027-02-10',time:'14:00',method:'office',address:'123',detail:'A',attested:true},
    {action:'submit',token,date:'2027-02-10',time:'14:00',method:'office',address:null,detail:null,attested:false},
    {action:'submit',token,date:'2027-02-10',time:'14:00',method:'office',address:null,detail:null,attested:true,inquiry_id:'arbitrary'},
  ]){
     const res=await handleAppointmentLink(req(body),{enabled:true,rpc,now:new Date('2027-01-03T00:00:00Z')});
     assert.deepEqual(await res.json(),{accepted:false});
  }
  assert.equal(calls.filter(([name])=>name==='submit_inquiry_appointment_link').length,submits.length);
  const bad=await handleAppointmentLink(req({action:'inspect',token},{origin:'https://evil.invalid'}),{enabled:true,rpc});
  assert.equal(bad.headers.has('access-control-allow-origin'),false);
  assert.deepEqual(await bad.json(),{usable:false});
});
test('public Edge disabled, throttled, oversized or failed responses never return details',async()=>{
  const {handleAppointmentLink}=await import('../supabase/functions/inquiry-appointment-link/handler.mjs');
  const never=async()=>{throw Error('unexpected');};
  let result=await handleAppointmentLink(req({action:'inspect',token}),{enabled:false,rpc:never});
  assert.deepEqual(await result.json(),{usable:false});
  result=await handleAppointmentLink(req({action:'inspect',token}),{enabled:true,rpc:async()=>({data:false})});
  assert.deepEqual(await result.json(),{usable:false});
  result=await handleAppointmentLink(req({action:'inspect',token,extra:'x'.repeat(3000)}),{enabled:true,rpc:mockRpc().rpc});
  assert.deepEqual(await result.json(),{usable:false});
  result=await handleAppointmentLink(req({action:'inspect',token}),{enabled:true,rpc:async(name)=>name.startsWith('rate_limit')?{data:true}:{error:{message:'private'}}});
  assert.deepEqual(await result.json(),{usable:false});
});
function nodeStub(){
  return {value:'',textContent:'',hidden:false,disabled:false,required:false,checked:false,children:[],events:{},addEventListener(k,f){this.events[k]=f;},replaceChildren(...c){this.children=c;},append(...c){this.children.push(...c);},async fire(k){await this.events[k]?.({preventDefault(){}});}};
}
test('customer entry scrubs fragment before inspect, uses KST date, selects allowed site slots and submits only requested address',async()=>{
  const {mountAppointmentPage}=await import('../appointment/page.mjs');
  const ids=['form','status','date','method','time','address-fields','address','detail','attested','submit'];
  const nodes=Object.fromEntries(ids.map(id=>[id,nodeStub()]));
  const requests=[];
  let scrubbed=false;
  const location={hash:'#'+token,pathname:'/appointment/',search:'?ignored=1'};
  const history={replaceState(_a,_b,path){assert.equal(path,'/appointment/');scrubbed=true;location.hash='';}};
  const doc={getElementById:id=>nodes[id],createElement:()=>nodeStub()};
  const call=async body=>{assert.equal(scrubbed,true);requests.push(body);
    if(body.action==='inspect')return {usable:true};
    if(body.action==='availability')return {usable:true,slots:['14:00','19:00'],onsite_address_needed:true};
    if(body.action==='submit')return {accepted:true};
  };
  await mountAppointmentPage({document:doc,location,history,call,now:new Date('2027-01-02T16:00:00Z')});
  assert.equal(nodes.date.min,'2027-01-03');
  assert.equal(nodes.date.max,'2027-04-03');
  assert.equal(nodes.form.hidden,false);
  nodes.date.value='2027-01-03';nodes.method.value='site';
  await nodes.method.fire('change');
  assert.equal(nodes['address-fields'].hidden,false);
  assert.equal(nodes.address.required,true);
  assert.deepEqual(nodes.time.children.map(x=>x.value),['','14:00','19:00']);
  nodes.time.value='14:00';nodes.address.value='123';nodes.detail.value='A';nodes.attested.checked=true;
  await nodes.form.fire('submit');
  assert.deepEqual(requests.at(-1),{action:'submit',token,date:'2027-01-03',time:'14:00',method:'site',address:'123',detail:'A',attested:true});
  assert.equal(nodes.form.hidden,true);
  assert.match(nodes.status.textContent,/확정 전/);
});
test('customer static form has no analytics or referrer and office never transmits address',async()=>{
  const html=fs.readFileSync(root+'/appointment/index.html','utf8');
  assert.match(html,/no-referrer/);
  assert.match(html,/Content-Security-Policy/);
  assert.doesNotMatch(html,/analytics|googletag|service-worker/i);
  const {mountAppointmentPage}=await import('../appointment/page.mjs');
  const ids=['form','status','date','method','time','address-fields','address','detail','attested','submit'];
  const nodes=Object.fromEntries(ids.map(id=>[id,nodeStub()]));
  const sent=[];
  await mountAppointmentPage({document:{getElementById:id=>nodes[id],createElement:()=>nodeStub()},location:{hash:'#'+token,pathname:'/appointment/'},history:{replaceState(){}},now:new Date('2027-01-02T16:00:00Z'),call:async b=>{sent.push(b);return b.action==='inspect'?{usable:true}:b.action==='availability'?{usable:true,slots:['15:00'],onsite_address_needed:false}:{accepted:true};}});
  nodes.date.value='2027-01-04';nodes.method.value='office';nodes.address.value='stale';
  await nodes.method.fire('change');assert.equal(nodes.address.value,'');assert.equal(nodes['address-fields'].hidden,true);
  nodes.time.value='15:00';nodes.attested.checked=true;await nodes.form.fire('submit');
  assert.equal(sent.at(-1).address,null);assert.equal(sent.at(-1).detail,null);
});

test('a conflicting submit refreshes slots without discarding supplied address, and malformed token never calls API',async()=>{
  const {mountAppointmentPage}=await import('../appointment/page.mjs');
  const ids=['form','status','date','method','time','address-fields','address','detail','attested','submit'];
  const nodes=Object.fromEntries(ids.map(id=>[id,nodeStub()]));
  const doc={getElementById:id=>nodes[id],createElement:()=>nodeStub()};
  const history={replaceState(){}};
  let availability=0;const calls=[];
  await mountAppointmentPage({document:doc,location:{hash:'#'+token,pathname:'/appointment/'},history,now:new Date('2027-01-02T16:00:00Z'),call:async body=>{
    calls.push(body);
    if(body.action==='inspect')return {usable:true};
    if(body.action==='availability')return {usable:true,slots:++availability===1?['14:00','15:00']:['15:00'],onsite_address_needed:true};
    return {accepted:false};
  }});
  nodes.date.value='2027-01-03';nodes.method.value='site';await nodes.method.fire('change');
  nodes.time.value='14:00';nodes.attested.checked=true;nodes.address.value='123';nodes.detail.value='A';
  await nodes.form.fire('submit');
  assert.deepEqual(nodes.time.children.map(x=>x.value),['','15:00']);
  assert.equal(nodes.address.value,'123');
  assert.equal(nodes.detail.value,'A');
  assert.match(nodes.status.textContent,/다시 선택/);
  const count=calls.length;
  await mountAppointmentPage({document:doc,location:{hash:'#invalid',pathname:'/appointment/'},history,call:async b=>calls.push(b)});
  assert.equal(calls.length,count);assert.equal(nodes.form.hidden,true);
});
