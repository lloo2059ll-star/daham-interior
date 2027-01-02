const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const slugs = ['prugio-castle-a-32','imeun-kolon-35','bonggok-hyunjin-36','okgye-epyeon-35'];
const projects = require('../portfolio-static-domain.js');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const links = html => [...html.matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)];

test('estimate guide pairs actual 35-pyeong schedules with distinct scope questions', () => {
  const section = read('interior-cost-duration.html').match(/<section id="estimate-35">([\s\S]*?)<\/section>/);
  assert.ok(section, 'missing comparison of same-size estimates');
  const cards = [...section[1].matchAll(/<article>([\s\S]*?)<\/article>/g)];
  const cases = [
    ['okgye-epyeon-35', '3주', /아일랜드.*전기/],
    ['imeun-kolon-35', '4주', /수납장.*선반/],
    ['okgye-umilin', '5주', /욕조.*샤워.*철거/],
  ];
  assert.equal(cards.length, cases.length);
  cases.forEach(([slug, duration, scope], i) => {
    const card = cards[i][1];
    const file = 'portfolio/' + slug + '.html';
    assert.deepEqual(links(card).map(m => m[1]), [file]);
    assert.equal(projects.findProject(slug).area, '35평');
    assert.ok(read(file).split('</head>').pop().includes('공사 기간 ' + duration));
    assert.ok(card.includes(duration));
    assert.match(card.replace(/\s+/g, ' '), scope);
    assert.ok(card.includes('?'));
  });
});

test('the three 35-pyeong case pages lead to the matching estimate comparison', () => {
  const target = '../interior-cost-duration.html#estimate-35';
  const guide = read('interior-cost-duration.html');
  assert.equal(guide.split('id="estimate-35"').length, 2);
  for (const [slug, topic] of [
    ['okgye-epyeon-35', '주방'],
    ['imeun-kolon-35', '수납장'],
    ['okgye-umilin', '욕실'],
  ]) {
    const page = read('portfolio/' + slug + '.html');
    const anchors = links(page).filter(m => m[1] === target);
    assert.equal(anchors.length, 1, slug);
    assert.ok(anchors[0][2].includes(topic) && anchors[0][2].includes('견적'), slug);
    assert.ok(page.indexOf(target) > page.indexOf('</h1>'));
    assert.ok(page.indexOf(target) < page.indexOf(slug === 'okgye-umilin' ? 'class="case-actions"' : 'id="project-photos"'));
  }
});

test('homepage exposes the owner-selected five case links before JavaScript loads', () => {
  const section = read('index.html').match(/<nav\b[^>]*class="local-project-links"[^>]*>([\s\S]*?)<\/nav>/);
  assert.ok(section, 'static project navigation missing');
  const items = links(section[1]);
  assert.equal(items.length, 5);
  for (const slug of ['okgye-samgu-trinity-51','prugio-castle-a-32','geochang-prugio-34','okgye-epyeon-35','imeun-kolon-35']) {
    const item = items.find(m => m[1] === `portfolio/${slug}.html`);
    assert.ok(item, `missing ${slug}`);
    assert.ok(fs.existsSync(path.join(root, item[1])));
    assert.ok(item[2].includes(projects.findProject(slug).title));
  }
});

for (const slug of slugs) {
  test(`${slug} links to all other priority cases with correct titles`, () => {
    const html = read(`portfolio/${slug}.html`);
    const section = html.match(/<section\b[^>]*class="related-projects"[^>]*>([\s\S]*?)<\/section>/);
    assert.ok(section, 'related cases missing');
    const items = links(section[1]);
    assert.equal(items.length, 3);
    assert.equal(new Set(items.map(m => m[1])).size, 3);
    for (const target of slugs.filter(s => s !== slug)) {
      const item = items.find(m => m[1] === `${target}.html`);
      assert.ok(item);
      assert.ok(item[2].includes(projects.findProject(target).title));
      assert.ok(fs.existsSync(path.resolve(root, 'portfolio', item[1])));
    }
  });
}

