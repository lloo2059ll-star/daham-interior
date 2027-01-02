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
  assert.deepEqual(Object.keys(h.api).sort(),['login','logout','refresh','requestSms','smsStatus']);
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
