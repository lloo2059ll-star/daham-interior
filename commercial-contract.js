// One active handoff per staff member and tab. Never consume the apartment import key.
(function (root) {
  'use strict';
  const expired = '상가 견적 연결이 만료되었습니다. 견적서에서 계약서 작성을 다시 눌러 주세요.';
  const invalid = '견적 항목과 합계가 일치하지 않습니다. 수량과 단가를 확인해 주세요.';
  const money = n => Number.isSafeInteger(n) && n >= 0 && n % 100 === 0;
  const rounded = n => Math.round(n / 100) * 100;
  const percent = n => Number.isFinite(n) && n >= 0 && n <= 100;
  const key = user => 'daham-commercial-contract-v1:' + user;
  const text = s => String(s ?? '').trim().slice(0, 250);
  async function account() {
    const auth = root.DAHAM_AUTH;
    if (!auth || !await auth.ready) throw Error('ERP에 로그인해 주세요.');
    const user = auth.currentUser();
    if (!user?.id || !user.isActive) throw Error('승인된 직원 계정으로 로그인해 주세요.');
    return user.id;
  }
  function validate(data) {
    const {kind, id, revision, client, sections, base, management, profit = 0, rate, vatRate, tax, total} = data;
    if (!['legacy','current'].includes(kind) || typeof id !== 'string' || !/^[\w-]{1,128}$/.test(id) ||
        !revision || !client || !Array.isArray(sections) || !sections.length || sections.length > 30 ||
        sections.some(s => !s || !text(s.name) || !money(s.total) || !s.total) ||
        new Set(sections.map(s => text(s.name))).size !== sections.length ||
        ![base, management, profit, tax, total].every(money) || !percent(rate) || !percent(vatRate) ||
        (kind === 'current' && (profit !== 0 || vatRate !== 10)) ||
        sections.reduce((sum, s) => sum + s.total, 0) !== base ||
        rounded(base * rate / 100) !== management ||
        rounded((base + management + profit) * vatRate / 100) !== tax ||
        base + management + profit + tax !== total) throw Error(invalid);
    if (client.workStart && client.workEnd && client.workStart > client.workEnd) {
      throw Error('준공일이 착공일보다 빠릅니다. 공사 기간을 확인해 주세요.');
    }
    return {
      kind, id, revision, name: text(data.name), base, management, profit, rate, vatRate, tax, total,
      sections: sections.map(s => ({name:text(s.name), total:s.total})),
      client: Object.fromEntries(['name','address','phone','workStart','workEnd','moveIn'].map(k => [k,text(client[k])]))
    };
  }
  async function launch(data) {
    const user = await account();
    const quote = validate(data);
    const ref = root.crypto.randomUUID();
    try {
      root.sessionStorage.setItem(key(user), JSON.stringify({user, ref, created:Date.now(), quote}));
    } catch {
      throw Error('이 탭에 견적을 보관할 수 없습니다. 브라우저 저장 공간을 확인해 주세요.');
    }
    root.location.assign('contract.html?from=commercial&ref=' + encodeURIComponent(ref));
  }
  async function read() {
    const user = await account();
    const ref = new URLSearchParams(root.location.search).get('ref');
    let record;
    try { record = JSON.parse(root.sessionStorage.getItem(key(user))); } catch { throw Error(expired); }
    if (!ref || record?.ref !== ref || record.user !== user || !Number.isFinite(record.created) ||
        Date.now() - record.created > 12 * 3600000 || !record.quote) throw Error(expired);
    return validate(record.quote);
  }
  root.DahamCommercialContract = Object.freeze({launch, read});
})(window);