test('confirmed blog posts connect to matching project pages without invented post URLs', () => {
  for (const [slug,post] of [['prugio-castle-a-32','224374166211'],['imeun-kolon-35','224357157310']]) {
    const item = links(read(`portfolio/${slug}.html`)).find(m => m[1] === `https://blog.naver.com/lloo0347ll/${post}`);
    assert.ok(item, `missing confirmed blog post for ${slug}`);
    assert.match(item[0], /rel="noopener noreferrer"/);
  }
});

test('highest-traffic case pages expose breadcrumbs and attributable inquiry paths', () => {
  for (const slug of ['bonggok-hyunjin-36', 'prugio-castle-a-32']) {
    const html = read(`portfolio/${slug}.html`);
    assert.match(html, /<nav\b[^>]*class="breadcrumb"[^>]*>/);
    const schemas = [...html.matchAll(/<script\b[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)]
      .map(match => JSON.parse(match[1]));
    assert.ok(schemas.some(schema => schema['@type'] === 'BreadcrumbList'), `structured breadcrumb missing for ${slug}`);
    assert.ok(
      html.includes(`href="../inquiry.html?source=portfolio_${slug}"`),
      `attributable inquiry link missing for ${slug}`
    );
  }
});

test('portfolio landing page turns case browsing into an attributable consultation path', () => {
  const html = read('portfolio.html');
  const intro = html.match(/<div\b[^>]*class="portfolio-intro"[^>]*>([\s\S]*?)<\/div><div class="do-grid">/);
  assert.ok(intro, 'portfolio consultation guide missing');
  assert.match(intro[1], /구미[^<]*아파트[^<]*(?:인테리어|리모델링)/);
  assert.match(intro[1], /시공 사례/);

  const inquiry = links(intro[1]).find(link => link[1] === '/inquiry.html?source=website_portfolio');
  assert.ok(inquiry, 'attributable portfolio consultation link missing');
  assert.match(inquiry[0], /data-open-inquiry/);
  assert.match(inquiry[2], /견적|상담/);
});


test('priority case narratives remain visible before the photo gallery', () => {
  for (const slug of slugs) {
    const html = read(`portfolio/${slug}.html`);
    const context = html.match(/<div class="do-case-context">([\s\S]*?)<\/div>\s*<div class="do-detail-images"(?: id="project-photos")?>/);
    assert.ok(context, `visible case context missing before gallery: ${slug}`);
    assert.doesNotMatch(context[1], /<details|hidden/);
    assert.ok((context[1].match(/<p>/g) || []).length >= 4, `case explanation missing: ${slug}`);
    assert.match(context[1], /class="breadcrumb"/);
  }
});

test('homepage restores crawlable links to the existing preparation guides', () => {
  const html = read('index.html');
  for (const target of ['gumi-apartment-interior.html', 'interior-cost-duration.html']) {
    assert.ok(links(html).some(a => a[1] === target), `orphaned guide: ${target}`);
  }
});

test('35-pyeong comparisons lead from the visible story to the relevant room', () => {
  for (const [slug, feature, target, room] of [
    ['okgye-epyeon-35', '아일랜드', 'okgye-umilin', 'kitchen'],
    ['imeun-kolon-35', '오픈 선반', 'okgye-umilin', 'bedroom'],
  ]) {
    const html = read(`portfolio/${slug}.html`);
    const intro = html.split('<div class="do-case-context">')[1].split(/<div class="do-detail-images"(?: id="project-photos")?>/)[0];
    assert.ok(intro.includes(feature), slug);
    const link = links(intro).find(m => m[1] === `${target}.html#${room}`);
    assert.ok(link, slug);
    assert.match(link[2], /우미린 35평/);
    const other = read(`portfolio/${target}.html`);
    assert.ok(other.includes(`id="${room}"`));
    assert.ok(other.includes('공사 기간 5주'));
  }
});

test('four-week apartment cases compare the kitchen layouts before the gallery', () => {
  const cases = [
    ['bonggok-hyunjin-36', '38평', 'ㄱ자', 'kitchen.webp'],
    ['prugio-castle-a-32', '32평', '아일랜드', 'kitchen-overview.webp'],
  ];
  for (const [i, [slug, area, layout, photo]] of cases.entries()) {
    const [target, otherArea, otherLayout] = cases[1 - i];
    const html = read(`portfolio/${slug}.html`);
    const [header, gallery] = html.split(/<div class="do-detail-images"(?: id="project-photos")?>/);
    const intro = header.split('<div class="do-case-context">')[1];
    assert.ok(header.includes('공사 기간 4주') && header.includes(area));
    assert.equal(html.split('id="kitchen-layout"').length, 2);
    assert.ok(intro.includes('id="kitchen-layout"') && intro.includes(layout));
    assert.ok(gallery.includes(`/${slug}/${photo}`));
    const comparison = links(intro).find(link => link[1] === `${target}.html#kitchen-layout`);
    assert.ok(comparison && comparison[2].includes(otherArea) && comparison[2].includes(otherLayout));
    assert.ok(links(intro).some(link => link[1] === '../gumi-apartment-interior.html#compare'));
  }
});

test('full-photo links jump to the current project gallery without a legacy redirect', () => {
  const cases = [
    'bonggok-hyunjin-36', 'daegu-sangin-hwasung', 'geochang-prugio-34', 'imeun-kolon-35',
    'okgye-epyeon-35', 'prugio-castle-a-32', 'songjeong-dongyang-42', 'songjeong-house-23',
  ];
  for (const slug of cases) {
    const html = read(`portfolio/${slug}.html`);
    const photos = links(html).filter(m => m[2].trim() === '전체 시공 사진 보기');
    assert.deepEqual(photos.map(m => m[1]), ['#project-photos'], slug);
    assert.equal(html.split('id="project-photos"').length, 2, slug);
    assert.match(html, /<div class="do-detail-images" id="project-photos">\s*<button class="do-gallery-photo"/, slug);
    assert.ok(!html.includes(`portfolio-detail.html?project=${slug}`), slug);
  }
});

test('Gumi kitchen and bathroom comparisons connect the two four-week projects before the gallery', () => {
  const cases = ['gangbyeon-kolon-34', 'samgu-trinity-36'];
  for (const [i, slug] of cases.entries()) {
    const html = read('portfolio/' + slug + '.html');
    const intro = html.match(/<div class="do-case-context" id="kitchen-bath">([\s\S]*?)<\/div>\s*<div class="do-detail-images">/);
    assert.ok(intro, slug);
    assert.equal(html.split('id="kitchen-bath"').length, 2);
    assert.ok(intro[1].includes(i === 0 ? 'ㄱ자' : 'ㄷ자'));
    assert.match(intro[1], /유리 칸막이/);
    assert.ok(html.includes('공사 기간 4주'));
    const destinations = links(intro[1]).map(m => m[1]);
    assert.ok(destinations.includes(cases[1-i] + '.html#kitchen-bath'));
    assert.ok(destinations.includes('../gumi-apartment-interior.html#compare'));
    for (const photo of ['kitchen.webp', 'bathroom.webp']) {
      assert.ok(projects.findProject(slug).photos.includes('portfolio-assets/projects/' + slug + '/' + photo));
    }
  }
});

test('Gumi guide compares five 34-pyeong projects and keeps table, cards and photo sources aligned', () => {
  const guide = read('gumi-apartment-interior.html');
  const rows = [...guide.matchAll(/<tr><th scope="row"><a href="portfolio\/([^"]+)\.html">([^<]+)<\/a><\/th><td>(\d+)주<\/td>/g)];
  const cards = [...guide.matchAll(/<article class="guide-project"><a href="portfolio\/([^"]+)\.html">([\s\S]*?)<\/article>/g)];
  const slugs = rows.map(row => row[1]);
  assert.deepEqual(slugs, projects.listProjects().map(p => p.slug).filter(slug => slugs.includes(slug)));
  assert.equal(new Set(slugs).size, 12);
  assert.deepEqual(cards.map(card => card[1]), slugs);
  assert.ok(guide.includes('시공사례 12건') && !guide.includes('9곳'));
  const sameArea = rows.filter(row => row[2].includes('34평'));
  assert.equal(sameArea.length, 5);
  assert.equal(new Set(sameArea.map(row => row[2])).size, 5);
  for (const [, slug, label, weeks] of sameArea) {
    const card = cards.find(c => c[1] === slug)[2];
    const detail = read('portfolio/' + slug + '.html');
    assert.ok(detail.includes('공사 기간 ' + weeks + '주'), slug);
    assert.ok(card.includes('<h3>' + label + '</h3>') && card.includes('실제 공사 기간 ' + weeks + '주'), slug);
    const photo = card.match(/<img src="([^"]+)"/)[1];
    assert.ok(photo.startsWith('portfolio-assets/projects/' + slug + '/') && fs.existsSync(path.join(root,photo)), slug);
  }
});

