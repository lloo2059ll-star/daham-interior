const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const htmlPages = fs.readdirSync(root).filter(name => name.endsWith('.html'));
const publicPages = new Set([
  'about.html',
  'construction-process.html',
  'story.html',
  'sns.html',
  'gumi-apartment-interior.html',
  'index.html',
  'inquiry.html',
  'interior-cost-duration.html',
  'login.html',
  'portfolio-detail.html',
  'portfolio.html',
  'privacy.html',
  'signup.html',
  'website.html'
]);

test('every internal page starts the shared auth guard from head', () => {
  for (const page of htmlPages.filter(name => !publicPages.has(name))) {
    const html = fs.readFileSync(path.join(root, page), 'utf8');
    const authPosition = html.indexOf('<script src="auth.js"></script>');
    const headEnd = html.toLowerCase().indexOf('</head>');
    assert.ok(authPosition >= 0, `${page} is missing auth.js`);
    assert.ok(authPosition < headEnd, `${page} loads auth.js after protected content can render`);
  }
});

test('only public website, authentication, and legal pages omit the ERP auth guard', () => {
  assert.deepEqual([...publicPages].sort(), [
    'about.html',
    'construction-process.html',
  'story.html',
  'sns.html',
  'gumi-apartment-interior.html',
    'index.html',
    'inquiry.html',
    'interior-cost-duration.html',
    'login.html',
    'portfolio-detail.html',
  'portfolio.html',
    'privacy.html',
    'signup.html',
    'website.html'
  ].sort());
  assert.match(fs.readFileSync(path.join(root, 'login.html'), 'utf8'), /DAHAM_AUTH\.login/);
  assert.match(fs.readFileSync(path.join(root, 'signup.html'), 'utf8'), /login\.html#signup/);
  const website = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.doesNotMatch(website, /<script src="auth\.js"><\/script>/);
  assert.doesNotMatch(website, /sync_data/);
});

test('construction process remains public and indexable without accessing ERP data', () => {
  const guide = fs.readFileSync(path.join(root, 'construction-process.html'), 'utf8');
  assert.doesNotMatch(guide, /auth\.js|DAHAM_AUTH|sync_data|material_meeting_catalog/i);
  assert.match(guide, /<meta name="robots" content="index,follow(?:,[^"]*)?">/);
  const url = 'https://daham-interior.com/construction-process.html';
  assert.ok(guide.includes(`<link rel="canonical" href="${url}">`));
  const sitemap = fs.readFileSync(path.join(root, 'sitemap.xml'), 'utf8');
  assert.equal(sitemap.split(`<loc>${url}</loc>`).length, 2);
  const robots = fs.readFileSync(path.join(root, 'robots.txt'), 'utf8');
  for (const [, restriction] of robots.matchAll(/^Disallow:\s*(\S+)/gmi)) {
    assert.ok(!'/construction-process.html'.startsWith(restriction), `robots.txt blocks the public guide: ${restriction}`);
  }
  assert.ok(publicPages.has('construction-process.html'));
  assert.ok(!publicPages.has('spec.html'));
});

test('tracked frontend contains no service-role or secret Supabase key', () => {
  const files = fs.readdirSync(root).filter(name => /\.(?:html|js|json)$/.test(name));
  for (const file of files) {
    const source = fs.readFileSync(path.join(root, file), 'utf8');
    assert.doesNotMatch(source, /service[_-]?role/i, `${file} contains a service-role marker`);
    assert.doesNotMatch(source, /sb_secret_/i, `${file} contains a secret Supabase key`);
  }
});

test('auth cleanup is scoped to auth storage keys', () => {
  const source = fs.readFileSync(path.join(root, 'auth.js'), 'utf8');
  const removals = [...source.matchAll(/localStorage\.removeItem\(([^)]+)\)/g)].map(match => match[1]);
  assert.deepEqual(removals, ['SESSION_KEY', 'PROFILE_KEY']);
  assert.doesNotMatch(source, /localStorage\.clear\s*\(/);
});
