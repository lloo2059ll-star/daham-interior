const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = file => fs.readFileSync(path.join(__dirname,'..',file),'utf8');
const editor = read('commercial-editor.js');
const store = read('commercial-store.js');
const quick = read('commercial-quick.html');

test('ERP routes new work to the 30-trade editor and retains the old project list', () => {
  const entry = read('estimate-commercial.html');
  assert.match(entry,/get\('legacy'\)==='1'/);
  assert.match(entry,/location\.replace\('commercial-editor\.html'\+location\.search\+location\.hash\)/);
  assert.match(entry,/if\(legacyMode\)DAHAM_AUTH\.ready\.then/);
  assert.match(editor,/estimate-commercial\.html\?legacy=1/);
  assert.match(editor,/height:2600,rate:15/);
  const labels = JSON.parse(editor.match(/const groups=(\[.*?\])/)[1]);
  assert.deepEqual(labels,'가설·보양|철거|폐기물|금속|창호|설비 1차|냉난방|환기·덕트|경량|소방|전기 1차|통신|방수|일반 미장|목공|타일|석재|도장|특수미장|인테리어 필름|도배|패널·흡음|바닥 마감|제작가구|유리·거울|설비 2차|전기 2차·조명|간판·사인|기성 집기|준공청소'.split('|'));
});

test('staff access is required before fetching the catalog on all three ERP pages', async () => {
  for (const page of ['commercial-editor.html','commercial-quick.html','commercial-rates.html']) {
    const html = read(page);
    const guard = html.indexOf('<script src="auth.js"></script>');
    assert.ok(guard >= 0 && guard < html.indexOf('</head>') && guard < html.indexOf('commercial-store.js'));
    assert.doesNotMatch(html,/비공개 작성용|운영 ERP 미연동|src="catalog\.js"/);
  }
  for (const [ok,active] of [[false,false],[true,false]]) {
    let calls=0;
    const window = {DAHAM_AUTH:{ready:Promise.resolve(ok), currentUser:()=>({id:'test',isActive:active})},supabase:{createClient(){calls++}}};
    vm.runInNewContext(store,{window});
    await assert.rejects(window.DahamCommercialStore.ready,/로그인해 주세요/);
    assert.equal(calls,0);
  }
});

test('commercial data has independent, versioned writes and account-scoped transfer', () => {
  assert.match(store,/quotePrefix = 'daham-commercial-v2:'/);
  assert.doesNotMatch(store,/daham_projects_v3|daham_commercial_v1|daham_commercial_index_v1/);
  assert.match(store,/\.eq\('updated_at',previous\)/);
  assert.match(store,/user\.role === 'owner' \|\| user\.role === 'admin'/);
  assert.match(store,/if \(!canManage\) throw/);
  assert.match(editor,/const transferKey = 'daham-transfer-v1:' \+ store\.userId/);
  assert.match(quick,/daham-transfer-v1:/);
  assert.match(quick,/estimate-commercial\.html\?from=quick#transfer/);
  assert.match(editor,/parseDoc\(raw\);if\(overwrite\(\)\)\{reset\(safe\)/);
  assert.match(editor,/project=freshProject\(\)/);
});

test('price overrides contain only permitted fields and preserve both furniture methods', () => {
  const {rateChanges}=vm.runInNewContext(store.slice(store.indexOf('const isPrice'),store.indexOf('async function connect'))+'\n;({rateChanges})');
  const base=[{id:'counter',labor:10,material:20,alt:[30,40]}];
  assert.deepEqual(Object.keys(rateChanges(base,base)),[]);
  const next=rateChanges(base,[{...base[0],alt:[35,45],trade:'other',name:'other'}]);
  assert.deepEqual(JSON.parse(JSON.stringify(next)),{counter:{labor:10,material:20,alt:[35,45]}});
  for(const invalid of [{labor:-1},{alt:[5]},{material:1.2},{alt:[NaN,0]}]){
    assert.throws(()=>rateChanges(base,[{...base[0],...invalid}]),/단가를 확인/);
  }
});