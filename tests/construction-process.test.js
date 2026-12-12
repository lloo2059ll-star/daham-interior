const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
const guide = read('construction-process.html');

test('construction process is crawlable with working local links and one canonical URL', () => {
  const url = 'https://daham-interior.com/construction-process.html';
  assert.ok(guide.includes('<link rel="canonical" href="' + url + '">'));
  assert.equal(read('sitemap.xml').split('<loc>' + url + '</loc>').length, 2);
  for (const [, id] of guide.matchAll(/href="#([^"]+)"/g)) {
    assert.equal(guide.split('id="' + id + '"').length, 2, id);
  }
  for (const [, target] of guide.matchAll(/(?:href|src)="([^"?#:]+)(?:[?#][^"]*)?"/g)) {
    assert.ok(fs.existsSync(path.join(__dirname, '..', target)), target);
  }
  assert.ok(guide.includes('id="communication"') && guide.includes('현장별 카카오톡 단체방'));
  assert.ok(guide.includes('가상 대화') && guide.includes('준공확인서 겸 하자보증서'));
  assert.equal((guide.match(/<details>/g) || []).length, 4);
});

test('payment examples show four stages and match the published sample total', () => {
  const rows = [...guide.matchAll(/<th scope="row">([^<]+)<\/th><td>[^<]+<\/td><td>(\d+)%<\/td><td>([\d,]+)만 원<\/td>/g)];
  assert.deepEqual(rows.map(r => r[1]), ['계약금','착공금','중도금','잔금']);
  assert.deepEqual(rows.map(r => +r[2]), [10, 30, 40, 20]);
  const total = Number(guide.match(/총 공사대금이 ([\d,]+)만 원/)[1].replaceAll(',', ''));
  for (const row of rows) assert.equal(Number(row[3].replaceAll(',', '')), total * Number(row[2]) / 100);
  assert.ok(guide.includes('각 현장에서 합의한 계약서'));
});

test('menus and both referral options are present on shared forms, using the existing message field', () => {
  for (const dir of ['.', 'portfolio']) {
    for (const file of fs.readdirSync(path.join(__dirname,'..',dir)).filter(f => f.endsWith('.html'))) {
      const html = read(path.join(dir,file));
      if (!html.includes('class="do-menu"')) continue;
      assert.ok(html.includes('href="/construction-process.html"'), file);
      if (!html.includes('name="referral"')) continue;
      for (const referral of ['AI 추천', '네이버 플레이스']) assert.ok(html.includes('value="' + referral + '"'), file);
    }
  }
  for (const file of ['index.html','gumi-apartment-interior.html','interior-cost-duration.html']) {
    assert.match(read(file), /href="construction-process.html#(communication|payments)"/);
  }
  for (const referral of ['AI 추천', '네이버 플레이스']) {
    const data = require('../website-redesign-inquiry.js').buildPayload(require('../website-public-domain.js'),
      {name:'테스트',phone:'01012345678',referral,privacyConsent:true});
    assert.ok(data.message.includes(referral));
    assert.equal('referral' in data, false);
  }
});
