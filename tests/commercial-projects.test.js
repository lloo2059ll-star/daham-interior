const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = f => fs.readFileSync(path.join(__dirname,'..',f),'utf8');
const legacy = require('../commercial-legacy.js');

test('commercial landing page offers creation, grouping, editing and recovery',()=>{
  const html=read('commercial-editor.html'), js=read('commercial-editor.js');
  assert.equal((html.match(/data-create-project/g)||[]).length,2);
  assert.match(html,/id="pmTitle">프로젝트 관리/);
  assert.match(html,/이전 데이터 복구/);
  assert.match(html,/id="editorPhase"/);
  assert.ok(html.indexOf('commercial-estimate-domain.js')<html.indexOf('commercial-legacy.js'));
  assert.match(js,/location\.hash==='#edit'[\s\S]*?else showBoard\(\)/);
  assert.match(js,/estimate:'계약 전',contracted:'계약 완료',construction:'시공중',completed:'시공완료'/);
  assert.match(js,/aria-expanded=/);
  assert.match(js,/if\(saving\)await saving/);
  assert.match(js,/legacy=1&project=/);
  assert.match(js,/if\(action==='remove'&&!confirm/);
  assert.doesNotMatch(read('commercial-store.js'),/\.delete\(|daham_detail_v2|daham_proj_index_v1/);
});

test('legacy snapshots keep the original units, overrides and fees',()=>{
  const record={
    id:'cmp_test',client:{siteName:'테스트',clientName:'고객'},areaPyeong:10,
    catalogSnapshot:{first:{categoryId:'custom',laborUnit:10000,materialUnit:20000}},
    lines:[{id:'first',categoryId:'custom',quantity:2,overrides:{materialUnit:10000}}],
    fees:{profitMode:'fixed',profitAmount:1000,managementRate:5,vatRate:10},
    updatedAt:'2026-01-02T16:10:00Z'
  };
  const before=JSON.stringify(record);
  assert.equal(legacy.summarize(record).total,47300);
  assert.equal(legacy.summarize(record).date,'2026-01-03');
  assert.equal(JSON.stringify(record),before);
});

test('the early blank commercial form is editable without discarding other forms or repricing a non-empty one',()=>{
  const empty={id:'cmp_empty',qtys:{},sectionTotals:[{sub:0,withProfit:0}],client:{'cl-addr':'상가','cl-name':'고객','cl-area':'12평'}};
  const converted=legacy.forEditing(empty);
  assert.deepEqual(converted.lines,[]);
  assert.equal(converted.areaPyeong,12);
  assert.equal(legacy.summarize(converted).name,'상가');
  assert.equal(legacy.summarize(converted).total,0);
  assert.equal(empty.lines,undefined);
  assert.equal(legacy.forEditing({...empty,qtys:{wall:1}}),null);
  assert.equal(legacy.forEditing({...empty,sectionTotals:[{withProfit:1}]}),null);
});

test('earlier commercial projects use validated unique IDs, no writes and no residential keys', async()=>{
  const calls=[];
  const list=await legacy.list(async key=>{
    calls.push(key);
    if(key==='daham_commercial_index_v1')return {value:JSON.stringify([{id:'cmp_a'},{id:'cmp_a'},{id:'../invalid'},{id:'cmp_b'}])};
    return {value:JSON.stringify({id:key.split('__')[1],client:{siteName:'예시'},lines:[]})};
  });
  assert.deepEqual(calls,['daham_commercial_index_v1','daham_commercial_v1__cmp_a','daham_commercial_v1__cmp_b']);
  assert.equal(list.length,2);
  assert.ok(list.every(x=>x.total===0));
});