test('Songjeong cases compare the sink and worktop layout before the gallery and link both ways', () => {
  const cases = ['songjeong-samwoo-32', 'songjeong-dongyang-42'];
  for (const [i, slug] of cases.entries()) {
    const html = read('portfolio/' + slug + '.html');
    const intro = html.match(/<div class="do-case-context" id="kitchen-layout">([\s\S]*?)<\/div>\s*<div class="do-detail-images"/);
    assert.ok(intro, slug);
    assert.equal((intro[1].match(/<h2>/g) || []).length, 2);
    assert.match(intro[1], /싱크볼/);
    assert.match(intro[1], i === 0 ? /가스레인지/ : /하부 조명/);
    const destinations = links(intro[1]).map(m => m[1]);
    assert.ok(destinations.includes(cases[1-i] + '.html#kitchen-layout'));
    assert.ok(destinations.includes('../gumi-apartment-interior.html#compare'));
    for (const photo of ['kitchen.webp', i === 0 ? 'dining.webp' : 'kitchen-close.webp']) {
      assert.ok(html.includes('/' + slug + '/' + photo + '"'));
    }
  }
});

test('portfolio offers static scope, room and estimate paths with verified Okgye durations', () => {
  const intro = read('portfolio.html').split('<div class="portfolio-intro">')[1].split('<div class="do-grid">')[0];
  const nav = intro.match(/<nav class="portfolio-guides"[^>]*>([\s\S]*?)<\/nav>/);
  assert.ok(nav, 'comparison navigation missing above the project grid');
  const paths = links(nav[1]).map(m => m[1]);
  assert.deepEqual(paths, [
    'gumi-apartment-interior.html#compare',
    'gumi-apartment-interior.html#rooms',
    'interior-cost-duration.html'
  ]);
  for (const href of paths) {
    const [file, section] = href.split('#');
    const target = read(file);
    if (section) assert.ok(target.includes('id="' + section + '"'), href);
  }
  for (const [slug, name, weeks] of [['okgye-epyeon-35', 'e편한세상', 3], ['okgye-umilin', '우미린', 5]]) {
    const project = read('portfolio/' + slug + '.html');
    assert.ok(project.includes(name) && project.includes('공사 기간 ' + weeks + '주'), slug);
    assert.ok(intro.includes(name + ' ' + weeks + '주'), slug);
  }
});

