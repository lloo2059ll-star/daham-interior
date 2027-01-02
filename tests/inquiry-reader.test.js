const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
function harness(routes) {
  const calls = [];
  const context = vm.createContext({window:{}, fetch:async (url,options) => {
    calls.push({url,options});
    const route=routes.shift();
    if(!route) throw Error('unexpected request');
    return {ok:route.ok!==false,status:route.status||200,json:async()=>route.data};
  }, URL, Error});
  vm.runInContext(read('inquiry-reader/client.js'),context);
  return {api:context.window.DAHAM_INQUIRY_READER,calls};
}
test('isolated reader can sign in and retrieve inquiries only from scoped RPC', async () => {
  const h=harness([{data:{access_token:'reader-token',refresh_token:'not-stored'}},{data:[{id:'1',site_name:'example'}]},{data:[]}]);
  const rows=await h.api.login('reader@example.invalid','fake-password');
  assert.equal(rows[0].site_name,'example');
  await h.api.refresh();
  assert.deepEqual(h.calls.map(r=>[new URL(r.url).pathname,r.options.method]),[
    ['/auth/v1/token','POST'],
    ['/rest/v1/rpc/read_website_inquiries','POST'],
    ['/rest/v1/rpc/read_website_inquiries','POST']
  ]);
  assert.equal(h.calls[1].options.headers.Authorization,'Bearer reader-token');
  assert.deepEqual(JSON.parse(h.calls[1].options.body),{p_limit:100,p_offset:0});
  assert.deepEqual(Object.keys(h.api).sort(),['addressPresence','appointmentRequests','appointmentStatus','login','logout','refresh','registerAppointment','requestSms','smsStatus','submitAppointmentRequest']);
});
test('failed reader authorization forgets its token and cannot refresh', async () => {
  const h=harness([{data:{access_token:'unauthorized-token'}},{ok:false,status:403,data:{message:'forbidden'}}]);
  await assert.rejects(()=>h.api.login('pending@example.invalid','fake-password'),/권한/);
  const before=h.calls.length;
  await assert.rejects(()=>h.api.refresh(),/로그인/);
  assert.equal(h.calls.length,before);
});
test('reader loses access on RPC failure and local logout', async () => {
  const h=harness([{data:{access_token:'reader-token'}},{data:[]},{ok:false,status:403,data:{}},{data:{}}]);
  await h.api.login('reader@example.invalid','fake-password');
  await assert.rejects(()=>h.api.refresh(),/권한/);
  await assert.rejects(()=>h.api.refresh(),/로그인/);
  assert.equal(h.calls.length,3);
  await h.api.logout();
  assert.equal(h.calls.length,3);
});
test('reader entry does not use ERP auth, storage or unsafe HTML rendering', () => {
  const html=read('inquiry-reader/index.html');
  const js=read('inquiry-reader/client.js')+read('inquiry-reader/page.js');
  assert.match(html,/name="robots" content="noindex,nofollow"/);
  assert.match(html,/client\.js/);
  assert.match(html,/page\.js/);
  assert.doesNotMatch(html,/auth\.js|erp\.html/);
  assert.doesNotMatch(js,/localStorage|sessionStorage|innerHTML|sync_data|website_inquiries\?/);
  assert.match(js,/textContent/);
  assert.match(read('robots.txt'),/Disallow: \/inquiry-reader\//);
});
test('reader explicitly requests one inquiry message via scoped RPC, never sends phone or API keys',async()=>{
 const id='00000000-0000-4000-8000-000000000001';
 const h=harness([{data:{access_token:'reader-token'}},{data:[{id}]},{data:[{inquiry_id:id,state:'ready'}]},{data:'pending'}]);
 await h.api.login('reader@example.invalid','fake-password');
 assert.equal((await h.api.smsStatus([id]))[0].state,'ready');
 assert.equal(await h.api.requestSms(id,'다함 인테리어 견적 문의 감사합니다.'),'pending');
 assert.deepEqual(JSON.parse(h.calls[3].options.body),{p_id:id,p_text:'다함 인테리어 견적 문의 감사합니다.',p_attach_card:false});
 assert.match(h.calls[3].url,/\/rpc\/request_website_inquiry_sms$/);
});
test('reader can select only the fixed business card, with no arbitrary file ID',async()=>{
 const id='00000000-0000-4000-8000-000000000001';
 const h=harness([{data:{access_token:'reader-token'}},{data:[{id}]},{data:'pending'}]);
 await h.api.login('reader@example.invalid','fake-password');
 assert.equal(await h.api.requestSms(id,'다함 인테리어 견적 문의 감사합니다.',true),'pending');
 assert.deepEqual(JSON.parse(h.calls[2].options.body),{p_id:id,p_text:'다함 인테리어 견적 문의 감사합니다.',p_attach_card:true});
});

test('reader registers only a server-verified inquiry confirmation, no arbitrary date/method/phone',async()=>{
 const id='00000000-0000-4000-8000-000000000001',confirmationId='00000000-0000-4000-8000-000000000002';
 const h=harness([{data:{access_token:'reader-token'}},{data:[{id}]},{data:[{inquiry_id:id,confirmation_id:confirmationId,state:'confirmed'}]},{data:'appointment-id'}]);
 await h.api.login('reader@example.invalid','fake-password');
 assert.equal((await h.api.appointmentStatus([id]))[0].state,'confirmed');
 await assert.rejects(()=>h.api.registerAppointment(id,'invalid'),/잘못된/);
 assert.equal(await h.api.registerAppointment(id,confirmationId),'appointment-id');
 assert.deepEqual(JSON.parse(h.calls[3].options.body),{p_inquiry_id:id,p_confirmation_id:confirmationId});
 assert.match(h.calls[3].url,/\/rpc\/register_website_inquiry_appointment$/);
});
test('staff-only queue panel is separately rendered in consultation and calendar routes',()=>{
 for(const file of ['consult.html','schedule.html']){
  const html=read(file);assert.match(html,/inquiry-appointment-staff\.js/);assert.match(html,/id="website-confirmed-appointments"/);
 }
 const js=read('inquiry-appointment-staff.js');assert.match(js,/rpc\/list_website_inquiry_appointments/);
 assert.doesNotMatch(js,/localStorage|sync_data|innerHTML/);
 assert.match(js,/Asia\/Seoul/);
});

test('reader fetches only original detailed-address presence, no contact values',async()=>{
 const id='00000000-0000-4000-8000-000000000001';
 const h=harness([{data:{access_token:'reader-token'}},{data:[{id}]},{data:[{inquiry_id:id,address_detail_provided:true}]}]);
 await h.api.login('reader@example.invalid','fake-password');
 assert.equal((await h.api.addressPresence([id]))[0].address_detail_provided,true);
 assert.match(h.calls[2].url,/\/rpc\/get_website_inquiry_address_presence$/);
 assert.deepEqual(JSON.parse(h.calls[2].options.body),{p_ids:[id]});
 await assert.rejects(()=>h.api.addressPresence(Array(101).fill(id)),/범위/);
 assert.match(read('inquiry-reader/page.js'),/상세주소.*제공됨.*없음.*확인 필요/);
});

test('reader transcribes incomplete reply as pending request only, requiring attestation',async()=>{
 const id='00000000-0000-4000-8000-000000000001';
 const h=harness([{data:{access_token:'reader-token'}},{data:[{id}]},{data:[{inquiry_id:id,state:'not_recorded'}]},{data:'pending-request-id'}]);
 await h.api.login('reader@example.invalid','fake-password');
 assert.equal((await h.api.appointmentRequests([id]))[0].state,'not_recorded');
 await assert.rejects(()=>h.api.submitAppointmentRequest(id,{method:'site',attested:false}),/고객 회신/);
 assert.equal(await h.api.submitAppointmentRequest(id,{method:'site',date:'2027-01-10',attested:true}),'pending-request-id');
 assert.deepEqual(JSON.parse(h.calls[3].options.body),{p_inquiry_id:id,p_requested_date:'2027-01-10',p_requested_time:null,p_method:'site',p_site_address:null,p_site_address_detail:null,p_customer_reply_attested:true});
 assert.match(h.calls[3].url,/\/rpc\/submit_website_inquiry_appointment_request$/);
 assert.match(read('inquiry-reader/page.js'),/확정 전/);
 assert.match(read('inquiry-appointment-staff.js'),/list_website_inquiry_appointment_requests/);
});
