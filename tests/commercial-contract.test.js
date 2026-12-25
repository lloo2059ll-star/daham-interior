const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {webcrypto} = require('node:crypto');
const script = new vm.Script(fs.readFileSync(path.join(__dirname,'..','commercial-contract.js'),'utf8'), {filename:'commercial-contract.js'});

function estimate(extra={}) {
  return {
    kind:'current',id:'example-quote-01',revision:'2026-01-04T03:00:00.000Z',name:'견적 연동 테스트',
    client:{name:'가상 고객',address:'테스트 매장',phone:'010-0000-0000',workStart:'2026-02-01',workEnd:'2026-02-25',moveIn:'2026-02-27'},
    sections:[{name:'목공',total:1234000},{name:'도장',total:125400}],
    base:1359400,management:203900,profit:0,rate:15,vatRate:10,tax:156300,total:1719600,
    ...extra
  };
}

// Two independent JS contexts stand in for the editor and contract in one tab.
// No persistent storage or real ERP session is available to the test.
function tab(){
  const data = new Map(), redirects = [];
  const sessionStorage = {
    getItem:key=>data.get(key)??null,
    setItem:(key,value)=>data.set(key,String(value)),
    removeItem:key=>data.delete(key),
    key:index=>[...data.keys()][index]??null,
    get length(){return data.size}
  };
  const page=(url='commercial-editor.html',id='tester-a',active=true)=>{
    const location=new URL(url,'https://erp.example.invalid/');
    location.assign=destination=>redirects.push(destination);
    const context={
      location,sessionStorage,URL,URLSearchParams,crypto:webcrypto,
      DAHAM_AUTH:{ready:Promise.resolve(active),currentUser:()=>({id,isActive:active})}
    };
    context.window=context;
    script.runInNewContext(context);
    return context.DahamCommercialContract;
  };
  const launch=async payload=>{
    const n=redirects.length;
    await page().launch(payload);
    assert.equal(redirects.length,n+1);
    return redirects[n];
  };
  const read=async (url,id,active)=>page(url,id,active).read();
  return {data,redirects,page,launch,read,sessionStorage};
}

test('commercial estimates transfer client, ordered trades and the already rounded management and tax amounts', async()=>{
  const t=tab(),input=estimate(),url=await t.launch(input);
  const target=new URL(url,'https://erp.example.invalid/');
  assert.equal(target.pathname,'/contract.html');
  assert.equal(target.searchParams.get('from'),'commercial');
  assert.match(target.searchParams.get('ref'),/^[\da-f-]{36}$/i);
  assert.deepEqual([...target.searchParams.keys()].sort(),['from','ref']);
  const result=JSON.parse(JSON.stringify(await t.read(url)));
  for(const key of Object.keys(input))assert.deepEqual(result[key],input[key],key);
});

test('an explicit zero management rate and separate legacy profit both survive transfer',async()=>{
  for(const input of [
    estimate({rate:0,management:0,tax:135900,total:1495300}),
    estimate({kind:'legacy',id:'cmp_test',rate:5,management:68000,profit:50000,tax:147700,total:1625100})
  ]){
    const t=tab(),out=await t.read(await t.launch(input));
    for(const key of ['kind','id','base','rate','management','profit','vatRate','tax','total'])assert.equal(out[key],input[key],key);
  }
});

test('a second handoff expires the prior reference and an unrelated employee or tab cannot read the new one',async()=>{
  const t=tab();
  const first=await t.launch(estimate()), second=await t.launch(estimate({id:'example-quote-02'}));
  assert.notEqual(first,second);
  await assert.rejects(t.read('contract.html?from=commercial'));
  await assert.rejects(t.read(first));
  await assert.rejects(t.read(second,'tester-b'));
  await assert.rejects(tab().read(second));
  await assert.rejects(t.read(second,'tester-a',false));
  assert.equal((await t.read(second)).id,'example-quote-02');
});

test('a changed stored total is rejected before contract prefill',async()=>{
  const t=tab(),url=await t.launch(estimate());
  const entry=[...t.data].find(([,raw])=>raw.includes('"total":1719600'));
  assert.ok(entry);
  t.data.set(entry[0],entry[1].replace('"total":1719600','"total":1719700'));
  await assert.rejects(t.read(url));
});

test('empty or inconsistent estimates never open a contract',async()=>{
  for(const invalid of [
    {sections:[],base:0,management:0,tax:0,total:0},
    {sections:[{name:'목공',total:5000}]},
    {sections:[{name:'목공',total:1234000},{name:'목공',total:125400}]},
    {tax:156400,total:1719700},
    {total:1719500}
  ]){
    const t=tab();
    await assert.rejects(async()=>t.page().launch(estimate(invalid)));
    assert.equal(t.redirects.length,0);
    assert.equal(t.data.size,0);
  }
});

test('expired references, inactive sessions and failed session writes stop the transfer',async()=>{
  const t=tab(),url=await t.launch(estimate());
  const [key,raw]=[...t.data][0],record=JSON.parse(raw);
  record.created-=13*3600*1000;
  t.data.set(key,JSON.stringify(record));
  await assert.rejects(t.read(url));
  await assert.rejects(async()=>t.page('commercial-editor.html','tester-a',false).launch(estimate()));
  t.sessionStorage.setItem=()=>{throw new Error('quota')};
  await assert.rejects(t.page().launch(estimate()));
  assert.equal(t.redirects.length,1);
});