test('legacy portfolio fallback shares the current list canonical and ordered static cards', () => {
  const legacy = read('portfolio-detail.html');
  const current = read('portfolio.html');
  const canonical = '<link rel="canonical" href="https://daham-interior.com/portfolio.html">';
  const grid = html => html.match(/<div class="do-grid">([\s\S]*?)<\/div>/)[1];
  for (const page of [legacy, current]) {
    assert.deepEqual(page.match(/<link\b[^>]*rel="canonical"[^>]*>/g), [canonical]);
    assert.deepEqual(links(grid(page)).map(m => m[1]), projects.listProjects().map(p => 'portfolio/' + p.slug + '.html'));
  }
  assert.equal(grid(legacy), grid(current));
  assert.ok(!read('sitemap.xml').includes('portfolio-detail.html'));
});

test('legacy project bookmarks still open the requested case and unknown keys stay on the list', () => {
  const vm = require('node:vm');
  const page = read('portfolio-detail.html');
  assert.match(page, /data-initial-screen="portfolio"/);
  assert.match(page, /<script defer src="\/portfolio-static-domain\.js">[\s\S]*<script defer src="\/website-redesign-legacy\.js">/);
  const script = new vm.Script(read('website-redesign-legacy.js'));
  function destinations(search) {
    const calls = [];
    const location = { search, replace: href => calls.push(href) };
    script.runInNewContext({ window: { DAHAM_PORTFOLIO_STATIC: projects }, location, URLSearchParams });
    return calls;
  }
  for (const {slug} of projects.listProjects()) {
    assert.deepEqual(destinations('?project=' + slug), ['/portfolio/' + slug + '.html']);
  }
  for (const search of ['', '?project=', '?project=unknown-case']) assert.deepEqual(destinations(search), []);
});

