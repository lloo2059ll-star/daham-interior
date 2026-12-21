const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { gzipSync } = require('node:zlib');
const { createHash } = require('node:crypto');

const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
const SCHED = 'daham_schedule_v1', EST = 'daham_detail_v2', SPEC = 'daham_spec_v1';
const meetingSource = read('material-meeting.js');
const revision = meetingSource.match(/const revision = '([a-f0-9]{64})'/)[1];
const catalog = '<html><body><script type="application/json" id="initial">{}</script></body></html>';
const compressed = gzipSync(catalog);
const parts = Array.from({ length: 46 }, (_, part) => ({ part,
  payload: compressed.subarray(Math.floor(part * compressed.length / 46), Math.floor((part + 1) * compressed.length / 46)).toString('base64')
}));
const schedules = ['a', 'b'].map(id => ({ id, estimateId: 'estimate-' + id,
  info: { name: '테스트 현장 ' + id }, tasks: [{ name: '도배', start: '2026-12-01', end: '2026-12-02' }] }));
const estimates = schedules.map(s => ({ id: s.estimateId, status: 'contracted', docNo: s.id }));
const selection = { row: { code: 'TEST-01', room: '거실', state: '확정', memo: '<메모>' },
  room: '거실', title: '테스트 벽지', detail: 'TEST-01 · 300×600', thumbnail: 'data:image/jpeg;base64,AAAA' };
const clone = value => JSON.parse(JSON.stringify(value));
const settle = () => new Promise(resolve => setImmediate(resolve));

// Execute the actual browser scripts, with only DOM, auth, storage and network replaced.
// Every ID comes from the real HTML; a missing/renamed hook fails instead of creating one.
function harness({ authorized = true, token = 'fresh-staff-jwt', stored, catalogFailure = false } = {}) {
  const elements = new Map(), listeners = new Map(), requests = [], writes = [], prints = [], storageReads = [];
  const storage = new Map(Object.entries(stored || { [SCHED]: JSON.stringify(schedules), [EST]: JSON.stringify(estimates) }));
  function element(id) {
    const handlers = {}, classes = new Set();
    return { id, value: '', innerHTML: '', textContent: '', style: {}, disabled: id === 'material-meeting-apply',
      classList: { add: c => classes.add(c), remove: c => classes.delete(c), toggle(c, on) { if (on) classes.add(c); else classes.delete(c); } },
      setAttribute() {}, addEventListener(name, fn) { handlers[name] = fn; },
      async fire(name, e = {}) { return handlers[name]?.call(this, e); },
      async click() { if (!this.disabled) return this.onclick ? this.onclick() : this.fire('click'); },
      showModal() { this.open = true; }, close() { this.open = false; },
      append(frame) { this.frame = frame; }, focus() {}
    };
  }
  for (const [, id] of read('spec.html').matchAll(/\bid="([^"]+)"/g)) elements.set(id, element(id));
  const get = id => elements.get(id);
  const document = { getElementById: get, body: { style: {} }, addEventListener() {}, createElement(tag) {
    assert.equal(tag, 'iframe');
    return { contentWindow: {}, remove() { get('material-meeting-dialog').frame = null; } };
  } };
  const sb = { from(table) {
    requests.push({ table });
    if (table === 'sync_data') return {
      select(columns) { assert.equal(columns, 'key,value,updated_at'); return { in(key, values) {
        assert.equal(key, 'key'); assert.deepEqual(Array.from(values), [SCHED, EST, SPEC]); return Promise.resolve({ data: [] });
      } }; },
      async upsert(value) { writes.push(clone(value)); return { error: null }; }
    };
    assert.equal(table, 'material_meeting_catalog');
    return { select(columns) { assert.equal(columns, 'part,payload'); return this; },
      eq(key, value) { assert.equal(key, 'revision'); assert.equal(value, revision); return this; },
      gte(key, value) { assert.equal(key, 'part'); this.start = value; return this; },
      lt(key, value) { assert.equal(key, 'part'); this.end = value; return this; },
      async order(key) { assert.equal(key, 'part'); return catalogFailure ? { error: Error('test failure') } : { data: parts.slice(this.start, this.end) }; }
    };
  } };
  const context = { console, document, URLSearchParams, location: { search: '' }, Blob, Response, DecompressionStream, TextDecoder, atob,
    setTimeout: () => 0, clearTimeout() {},
    // The private production catalog is deliberately not read. Validate the fixture bytes
    // and simulate its approved digest so the real decompression/assembly path executes.
    crypto: { subtle: { async digest(algorithm, bytes) {
      assert.equal(algorithm, 'SHA-256'); assert.equal(createHash('sha256').update(Buffer.from(bytes)).digest('hex'), createHash('sha256').update(catalog).digest('hex'));
      return Uint8Array.from(Buffer.from(revision, 'hex')).buffer;
    } } },
    localStorage: { getItem(key) { storageReads.push(key); return storage.get(key) || null; }, setItem(key, value) { storage.set(key, value); } },
    DAHAM_SPEC_AUTH: { config: { url: 'https://test.invalid', key: 'fake-publishable-key' }, token: 'expired-inline-jwt' },
    DAHAM_AUTH: { ready: Promise.resolve(authorized), getAccessToken: () => token,
      currentUser: () => ({ name: '테스트 직원' }) },
    supabase: { createClient(url, key, options) {
      assert.equal(url, 'https://test.invalid'); assert.equal(key, 'fake-publishable-key');
      assert.equal(options.global.headers.Authorization, 'Bearer fresh-staff-jwt');
      return sb;
    } },
    addEventListener(name, fn) { listeners.set(name, fn); },
    print() { listeners.get('beforeprint')?.(); prints.push(get('customer-preview-modal').innerHTML); }
  };
  context.window = context;
  vm.createContext(context);
  for (const file of ['active-sites.js', 'spec-domain.js', 'material-meeting.js', 'spec.js']) vm.runInContext(read(file), context, { filename: file });
  return { get, storage, storageReads, requests, writes, prints, context,
    async select(id) { get('site-select').value = id; await get('site-select').fire('change'); },
    async openMeeting() { await get('material-meeting-open').click(); return get('material-meeting-dialog').frame; }
  };
}

