// Read old commercial estimates without mutating their catalog snapshots or applying new rates.
(function (root) {
  'use strict';
  const domain = root.DAHAM_COMMERCIAL_ESTIMATE ||
    (typeof module !== 'undefined' && module.exports ? require('./commercial-estimate-domain.js') : null);
  const validId = id => typeof id === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(id);
  const text = value => typeof value === 'string' ? value.trim() : '';
  function summarize(input) {
    const p = input || {};
    const revision = text(p.updatedAt);
    let date = text(p.date);
    if (!date && Number.isFinite(Date.parse(revision))) {
      date = new Intl.DateTimeFormat('sv-SE', {timeZone:'Asia/Seoul'}).format(new Date(revision));
    }
    const summary = {
      id:validId(p.id) ? p.id : '',
      name:text(p.client?.siteName) || text(p.name),
      client:text(p.client?.clientName),
      area:Number.isFinite(+p.areaPyeong) && +p.areaPyeong >= 0 ? +p.areaPyeong : 0,
      total:null, date, revision
    };
    if (!domain || !Array.isArray(p.lines)) return summary;
    const lines = [];
    for (const line of p.lines) {
      if (!line || !(Number(line.quantity) > 0)) continue;
      const result = domain.calculateLine({...p.catalogSnapshot?.[line.id], ...line});
      if (Object.prototype.hasOwnProperty.call(Object.prototype, result.categoryId)) return summary;
      lines.push(result);
    }
    const fees = {managementRate:5, profitMode:'rate', profitRate:15, profitAmount:0, vatRate:10, ...p.fees};
    const estimate = domain.calculateEstimate({lines});
    const total = domain.calculateCommercialTotals(estimate.totals, fees).grandTotal;
    if (Number.isSafeInteger(total) && total >= 0) summary.total = total;
    return summary;
  }

  // An early empty form used residential field names. Never reinterpret a priced legacy job.
  function forEditing(p) {
    if (Array.isArray(p?.lines)) return p;
    if (!p?.qtys || Object.keys(p.qtys).length || !Array.isArray(p.sectionTotals) ||
        p.sectionTotals.some(row=>['withProfit','mat','labor','sub'].some(k=>Number(row[k]||0)!==0))) return null;
    const c=p.client||{};
    return {...p,client:{...c,siteName:text(c.siteName)||text(c['cl-addr']),clientName:text(c.clientName)||text(c['cl-name'])},
      areaPyeong:Number.parseFloat(c['cl-area'])||0,date:text(c['cl-date']),lines:[],catalogSnapshot:{},
      fees:{managementRate:5,profitRate:15,profitMode:'rate',profitAmount:0,vatRate:10}};
  }
  async function list(read) {
    const index=await read('daham_commercial_index_v1');
    const ids=index ? JSON.parse(index.value) : [];
    if (!Array.isArray(ids)) throw Error('이전 견적 목록을 확인하세요.');
    const merged=new Map();
    const keys=[...new Set(ids.map(x=>x?.id).filter(validId))];
    for(let start=0;start<keys.length;start+=8) {
      await Promise.all(keys.slice(start,start+8).map(async id=>{
        const row=await read('daham_commercial_v1__'+id);
        if(!row)return;
        try {
          const record=JSON.parse(row.value);
          if(record.id!==id)throw Error();
          merged.set(id,{...record,updatedAt:record.updatedAt||row.updated_at});
        } catch {merged.set(id,{id,invalid:true});}
      }));
    }
    // Include unsynced v1 edits using the same merge rule as the legacy editor.
    try {
      for(const p of JSON.parse(root.localStorage.getItem('daham_commercial_v1')||'[]')){
        if(!validId(p?.id))continue;
        const remote=merged.get(p.id);
        if(!remote||String(p.updatedAt)>String(remote.updatedAt))merged.set(p.id,p);
      }
    }catch{}
    return [...merged.values()].map(p=>{
      try {
        const source=forEditing(p);
        if(source)return {...summarize(source),stage:source.status,address:text(source.client?.['cl-addr'])};
      }catch{}
      return {id:p.id,invalid:true};
    });
  }
  const api = {summarize,validId,list,forEditing};

  root.DahamCommercialLegacy = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window === 'undefined' ? globalThis : window);
