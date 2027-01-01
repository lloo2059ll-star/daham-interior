const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const origin = 'https://daham-interior.com/';
const place = 'https://map.naver.com/p/entry/place/1109601211';
const records = html => Array.from(html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g), m => JSON.parse(m[1]));
const home = read('index.html');
const [business, site] = records(home);

test('the homepage joins the verified local business, channels, site and FAQ', () => {
  assert.ok(business['@type'].includes('HomeAndConstructionBusiness'));
  assert.ok(business['@type'].includes('Organization'));
  assert.equal(business.name, '다함 인테리어');
  assert.equal(business.hasMap, place);
  assert.equal(business.url, origin);
  assert.equal(business.address.addressLocality, '구미시');
  assert.ok(business.sameAs.includes('https://blog.naver.com/lloo0347ll'));
  assert.equal(site.publisher['@id'], origin + '#business');
  assert.equal(site.publisher['@id'], business['@id']);
  assert.equal(site['@id'], origin + '#website');
  for (const q of records(home).find(x => x['@type'] === 'FAQPage').mainEntity) {
    assert.ok(home.includes('<summary>' + q.name + '</summary><p>' + q.acceptedAnswer.text + '</p>'));
  }
});

test('all shared map controls open the public listing, with the correct initial slider caption', () => {
  const files = ['index.html','about.html','sns.html','story.html','portfolio.html','inquiry.html','portfolio-detail.html',
    ...fs.readdirSync(path.join(root, 'portfolio')).filter(p => p.endsWith('.html')).map(p => 'portfolio/' + p)];
  const firstScene = JSON.parse(read('website-redesign.js').match(/const scenes=(\[[^\n]*?\]);/)[1])[0];
  for (const file of files) {
    const html = read(file);
    assert.ok(!html.includes('map.naver.com/p/search/') && !html.includes('smartplace.naver.com/bizes/'), file);
    if (!html.includes('class="do-map-links"')) continue;
    assert.equal(html.split('href="' + place + '"').length - 1, 2, file);
    assert.ok(html.includes('alt="' + firstScene.title + ' 실제 시공 사진" class="do-photo" data-image="' + firstScene.key + '"'), file);
    assert.ok(html.includes('class="do-caption">' + firstScene.title + '</span>'), file);
  }
});

test('brand sections use individual canonical URLs and one shared business reference', () => {
  for (const file of ['about.html','sns.html','story.html']) {
    const meta = records(read(file));
    assert.equal(meta.length, 1);
    assert.equal(meta[0].url, origin + file);
    assert.equal(meta[0].about['@id'], business['@id']);
    assert.equal(meta[0].isPartOf['@id'], site['@id']);
    assert.ok(!meta[0].address);
  }
});

test('priority project cards link their specific public Naver post and their published imagery', () => {
  for (const [slug, id] of Object.entries({
    'prugio-castle-a-32': '224374166211', 'okgye-samgu-trinity-51': '224442968950',
    'okgye-epyeon-35': '224277201813', 'okgye-umilin': '224490508653',
  })) {
    const html = read('portfolio/' + slug + '.html');
    const entity = records(html).find(x => x['@type'] === 'WebPage');
    assert.equal(entity.publisher['@id'], business['@id']);
    assert.equal(entity.url, origin + 'portfolio/' + slug + '.html');
    assert.ok(html.includes('rel="canonical" href="' + entity.url + '"'));
    assert.ok(html.includes('property="og:url" content="' + entity.url + '"'));
    assert.equal(entity.relatedLink, 'https://blog.naver.com/lloo0347ll/' + id);
    assert.ok(html.includes('href="' + entity.relatedLink + '"'));
    assert.ok(html.includes('property="og:image" content="' + entity.image + '"'));
    assert.ok(html.includes('<title>' + entity.name + ' | 다함 인테리어</title>'));
    assert.ok(entity.spatialCoverage.name.endsWith(slug.startsWith('prugio') ? '송정동' : '옥계동'));
  }
});

test('the apartment guide pairs the two featured case cards with their own Naver articles', () => {
  const guide = read('gumi-apartment-interior.html');
  const cards = Array.from(guide.matchAll(/<article class="guide-project">([\s\S]*?)<\/article>/g), m => m[1]);
  for (const slug of ['prugio-castle-a-32', 'okgye-samgu-trinity-51']) {
    const path = 'portfolio/' + slug + '.html';
    const card = cards.find(html => html.includes('href="' + path + '"'));
    assert.ok(card, slug);
    const page = records(read(path)).find(record => record['@type'] === 'WebPage');
    const posts = Array.from(card.matchAll(/<a [^>]*href="(https:\/\/blog\.naver\.com\/[^"]+)"[^>]*>/g));
    assert.deepEqual(posts.map(match => match[1]), [page.relatedLink], slug);
    assert.match(posts[0][0], /rel="noopener noreferrer"/);
    assert.match(posts[0][0], /target="_blank"/);
  }
});

test('customers can find the office from the guide and return to the case list from the 51-pyeong page', () => {
  const guide = read('gumi-apartment-interior.html');
  const prepare = guide.match(/<section id="prepare"[\s\S]*?<\/section>/)[0];
  assert.ok(prepare.includes('href="' + place + '"'));
  assert.match(prepare, /사무실/);
  const consult = read('portfolio/okgye-samgu-trinity-51.html').match(/<section class="case-links" id="consult">[\s\S]*?<\/section>/)[0];
  assert.match(consult, /href="\.\.\/portfolio\.html">구미 인테리어 시공사례 전체 보기/);
  assert.ok(consult.includes('href="../construction-process.html#communication"'));
  assert.ok(consult.includes('href="../inquiry.html?source=website_project"'));
});
