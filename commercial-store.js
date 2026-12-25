// Staff-only commercial estimates. Catalog and quotes stay in sync_data, never in the static site.
(function (global) {
  'use strict';
  const seedKey = 'daham_commercial_catalog_30_v1';
  const settingsKey = 'daham_settings_v1';
  const quotePrefix = 'daham-commercial-v2:';
  const expectedDigest = 'd478a0224cf3a3025f9d27cf96d7b7c5f64a0a0fc838eb20a9c37adca362a298';
  const isPrice = v => Number.isSafeInteger(v) && v >= 0 && v <= 1000000000;
  const quoteKey = id => {
    if (typeof id !== 'string' || !/^[a-zA-Z0-9-]{8,64}$/.test(id)) throw Error('견적 번호를 확인하세요.');
    return quotePrefix + id;
  };
  async function unpack(value) {
    if (!value || !global.crypto?.subtle || !global.DecompressionStream) throw Error('최신 브라우저에서 상가 단가표를 다시 열어 주세요.');
    const bytes = new TextEncoder().encode(value);
    const digest = await global.crypto.subtle.digest('SHA-256', bytes);
    const hash = Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, '0')).join('');
    if (hash !== expectedDigest) throw Error('단가표 버전이 다릅니다. 새로고침해 주세요.');
    const compressed = Uint8Array.from(atob(value), c => c.charCodeAt(0));
    const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip'));
    const data = await new Response(stream).json();
    if (data.version !== 1 || data.catalog.length !== 303 || new Set(data.catalog.map(x => x.trade)).size !== 30) throw Error('단가표의 공정 또는 항목 수를 확인하세요.');
    return data;
  }

  // Only price fields from the manager-controlled setting are applied to new quotes.
  function rateChanges(baseCatalog, rates) {
    if (!Array.isArray(rates) || rates.length !== baseCatalog.length) throw Error('기본단가 항목을 확인하세요.');
    const entries = new Map(rates.map(row => [row.id, row]));
    const overrides = {};
    for (const item of baseCatalog) {
      const v = entries.get(item.id);
      if (!v || !isPrice(v.labor) || !isPrice(v.material) ||
          (item.alt && (!Array.isArray(v.alt) || v.alt.length !== 2 || !v.alt.every(isPrice)))) {
        throw Error(item.name + ' 단가를 확인하세요.');
      }
      if (v.labor !== item.labor || v.material !== item.material || item.alt && item.alt.some((n,i) => v.alt[i] !== n)) {
        overrides[item.id] = {labor:v.labor, material:v.material, ...(item.alt ? {alt:v.alt.slice()} : {})};
      }
    }
    return overrides;
  }

  async function connect() {
    const auth = global.DAHAM_AUTH;
    if (!auth || !await auth.ready) throw Error('ERP에 로그인해 주세요.');
    const user = auth.currentUser();
    if (!user?.id || !user.isActive) throw Error('승인된 직원 계정으로 로그인해 주세요.');
    if (!global.supabase) throw Error('ERP 연결에 실패했습니다. 새로고침해 주세요.');
    const config = auth.getSupabaseConfig();
    const canManage = user.role === 'owner' || user.role === 'admin';
    function table() {
      const token = auth.getAccessToken();
      if (!token || auth.currentUser()?.id !== user.id) throw Error('로그인 정보가 변경되었습니다. 다시 로그인해 주세요.');
      return global.supabase.createClient(config.url, config.key, {
        global:{headers:{Authorization:'Bearer ' + token}},
        auth:{persistSession:false, autoRefreshToken:false, detectSessionInUrl:false}
      }).from('sync_data');
    }
    async function read(key) {
      const {error,data} = await table().select('value,updated_at').eq('key',key).maybeSingle();
      if (error) throw Error('ERP 자료를 불러오지 못했습니다. 로그인과 연결 상태를 확인하세요.');
      return data;
    }
    async function write(key, value, previous) {
      const stamp = new Date(Math.max(Date.now(), (Date.parse(previous) || 0) + 1)).toISOString();
      const fields = {value:JSON.stringify(value),updated_at:stamp};
      const mutation = previous
        ? table().update(fields).eq('key',key).eq('updated_at',previous)
        : table().insert({key,...fields});
      const {data,error} = await mutation.select('updated_at').maybeSingle();
      if (error?.code === '23505' || (!error && !data?.updated_at)) {
        const conflict = Error('다른 곳에서 변경된 내용이 있습니다. 최신 내용을 다시 불러오세요.');
        conflict.conflict = true;
        throw conflict;
      }
      if (error) throw Error('ERP에 저장하지 못했습니다. 로그인과 연결 상태를 확인하세요.');
      return data.updated_at;
    }

    const [seed, setting] = await Promise.all([read(seedKey),read(settingsKey)]);
    if (!seed) throw Error('상가 단가표에 접근할 수 없습니다. 직원 권한을 확인하세요.');
    const {catalog:baseCatalog, quick} = await unpack(seed.value);
    const preferences = setting ? JSON.parse(setting.value) : {};
    const custom = preferences.commercialTradeRatesV2 || {};
    const effective = baseCatalog.map(item => ({...item,...custom[item.id]}));
    const valid = rateChanges(baseCatalog,effective);
    const catalog = baseCatalog.map(item => ({...item,...valid[item.id]}));
    let settingsVersion = setting?.updated_at;
    async function saveRates(rates) {
      if (!canManage) throw Error('대표 또는 관리자만 기본단가를 변경할 수 있습니다.');
      const changes = rateChanges(baseCatalog,rates);
      const next = {...preferences,commercialTradeRatesV2:changes};
      settingsVersion = await write(settingsKey,next,settingsVersion);
      try { localStorage.setItem(settingsKey,JSON.stringify(next)); } catch {}
    }
    async function save(id, quote, total, revision) {
      if (!quote?.name?.trim() || !Array.isArray(quote.rows) || !Number.isSafeInteger(total) || total < 0) throw Error('현장명과 견적 금액을 확인하세요.');
      return write(quoteKey(id),{format:2,quote,total},revision);
    }
    function decode(row) {
      const data = JSON.parse(row.value);
      if (data.format !== 2 || data.quote.version !== 1 || !Array.isArray(data.quote.rows)) throw Error('견적 형식을 확인하세요.');
      return {...data,revision:row.updated_at};
    }
    async function open(id) {
      const row = await read(quoteKey(id));
      if (!row) throw Error('견적을 찾을 수 없습니다. 목록을 다시 확인하세요.');
      return decode(row);
    }
    async function list(offset=0) {
      const {data,error} = await table().select('key,value,updated_at').like('key',quotePrefix+'%')
        .order('updated_at',{ascending:false}).order('key').range(offset,offset+24);
      if (error) throw Error('상가 견적 목록을 불러올 수 없습니다.');
      return (data || []).map(row => {
        const id = row.key.slice(quotePrefix.length);
        try {
          const {total,quote,revision} = decode(row);
          return {id,total,revision,name:quote.name,client:quote.client,area:quote.area};
        } catch { return {id,invalid:true}; }
      });
    }
    return {userId:user.id,catalog,baseCatalog,quick,canManage,saveRates,list,open,save};
  }
  global.DahamCommercialStore = {ready:connect()};
})(window);