test('spec initialization does not read customer cache or contact Supabase without approved auth', async () => {
  for (const config of [{ authorized: false }, { token: '' }]) {
    const h = harness(config);
    await settle();
    assert.deepEqual(h.storageReads, []);
    assert.deepEqual(h.requests, []);
    assert.deepEqual(h.writes, []);
    assert.equal(h.get('material-meeting-open').onclick, undefined);
  }
});

test('material meeting applies only to the active site; save, reload and print retain the fields', async () => {
  const h = harness();
  await settle();
  assert.equal(await h.openMeeting(), undefined);
  assert.match(h.get('toast').textContent, /현장을 먼저 선택/);
  assert.equal(h.requests.filter(r => r.table === 'material_meeting_catalog').length, 0);
  await h.select('a');
  const frame = await h.openMeeting();
  assert.ok(frame);
  assert.match(frame.srcdoc, /테스트 현장 a/);
  assert.match(frame.srcdoc, /installMeetingExport/);
  assert.equal(h.get('material-meeting-apply').disabled, true);
  frame.contentWindow.getMaterialSelections = async () => [clone(selection)];
  frame.onload();
  assert.equal(h.get('material-meeting-apply').disabled, false);
  await h.get('material-meeting-apply').click();
  assert.equal(h.get('material-meeting-dialog').open, false);
  assert.match(h.get('save-state').textContent, /저장 필요/);
  assert.equal(h.writes.length, 0, 'apply must not save automatically');
  assert.match(h.get('customer-preview').innerHTML, /테스트 벽지/);
  await h.get('save-button').click();
  assert.equal(h.writes.length, 1);
  const local = JSON.parse(h.storage.get(SPEC));
  assert.equal(local[0].siteId, 'a');
  assert.equal(local[0].schedId, 'a');
  assert.deepEqual(local[0].meetingSelections, [selection]);
  assert.equal(h.writes[0].key, SPEC);
  assert.equal(h.writes[0].value, h.storage.get(SPEC));
  assert.equal(h.writes[0].updated_at, h.storage.get(SPEC + '_ts'));
  assert.match(h.get('save-state').textContent, /저장 완료/);
  const reload = harness({ stored: Object.fromEntries(h.storage) });
  await settle();
  await reload.select('a');
  const preview = reload.get('customer-preview').innerHTML;
  for (const field of ['거실', '확정', '테스트 벽지', 'TEST-01', '300×600', '&lt;메모&gt;', selection.thumbnail]) assert.ok(preview.includes(field), field);
  assert.ok(!preview.includes('<메모>'));
  await reload.get('preview-button').click();
  assert.equal(reload.get('customer-preview-modal').innerHTML, preview);
  await reload.get('print-button').click();
  assert.deepEqual(reload.prints, [preview]);
  const reopened = await reload.openMeeting();
  assert.match(reopened.srcdoc, /TEST-01/);
  await reload.get('material-meeting-cancel').click();
  await reload.select('b');
  assert.doesNotMatch(reload.get('customer-preview').innerHTML, /테스트 벽지/);
  assert.equal(reload.writes.length, 0);
});

