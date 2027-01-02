const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('homepage search snippet leads with the local service and shows real portfolio scope', () => {
  const homepage = read('index.html');
  assert.match(homepage, /<title>구미 인테리어·아파트 리모델링 시공사례 \| 다함 인테리어<\/title>/);
  assert.match(homepage, /<meta name="description" content="[^"]*실제 시공사례[^"]*51평[^"]*32평[^"]*거실·주방·욕실[^"]*상담[^"]*">/);
});

test('high-impression pages use specific search titles and matching descriptions', () => {
  const prugio = read('portfolio/prugio-castle-a-32.html');
  assert.match(prugio, /<title>구미 송정동 푸르지오캐슬 A단지 32평 리모델링 시공사례 \| 다함 인테리어<\/title>/);
  assert.match(prugio, /<meta name="description" content="[^"]*거실·주방·욕실[^"]*공사 기간 4주[^"]*">/);

  const guide = read('gumi-apartment-interior.html');
  assert.match(guide, /<title>구미 아파트 인테리어 공사범위·32~51평 시공사례 \| 다함 인테리어<\/title>/);
  assert.match(guide, /<meta name="description" content="[^"]*공사 범위[^"]*32~51평[^"]*">/);
});

test('high-impression Samgu 51 case leads with its renovation type and verified design details', () => {
  const samgu = read('portfolio/okgye-samgu-trinity-51.html');
  assert.match(samgu, /<title>구미 옥계 삼구트리니엔 51평 리모델링 시공사례 \| 다함 인테리어<\/title>/);
  assert.match(samgu, /<meta name="description" content="[^"]*곡선[^"]*간접조명[^"]*거실·주방·욕실[^"]*공사 기간 6주[^"]*">/);
  assert.match(samgu, /<meta property="og:title" content="구미 옥계 삼구트리니엔 51평 리모델링 시공사례">/);
  assert.match(samgu, /<meta property="og:description" content="[^"]*곡선[^"]*간접조명[^"]*공사 기간 6주[^"]*">/);
});

test('Samgu 51 keeps a home breadcrumb and both updated pages have current sitemap dates', () => {
  const samgu = read('portfolio/okgye-samgu-trinity-51.html');
  assert.ok(samgu.includes('<a href="../">홈</a>'));
  const sitemap = read('sitemap.xml');
  for (const file of ['portfolio/okgye-samgu-trinity-51.html', 'gumi-apartment-interior.html']) {
    const entry = sitemap.split('<url>').find(row => row.includes('<loc>https://daham-interior.com/' + file + '</loc>'));
    assert.ok(entry, file);
    const date = entry.match(/<lastmod>([0-9]{4}-[0-9]{2}-[0-9]{2})<\/lastmod>/);
    assert.ok(date && date[1] >= '2027-01-02', file);
    assert.equal(new Date(date[1]).toISOString().slice(0, 10), date[1]);
  }
});

// The guide must provide static, accessible routes to the expanded verified cases.
test('apartment comparison guide connects real cases and comparison anchors without JavaScript', () => {
  const guide = read('gumi-apartment-interior.html');
  for (const slug of ['prugio-castle-a-32','sandong-ssangyong-34','imeun-kolon-35','okgye-epyeon-35','bonggok-hyunjin-36','okgye-samgu-trinity-51']) {
    assert.ok(guide.includes('href="portfolio/' + slug + '.html"'), slug);
  }
  for (const anchor of ['compare','cases','prepare']) {
    assert.ok(guide.includes('href="#' + anchor + '"'));
    assert.ok(guide.includes('id="' + anchor + '"'));
  }
  for (const img of guide.matchAll(/<img\b[^>]*>/g)) {
    assert.match(img[0], /alt="[^"]+"/);
    assert.match(img[0], /width="[0-9]+"/);
    assert.match(img[0], /height="[0-9]+"/);
    assert.match(img[0], /loading="lazy"/);
  }
});

test('story, directions and social pages describe their own content in search and sharing previews', () => {
  const seen = new Set();
  for (const [file, topic] of [
    ['story.html', /동선.*수납/],
    ['about.html', /구미시.*지도/],
    ['sns.html', /인스타그램.*블로그/],
  ]) {
    const html = read(file);
    const description = html.match(/<meta name="description" content="([^"]+)">/)?.[1];
    assert.match(description, topic, file);
    assert.ok(!seen.has(description), file);
    seen.add(description);
    assert.ok(html.includes(`<meta property="og:description" content="${description}">`), file);
  }
});

test('portfolio overview describes its real local project collection in search and social previews', () => {
  const portfolio = read('portfolio.html');
  const title = portfolio.match(/<title>([^<]+)<\/title>/)?.[1];
  const description = portfolio.match(/<meta name="description" content="([^"]+)">/)?.[1];
  assert.match(title, /구미 아파트 인테리어·리모델링 시공 포트폴리오.*다함 인테리어/);
  assert.match(description, /구미.*삼구트리니엔 51평.*푸르지오캐슬 A단지 32평.*공사 기간/);
  assert.ok(portfolio.includes(`<meta property="og:title" content="${title}">`));
  assert.ok(portfolio.includes(`<meta property="og:description" content="${description}">`));
  const sitemap = read('sitemap.xml');
  const entry = sitemap.split('<url>').find(row => row.includes('<loc>https://daham-interior.com/portfolio.html</loc>'));
  assert.match(entry, /<lastmod>2027-01-02<\/lastmod>/);
});