test('commercial cases show distinct layouts before photos and connect to the matching duration table', () => {
  const table = read('interior-cost-duration.html').match(/<tbody>([\s\S]*?)<\/tbody>/)[1];
  for (const [slug, other, detail] of [
    ['indong-restaurant-50', 'sinpyeong-salon-40', /테이블[\s\S]*통로[\s\S]*카운터/],
    ['sinpyeong-salon-40', 'indong-restaurant-50', /거울[\s\S]*선반[\s\S]*샴푸/],
  ]) {
    const page = read('portfolio/' + slug + '.html');
    const start = page.indexOf('<div class="do-case-context" id="shop-layout">');
    const end = page.indexOf('<div class="do-detail-images">');
    assert.ok(start > page.indexOf('</h1>') && start < end, slug);
    const context = page.slice(start, end);
    assert.match(context, detail);
    assert.equal(context.match(/<section><h2>/g).length, 2);
    assert.deepEqual(links(context).map(m => m[1]), [other + '.html#shop-layout', '../interior-cost-duration.html']);
    assert.ok(links(table).some(m => m[1] === 'portfolio/' + slug + '.html'));
  }
});

test('house and apartment kitchen comparisons lead to the matching photos and room guide', () => {
  const cases = [
    ['songjeong-house-23', /소파[\s\S]*싱크볼[\s\S]*냉장고/, 'prugio-castle-a-32.html#kitchen-layout'],
    ['daegu-sangin-hwasung', /창 아래[\s\S]*조리대[\s\S]*복도/, 'sagok-epyeon-33.html#kitchen'],
  ];
  for (const [slug, description, comparison] of cases) {
    const page = read('portfolio/' + slug + '.html');
    const start = page.indexOf('<div class="do-case-context" id="kitchen-layout">');
    const photos = page.indexOf('<div class="do-detail-images" id="project-photos">');
    assert.ok(start > page.indexOf('</h1>') && start < photos, slug);
    const section = page.slice(start, photos);
    assert.match(section, description);
    const targets = links(section).map(link => link[1]);
    assert.deepEqual(targets, [comparison, '../gumi-apartment-interior.html#rooms']);
    for (const target of targets) {
      const [file, id] = target.split('#');
      assert.equal(read(path.join('portfolio', file)).split('id="' + id + '"').length, 2);
    }
  }
});