test('catalog failure and cancelled or switched-site in-flight selections cannot be applied', async () => {
  const failed = harness({ catalogFailure: true });
  await settle(); await failed.select('a'); await failed.openMeeting();
  assert.equal(failed.get('material-meeting-apply').disabled, true);
  assert.match(failed.get('material-meeting-status').textContent, /카탈로그를 열 수 없습니다/);
  assert.equal(failed.writes.length, 0);
  const h = harness();
  await settle(); await h.select('a');
  const frame = await h.openMeeting();
  let finish;
  frame.contentWindow.getMaterialSelections = () => new Promise(resolve => { finish = resolve; });
  frame.onload();
  const applying = h.get('material-meeting-apply').click();
  await h.get('material-meeting-cancel').click(); await h.select('b');
  finish([clone(selection)]); await applying;
  assert.doesNotMatch(h.get('customer-preview').innerHTML, /테스트 벽지/);
  await h.select('a');
  assert.doesNotMatch(h.get('customer-preview').innerHTML, /테스트 벽지/);
  assert.equal(h.writes.length, 0);
});

test('print uses the customer document, and hides ERP editor and meeting dialog', () => {
  const css = read('spec.css'), meetingCss = read('material-meeting.css');
  assert.match(css, /@media print\s*\{[\s\S]*?@page\s*\{size:A4 portrait/);
  assert.match(css, /@media print\s*\{[\s\S]*?\.spec-shell,#preview-modal \.preview-modal-bar,\.toast\{display:none!important\}/);
  assert.match(css, /\.preview-modal\{display:block!important;position:static/);
  assert.match(css, /\.preview-modal \.a4-document\{[^}]*overflow:visible/);
  assert.match(meetingCss, /@media print\s*\{#material-meeting-dialog\{display:none!important\}/);
});

test('catalog access is limited to authenticated active employees by migration policy', () => {
  const sql = read('supabase/migrations/20261207055036_material_meeting_catalog.sql');
  assert.match(sql, /alter table public\.material_meeting_catalog enable row level security/i);
  assert.match(sql, /revoke all on public\.material_meeting_catalog from public, anon, authenticated/i);
  assert.match(sql, /grant select on public\.material_meeting_catalog to authenticated/i);
  assert.match(sql, /for select to authenticated using \(\(select private\.is_active_staff\(\)\)\)/i);
});

test('the installed catalog exporter maps selected rows to printable product data', async () => {
  const h = harness();
  await settle(); await h.select('a');
  const frame = await h.openMeeting();
  const exporter = frame.srcdoc.match(/<script>(\(function installMeetingExport\(\)[\s\S]*?\)\(\);)<\/script>/);
  assert.ok(exporter, 'catalog iframe must receive the actual exporter');
  const site = {}, save = {};
  const context = { window: frame.contentWindow, document: {
    getElementById: id => ({ site, save })[id], querySelectorAll: () => []
  }, rows: [{ code: 'A1', room: '거실', face: '벽', spot: '아트월', state: '확정', memo: '테스트', thumb: 'not-persisted' }],
  lookup: new Map([['A1', { brand: '테스트 브랜드', line: '라인', name: '아이보리', sku: 'SKU-1', size: '300×600', detail: '무광' }]]) };
  vm.runInNewContext(exporter[1], context);
  assert.equal(site.readOnly, true);
  assert.equal(save.hidden, true);
  const [result] = clone(await frame.contentWindow.getMaterialSelections());
  assert.equal(result.room, '거실 / 벽 / 아트월');
  assert.equal(result.title, '테스트 브랜드 라인 아이보리');
  assert.equal(result.detail, 'SKU-1 · 300×600 · 무광');
  assert.equal(result.row.state, '확정');
  assert.equal(result.row.memo, '테스트');
  assert.ok(!('thumb' in result.row));
  assert.equal(result.thumbnail, '');
  frame.onload(); await h.get('material-meeting-apply').click();
  assert.match(h.get('customer-preview').innerHTML, /테스트 브랜드 라인 아이보리/);
});
