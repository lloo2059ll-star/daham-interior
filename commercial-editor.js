'use strict';
function startCommercialEditor(store){
const DETAIL_CATALOG=store.catalog;
'use strict';
const $=id=>document.getElementById(id),fmt=n=>Number(n).toLocaleString('ko-KR',{maximumFractionDigits:6}),money=n=>Math.round(n/100)*100,round=n=>+n.toFixed(6);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const cat=new Map(DETAIL_CATALOG.map(d=>[d.id,d])),F='집기·제작가구',Z='집기·가구 마감',W='목공·가벽';
const icons={
 plus:'M12 5v14M5 12h14',close:'M5 5l14 14M19 5 5 19',down:'m6 9 6 6 6-6',folder:'M3 19h18V7H11L9 4H3v15Zm0-9h18',
 save:'M4 3h13l4 4v14H3V3h1M7 3v6h9V3M7 21v-8h10v8',reset:'M3 4v6h6M3 10a9 9 0 1 1 2 8',
 edit:'m4 16 12-12a2.8 2.8 0 0 1 4 4L8 20l-5 1Zm10-10 4 4',doc:'M5 2h9l5 5v15H5ZM14 2v6h5M8 12h8M8 16h6',
 tools:'m3 18 10-10a6 6 0 0 1 7-6l-4 4 2 2 4-3a6 6 0 0 1-7 6L6 21Z',trash:'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
 furniture:'M3 4h18v15H3ZM12 4v15M5 19v2m14-2v2M9 10v3m6-3v3',roller:'M3 4h14v6H3ZM17 7h4v6H11v3M9 16h4v6H9Z',
 wall:'M3 4h18v16H3ZM3 10h18M3 15h18M9 4v6m6 0v5m-5 0v5',floor:'m12 4 10 5-10 5L2 9ZM2 13l10 5 10-5M2 17l10 5 10-5',
 roof:'M3 4h18M5 7v4h14V7M12 11v4m-4 4 4-4 4 4M7 20h10',
 bulb:'M9 18h6v-3a7 7 0 1 0-6 0ZM10 21h4',drop:'M12 2C9 7 5 11 5 15a7 7 0 0 0 14 0c0-4-4-8-7-13ZM9 15q0 3 3 3',
 door:'M4 21h16M6 21V3h12v18M14 12h1',store:'M3 10 5 4h14l2 6M4 12v9h16v-9M9 21v-7h6v7M3 10q2 4 6 0 3 4 6 0 4 4 6 0',
 fan:'M2 8h12a3 3 0 1 0-3-3M2 12h17a2 2 0 1 1-2 2M3 16h8a3 3 0 1 1-3 3',shield:'M12 2 3 6v5q0 7 9 11 9-4 9-11V6ZM8 12l3 3 5-6',
 hammer:'m3 5 7-2 9 9 2 4-4 3-3-5-3-3L4 21l-3-3L9 9Z',check:'M4 12l5 5L20 6',all:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z'};
const ico=k=>`<i aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="${icons[k]}"/></svg></i>`;
document.querySelectorAll('[data-i]').forEach(e=>e.outerHTML=ico(e.dataset.i));
const legacyGroups=["철거","폐기물","가설·보양","설비·방수","전기·조명","냉난방·환기","소방","목공·가벽","금속·유리·도어","벽 바탕","벽 마감","천장 바탕","천장 마감","바닥 바탕","바닥 마감","집기·제작가구","집기·가구 마감","매장 전면·간판","청소·경비"];
const groups=["가설·보양","철거","폐기물","금속","창호","설비 1차","냉난방","환기·덕트","경량","소방","전기 1차","통신","방수","일반 미장","목공","타일","석재","도장","특수미장","인테리어 필름","도배","패널·흡음","바닥 마감","제작가구","유리·거울","설비 2차","전기 2차·조명","간판·사인","기성 집기","준공청소"],symbols=["shield","hammer","trash","tools","door","drop","fan","fan","wall","shield","bulb","all","drop","wall","hammer","floor","floor","roller","wall","roller","wall","wall","floor","furniture","door","drop","bulb","store","furniture","check"];
const alias=g=>g;
const opt=(v,t,sel)=>`<option value="${esc(v)}" ${sel===v?'selected':''}>${esc(t)}</option>`;
const uid=()=>crypto.randomUUID?.()||('r'+Math.random().toString(36).slice(2));
const methodName=r=>({wood:'현장 목공',team:'가구팀 제작',bundle:'일괄 견적'}[r.method]||'');
const key='daham-commercial-working-v2:'+store.userId;
let state,closed=new Set(),timer;
function notify(msg){$('toast').hidden=false;$('toast').textContent=msg;clearTimeout(timer);timer=setTimeout(()=>$('toast').hidden=true,3700)}
function blank(){return {version:1,stage:'estimate',name:'',client:'',contact:'',address:'',area:0,height:2600,rate:15,date:new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date()),start:'',end:'',moveIn:'',memo:'',rows:[],notes:[],example:false}}
function item(id,qty=1,extra={}){const d=cat.get(id);return {id,uid:uid(),group:d.group,name:d.name,unit:d.unit,qty,labor:d.labor,material:d.material,desc:d.desc,method:d.alt?'team':'',mode:'direct',count:1,...extra}}
// Keep internal measurement, linking and furniture groups when an old estimate is loaded.
const priorTradeNames={
 '설비·배관':'설비 1차','전기':'전기 1차','창호·도어':'창호','바닥 면처리':'바닥 마감',
 '미장':'일반 미장','필름':'인테리어 필름','흡음':'패널·흡음','마루':'바닥 마감',
 '바닥재':'바닥 마감','집기 설치':'기성 집기','조명':'전기 2차·조명','청소':'준공청소'
};
const defaultByGroup={
 '설비·방수':'설비 1차','전기·조명':'전기 1차','냉난방·환기':'냉난방','목공·가벽':'목공',
 '금속·유리·도어':'금속','벽 바탕':'목공','천장 바탕':'목공','벽 마감':'도장',
 '천장 마감':'도장','바닥 바탕':'일반 미장','바닥 마감':'바닥 마감','집기·제작가구':'제작가구',
 '집기·가구 마감':'제작가구','매장 전면·간판':'간판·사인','청소·경비':'준공청소'
};
function migrateTrade(t,name){
 if(groups.includes(t))return t;
 if(typeof t!=='string')return '';
 if(['설비·배관','설비·방수'].includes(t)&&/수전|싱크볼|위생기구|샴푸대|온수기|양변기|세면기|세면대/.test(name))return '설비 2차';
 if(['전기','전기·조명'].includes(t)&&/스위치|콘센트|조명기구|등기구|펜던트|매입등|간접등/.test(name))return '전기 2차·조명';
 if(t==='미장'&&/스타코|유럽|빈티지|마이크로시멘트|장식|질감|흙미장/.test(name))return '특수미장';
 if(t==='도장'&&/에폭시|바닥 우레탄/.test(name))return '바닥 마감';
 if(t==='바닥 면처리'&&/크랙|균열|부분 보수/.test(name))return '일반 미장';
 if(t==='청소'&&/공사 중|현장 정리/.test(name))return '폐기물';
 return Object.hasOwn(priorTradeNames,t)?priorTradeNames[t]:Object.hasOwn(defaultByGroup,t)?defaultByGroup[t]:''
}
function tradeOf(r){
 if(r.group===F&&r.method==='wood')return '목공';
 const d=cat.get(r.id);
 if(d)return d.trade;
 if(groups.includes(r.trade))return r.trade;
 if(r.id==='wallLegacy')return '목공';
 if(r.id.startsWith('min-')){
  const key=r.id.slice(4);
  const base=cat.get(key)?.trade||({tile:'타일',paint:'도장',carpentry:'목공',flooring:'바닥 마감',cleaning:'준공청소'})[key];
  if(groups.includes(base))return base
 }
 return migrateTrade(r.group,r.name)
}
const tradeNo=g=>String(groups.indexOf(g)+1).padStart(2,'0');
const tradeBadge=g=>'<span class="tradeNo" aria-hidden="true">'+tradeNo(g)+'</span>';

const groupForTrade=t=>t==='제작가구'?F:t;
const showTrade=r=>r.group===F&&!cat.has(r.id)?'제작가구':tradeOf(r);
function workTypeOptions(scope,subset){
 return groups.filter(g=>!subset||subset.has(g)).map(g=>opt(g,tradeNo(g)+'  '+g,scope)).join('')
}
function customItem(t,parent,finish,plane){
 const g=finish?Z:plane||groupForTrade(t);
 return {uid:uid(),id:'custom',name:'',group:g,trade:t,unit:plane?'㎡':'m',labor:0,material:0,qty:1,mode:'direct',parent,desc:'',method:g===F?'team':''}
}
function placeNav(){
 const a=$('nav').querySelector('.on');if(!a)return;
 const left=$('left'),nav=$('nav'),box=a.getBoundingClientRect();
 if(matchMedia('(min-width:1191px)').matches){
  const win=left.getBoundingClientRect(),top=win.top+left.querySelector('.sidehead').offsetHeight;
  if(box.top<top)left.scrollTop+=box.top-top;
  else if(box.bottom>win.bottom-6)left.scrollTop+=box.bottom-win.bottom+6
 }else{
  const win=nav.getBoundingClientRect();
  if(box.left<win.left)nav.scrollLeft+=box.left-win.left;
  else if(box.right>win.right)nav.scrollLeft+=box.right-win.right
 }
}
$('tradeJump').innerHTML='<option value="">공정 이동</option>'+workTypeOptions('');
$('tradeJump').onchange=e=>{const t=e.target.value;e.target.value='';if(t)jump(t)};

function demo(){
 const c=item('180',3,{method:'wood',labor:cat.get('180').alt[0],material:cat.get('180').alt[1]}),m=item('mirror2',3),s=item('storage',2.4),d=item('drawer',2);
 return {...blank(),name:'미용실 인테리어',area:25,example:true,memo:'분전함 3상 변경과 전기 증설은 용량·현장 확인 후 별도 견적입니다.',rows:[item('fl-demodeco',82.645,{mode:'floor'}),item('waste-area',25,{mode:'floor'}),c,m,s,d,
 item('141',3.6,{parent:c.uid,mode:'rect',length:3.6,width:1,count:1,remark:'전면과 측면 합산'}),
 item('182',3,{parent:c.uid,mode:'linked'}),item('fmirror',4.32,{parent:m.uid,mode:'surface',length:.6,width:1.2,faces:2}),
 item('fpaint',2.16,{parent:s.uid,mode:'surface',width:.9,faces:1}),
 item('141',.84,{parent:d.uid,mode:'surface',length:.6,width:.7,faces:1}),
 item('wall',30),item('126',10.4,{mode:'partition',length:4,height:2.6,autoH:true}),item('105',6),item('ceiling',82.6446,{mode:'floor'}),
 item('paintWall',15.367,{mode:'paintNet'}),
 item('porcelain',82.6446,{mode:'floor'}),item('paintCeiling',25,{mode:'floor'}),item('electric',25,{mode:'floor'}),item('215',6),item('clean',25,{mode:'floor'})]};
}
function parseDoc(o,transfer=false){
 if(!o||(!transfer&&o.version!==1)||!Array.isArray(o.rows)||o.rows.length>600)throw Error();
 const doc=blank(),str=(s,n=300)=>String(s??'').slice(0,n),num=(n,max=1e9)=>{if(!Number.isFinite(n)||n<0||n>max)throw Error();return n};
 for(let k of ['name','client','contact','address','date','start','end','moveIn','memo'])doc[k]=str(o[k],k==='memo'?1500:250);
 doc.stage=phaseOf(o.stage);doc.date=doc.date||blank().date;doc.area=num(o.area??0,10000);doc.rate=num(o.rate??15,100);doc.height=num(o.height??2600,30000)||2600;doc.example=o.example===true;doc.surfaceExample=!!o.surfaceExample;
 doc.notes=Array.isArray(o.notes)?o.notes.slice(0,100).map(s=>str(s)):[];
 const ids=new Set();
 for(const r of o.rows){
  const d=cat.get(r.id),row={id:str(r.id),uid:transfer?uid():r.uid,group:d?.group||(r.group==='철거·폐기물'?'철거':r.group),unit:str(r.unit,14),name:str(r.name),desc:str(r.desc,1000),remark:str(r.remark,600),
   qty:num(r.qty,100000),labor:num(r.labor),material:num(r.material),method:['wood','team','bundle'].includes(r.method)?r.method:d?.alt?'team':'',
   mode:['floor','paintNet','partition','rect','perimeter','linked','surface'].includes(r.mode)?r.mode:'direct',included:r.group===F&&!!r.included,bundled:r.group===Z&&!!r.parent&&!!r.bundled,autoH:!!r.autoH,parent:r.parent||'',custom:!!r.custom,idle:r.idle===true&&r.qty===0&&r.mode==='direct'};
  if(!d){
   // Old custom rows can have a former trade name in either field.
   if(!legacyGroups.includes(row.group)&&!groups.includes(row.group))row.group=migrateTrade(row.group,row.name);
   const t=migrateTrade(r.trade,row.name);
   if(t)row.trade=t;
  }
  if(typeof row.uid!=='string'||!/^[\w-]{1,65}$/.test(row.uid)||ids.has(row.uid)||(!legacyGroups.includes(row.group)&&!groups.includes(row.group))||!row.unit||!row.name)throw Error();
  if(row.parent&&row.group!==Z)throw Error();
  ids.add(row.uid);
  for(let k of ['length','width','height','faces','count'])if(r[k]!=null)row[k]=num(r[k],100000);
  if(row.id==='54'&&row.name==='샴푸대 급배수 인입')row.name=cat.get(row.id).name;
  if(transfer&&row.id==='180'&&row.qty>0)row.desc=d.desc;
  if(transfer&&row.mode==='partition'&&row.height===doc.height/1000)row.autoH=true;
  doc.rows.push(row)
 }
 for(const r of doc.rows)if(r.parent&&!doc.rows.find(p=>p.uid===r.parent&&p.group===F))throw Error();
 if(transfer){
  const counters=doc.rows.filter(x=>x.id==='180');
  if(counters.length===1)for(const r of doc.rows)if(['141','154','182','198','190'].includes(r.id)&&r.group===Z)r.parent=counters[0].uid;
 }
 return doc;
}
const find=id=>state.rows.find(r=>r.uid===id),bodies=()=>state.rows.filter(r=>r.group===F&&!r.idle),bodyName=p=>p.name+(bodies().filter(r=>r.name===p.name).length>1?' #'+(bodies().filter(r=>r.name===p.name).indexOf(p)+1):'');
const isCount=u=>!['㎡','m','평','m²','m³','톤','인·일','일','시간'].includes(u);
function measure(r){
 const p=find(r.parent),n=r.count??1,h=r.autoH?state.height/1000:r.height;
 let q=r.qty,formula='',unit=r.unit;
 if(r.mode==='partition'){q=r.length*h*n*(unit==='평'?.3025:1);formula=fmt(r.length)+'m × '+fmt(h)+'m'}
 if(r.mode==='perimeter'){q=2*(r.length+r.width)*n;formula=`2 × (${fmt(r.length)} + ${fmt(r.width)})m`}
 if(r.mode==='rect'){q=r.length*r.width*n;formula=`${fmt(r.length)}m × ${fmt(r.width)}m`;if(unit==='평')q*=.3025}
 if(n!==1&&formula)formula+=' × '+n;
 if(r.mode==='paintNet'&&wallAreas(r)){const walls=state.rows.filter(z=>!z.idle).filter(z=>z.id==='wall'||z.id==='94'||z.id==='126');const m2=round(walls.reduce((a,z)=>a+measure(z).qty*(z.id==='wall'?1:2),0));q=unit==='평'?round(m2*.3025):m2;formula='벽 석고 + 가벽 양면 '+fmt(m2)+'㎡'}
 if(r.mode==='floor'){q=unit==='평'?state.area:+(state.area*3.3058).toFixed(4);formula='전용면적 '+fmt(state.area)+'평'}
 if(r.mode==='linked'||r.mode==='surface'){
  if(!p||p.group!==F)return {qty:0,formula:'대상 집기 선택 필요',problem:true,labor:0,material:0,total:0};
  const pq=measure(p).qty;
  if(r.mode==='linked'){q=pq;formula='본체 길이 연동'}
  else{const linear=p.unit==='m',l=linear?pq:r.length;q=l*r.width*r.faces*(linear?1:pq);
   formula=fmt(l)+'m × '+fmt(r.width)+'m × '+fmt(r.faces)+'면'+(linear?'':' × '+fmt(pq)+p.unit)}
 }
 const qty=Number.isFinite(q)?round(q):0,skip=!!p&&(!!p.included||!!r.bundled);
 const problem=!skip&&(qty<=0||qty>1e5||(isCount(unit)&&!Number.isInteger(qty))||!(r.labor+r.material>0)||![r.labor,r.material].every(v=>Number.isInteger(v)&&v>=0&&v<=1e9));
 const labor=(skip||problem)?0:money(qty*r.labor),material=(skip||problem)?0:money(qty*r.material);
 return {qty,formula,problem,skip,labor,material,total:labor+material}
}
function budget(){
 const rows=state.rows.filter(r=>!isIdle(r)).map(r=>({...measure(r),r})),sum=(a,k)=>a.reduce((n,m)=>n+m[k],0);
 const labor=sum(rows,'labor'),material=sum(rows,'material'),base=labor+material,management=money(base*state.rate/100),supply=base+management,tax=money(supply*.1);
 const blocks=groups.map(g=>{const list=rows.filter(x=>tradeOf(x.r)===g).sort((a,b)=>catalogIndex(a.r)-catalogIndex(b.r));return {g,list,labor:sum(list,'labor'),material:sum(list,'material'),total:sum(list,'total')}});
 return {rows,blocks,labor,material,base,management,supply,tax,total:supply+tax,missing:rows.filter(x=>x.problem),act:rows.filter(x=>!x.skip&&!x.problem)};
}
// Keep the ERP identity outside portable JSON. Importing a file always starts a separate draft.
const transferKey = 'daham-transfer-v1:' + store.userId;
let project = freshProject(), pendingSave;
function freshProject() {
 return {id:'',revision:'',dirty:false,busy:false,conflict:false,serial:0};
}
function status(message, error=false) {
 $('syncState').textContent=message;
 $('syncState').classList.toggle('bad',error);
 $('erpSave').disabled=project.busy;
 $('erpSave').textContent=project.conflict?'사본 저장':'저장';
}
function cacheDraft() {
 try {
  const {id,revision,dirty,conflict}=project;
  sessionStorage.setItem(key,JSON.stringify({id,revision,dirty,conflict,quote:state}));
 } catch {notify('임시 저장이 되지 않습니다. 파일 저장을 사용하세요.')}
}
function queueSave() {
 clearTimeout(pendingSave);
 if(project.revision&&!project.conflict&&!project.busy)pendingSave=setTimeout(()=>saveERP(false),1000);
}
function persist(){
 project.dirty=true;project.serial++;cacheDraft();
 status(project.conflict?'동시 수정 감지 · 사본으로 저장하세요':project.revision?'변경 내용 저장 대기 중':'이 탭에 임시 저장됨 · ERP 저장 전',project.conflict);
 queueSave();
}
function init(){
 state=blank();
 const transfer=location.hash==='#transfer';
 try {
  const old=JSON.parse(sessionStorage.getItem(key));
  if(old?.quote){
   state=parseDoc(old.quote);
   if(typeof old.id==='string'&&/^[a-zA-Z0-9-]{8,64}$/.test(old.id)&&typeof old.revision==='string'&&old.revision){
    project.id=old.id;project.revision=old.revision;
   }
   project.dirty=!!old.dirty;project.conflict=!!old.conflict;
  }
 }catch{notify('이 탭의 임시 견적을 불러오지 못했습니다. 견적 목록에서 다시 열어 주세요.')}
 status(project.conflict?'동시 수정 감지 · 사본으로 저장하세요':project.dirty?'임시 저장본 · ERP 저장 전':project.revision?'저장된 견적 · 이 탭에서 이어 작성':'새 견적 · 현장 정보를 입력하세요',project.conflict);
 if(location.hash==='#transfer'){
  try{
   const data=JSON.parse(sessionStorage.getItem(transferKey));
   if(data&&overwrite()){
    const next=parseDoc(data,true);
    project=freshProject();project.dirty=true;state=next;cacheDraft();
    status('가견적 가져옴 · ERP 저장 전');
    notify('문장 가견적에서 '+state.rows.length+'개 항목을 가져왔습니다.');
   }
   sessionStorage.removeItem(transferKey);
  }catch{notify('가견적을 옮기지 못했습니다. 기존 내역을 유지합니다.')}
  history.replaceState(null,'',location.pathname+'#edit');
 }
 const fromProject=new URLSearchParams(location.search).get('project');
 if(!transfer&&location.hash==='#edit'&&fromProject){
  history.replaceState(null,'',location.pathname+'#edit');
  if(fromProject!==project.id){
   if(project.dirty){showBoard();notify('작성 중인 견적이 있습니다. 목록에서 현장을 선택해 주세요.');return}
   if(/^[a-zA-Z0-9-]{8,64}$/.test(fromProject)){resumeProject(fromProject);return}
   showBoard();return
  }
 }
 if(transfer||location.hash==='#edit'){showEditor(false);render()}
 else showBoard();
}
let saving=null;
function saveERP(manual=true){
 if(!saving)saving=commitERP(manual).finally(()=>{saving=null});
 return saving;
}
async function commitERP(manual){
 if(project.busy)return;
 if(project.conflict){
  if(!manual||!confirm('다른 직원이 수정한 원본을 유지하고 별도 견적으로 저장할까요?'))return;
  project=freshProject();project.dirty=true;cacheDraft();
 }
 if(state.example&&manual&&!confirm('예시 견적을 ERP 목록에 저장할까요?'))return;
 clearTimeout(pendingSave);
 const ticket=project,serial=ticket.serial;
 if(!ticket.id)ticket.id=uid();
 ticket.busy=true;
 status('ERP 저장 중…');
 try{
  const copy=JSON.parse(JSON.stringify(state));
  parseDoc(copy);
  const revision=await store.save(ticket.id,copy,budget().total,ticket.revision);
  if(ticket!==project)return;
  ticket.revision=revision;ticket.dirty=ticket.serial!==serial;
  ticket.busy=false;cacheDraft();
  status(ticket.dirty?'최근 변경 내용 저장 대기 중':'ERP 저장 완료 · 변경 시 자동 저장');
  if(ticket.dirty)queueSave();
  else if(manual)notify('상가 견적 목록에 저장했습니다.');
 }catch(error){
  if(ticket!==project)return;
  ticket.busy=false;ticket.dirty=true;ticket.conflict=!!error.conflict;cacheDraft();
  status(ticket.conflict?'다른 곳에서 변경됨 · 사본 저장 가능':'ERP 저장 실패 · 이 탭에 임시 보관',true);
  notify(error.message||'견적의 입력값을 확인하세요.');
 }
}
function overwrite(){
 if(project.busy){notify('저장이 끝나면 다시 시도해 주세요.');return false}
 return !project.dirty||confirm('ERP에 저장하지 않은 수정 내용이 있습니다. 현재 내용을 바꿀까요?');
}
function reset(next, record=null){
 showEditor();
 clearTimeout(pendingSave);clearFilter();closed.clear();
 project=freshProject();
 if(record){project.id=record.id;project.revision=record.revision}
 state=next;project.dirty=!record&&!state.example&&!!(state.name||state.rows.length);cacheDraft();render();window.scrollTo(0,0);
 status(record?'저장된 견적 · 변경 시 자동 저장':state.example?'예시 · ERP 저장 전':state.rows.length?'파일 불러옴 · ERP 저장 전':'새 견적 · 현장 정보를 입력하세요');
}
// Project management is the commercial landing screen. Keep old and current
// estimates together here but send edits to the calculator that produced them.
const phaseLabels={estimate:'견적중',contracted:'계약완료',construction:'시공중',completed:'시공완료'};
const groupTitles={estimate:'계약 전',contracted:'계약 완료',construction:'시공중',completed:'시공완료'};
const board=$('projectBoard'), folded=new Set();
let projects=[],completedOnly=location.hash==='#completed'||new URLSearchParams(location.search).get('view')==='completed';
let generation=0, busyCard=false, readyBoard=false;
const phaseOf=s=>Object.hasOwn(phaseLabels,s)?s:'estimate';
const phaseOptions=s=>Object.entries(phaseLabels).map(([k,name])=>opt(k,name,phaseOf(s))).join('');
const cardName=p=>p.name||p.address||'주소 미입력';
const won=n=>n>0?'₩ '+fmt(n):'—';
function dayText(value){
 const date=new Date(value);
 return Number.isFinite(date.getTime())?new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(date):'—';
}
function relativeTime(value){
 const elapsed=(Date.now()-Date.parse(value))/60000;
 if(!Number.isFinite(elapsed))return '';
 const text=elapsed<1?'방금 전':elapsed<60?Math.floor(elapsed)+'분 전':elapsed<1440?Math.floor(elapsed/60)+'시간 전':Math.floor(elapsed/1440)+'일 전';
 return ' · 수정 '+text;
}
function cardHtml(card){
 const name=esc(cardName(card)),stage=phaseOf(card.stage);
 return `<article class="proj-card" data-record="${projects.indexOf(card)}" data-stage="${stage}">
  <button class="pcOpen" title="${name}" aria-label="${name} 견적 열기">
   <span class="pc-name">${name}</span><span class="pc-addr">${esc(card.client||'고객명 미입력')}</span>
   <span class="pc-total">${won(card.total)}</span>
   <span class="pc-date">${esc(card.date||dayText(card.revision))}${relativeTime(card.revision)}</span>
  </button>
  <div class="pc-foot">
   <select class="pc-status-sel" aria-label="${name} 진행 상태">${phaseOptions(stage)}</select>
   <button class="pcEdit" aria-label="${name} 편집">편집</button>
   <button class="pcDelete" aria-label="${name} 삭제">삭제</button>
  </div>
 </article>`;
}
function showDraft(){
 const active=project.dirty||(!project.revision&&!!(state.rows.length||state.name));
 $('pmDraft').hidden=!active;
 $('pmDraft').firstElementChild.textContent='임시 저장 · '+(state.name||state.address||'현장명 미입력');
}
function paintBoard(){
 const visible=projects.filter(c=>!c.invalid&&!c.deletedAt);
 const n=visible.filter(c=>c.stage==='completed').length;
 const cards=visible.filter(c=>(c.stage==='completed')===completedOnly);
 $('pmTitle').textContent=completedOnly?'준공 현장':'프로젝트 관리';
 $('pmCount').textContent='총 '+cards.length+'건';
 $('pmCompleted').hidden=!completedOnly&&!n;
 $('pmCompleted').textContent=completedOnly?'← 프로젝트 관리':'준공 현장 '+n+'건';
 $('pmGroups').innerHTML=Object.keys(phaseLabels).map(id=>{
  const list=cards.filter(c=>c.stage===id);
  if(!list.length)return '';
  return `<section class="pmGroup" data-stage="${id}">
   <button class="pmToggle" aria-expanded="${!folded.has(id)}" aria-controls="pm-${id}">${groupTitles[id]}<span>${list.length}건</span></button>
   <div class="proj-cards" id="pm-${id}" ${folded.has(id)?'hidden':''}>${list.map(cardHtml).join('')}</div>
  </section>`
 }).join('')|| (completedOnly?'<div class="pmEmpty"><h2>시공완료 프로젝트가 없습니다</h2></div>':
  '<div class="pmEmpty"><h2>등록된 상가 프로젝트가 없습니다</h2>새 프로젝트를 선택하거나 저장한 견적 파일을 불러오세요.</div>');
 const unavailable=projects.filter(c=>c.invalid).length;
 $('pmMessage').hidden=!unavailable;
 $('pmMessage').textContent=unavailable?'불러오지 못한 이전 견적 '+unavailable+'건이 있습니다. 이전 양식 견적 목록을 확인하세요.':'';
 showDraft();
}
async function refreshBoard(){
 const token=++generation;
 $('pmRefresh').disabled=true;$('pmRecover').disabled=true;
 try{
  const records=await store.projects();
  if(token!==generation)return;
  projects=records;readyBoard=true;paintBoard();
 }catch{
  if(token!==generation)return;
  if(!readyBoard)$('pmCount').textContent='목록 연결 실패';
  $('pmMessage').textContent='목록을 갱신하지 못했습니다. 인터넷 연결을 확인한 뒤 상단 구름 버튼을 눌러 다시 시도하세요.';
  $('pmMessage').hidden=false;
 }finally{
  if(token===generation){$('pmRefresh').disabled=false;$('pmRecover').disabled=!readyBoard}
 }
}
function showEditor(push=true){
 generation++;document.body.classList.remove('pmActive');
 board.hidden=true;$('workspace').hidden=false;$('preview').hidden=true;
 if(push&&location.hash!=='#edit')history.pushState(null,'',location.pathname+'#edit');
 window.scrollTo(0,0);
}
async function showBoard(){
 if(busyCard)return;
 clearTimeout(pendingSave);
 if(saving)await saving;
 if(project.dirty&&project.revision&&!project.conflict)await saveERP(false);
 clearTimeout(pendingSave);
 if(dialog.open)dialog.close();
 $('workspace').hidden=true;$('preview').hidden=true;board.hidden=false;
 document.body.classList.add('pmActive');
 history.replaceState(null,'',location.pathname+(completedOnly?'#completed':''));
 showDraft();window.scrollTo(0,0);await refreshBoard();
}
async function startNew(){
 if(saving)await saving;
 if(busyCard||!overwrite())return;
 completedOnly=false;reset(blank());project.dirty=true;cacheDraft();
 await saveERP(false);
}
async function openCard(card){
 if(card.legacy){
  location.href='estimate-commercial.html?legacy=1&project='+encodeURIComponent(card.id);
  return;
 }
 if(!overwrite())return;
 const record=await store.open(card.id);
 const next=parseDoc(record.quote);
 reset(next,{id:card.id,revision:record.revision});
 if(budget().total!==record.total)notify('저장 금액과 산출 금액이 다릅니다. 수량과 단가를 확인하세요.');
}
async function modifyCard(card,action,value){
 if(action==='remove'&&!confirm('“'+cardName(card)+'” 프로젝트를 삭제할까요?\n이전 데이터 복구에서 다시 가져올 수 있습니다.'))return false;
 if(action==='stage'&&value==='completed'&&!confirm('시공완료로 변경하고 준공 현장 목록으로 옮길까요?'))return false;
 const rev=await store.changeCard(card,action,value);
 if(!card.legacy&&project.id===card.id&&!project.dirty){
  if(action==='remove'||project.revision!==card.revision){state=blank();project=freshProject()}
  else{project.revision=rev;state.stage=action==='stage'?value:card.stage}
  cacheDraft();
 }
 if(action==='stage')folded.delete(value);
 if(action==='restore'){completedOnly=card.stage==='completed';folded.delete(card.stage);history.replaceState(null,'',location.pathname+(completedOnly?'#completed':''))}
 notify(action==='remove'?'삭제했습니다. 이전 데이터 복구에서 되돌릴 수 있습니다.':action==='restore'?'프로젝트를 복구했습니다.':'진행 상태를 변경했습니다.');
 await refreshBoard();
 return true;
}
async function withBoardLock(fn){
 if(busyCard)return;
 busyCard=true;board.inert=true;
 try{await fn()}catch(err){
  if(dialog.open)dialog.close();
  notify(err.message||'프로젝트를 불러오지 못했습니다.');
  if(!board.hidden)await refreshBoard();
 }finally{board.inert=false;busyCard=false}
}
$('pmGroups').onclick=e=>{
 const toggle=e.target.closest('.pmToggle');
 if(toggle){
  const id=toggle.parentElement.dataset.stage;
  if(folded.has(id))folded.delete(id);else folded.add(id);
  toggle.setAttribute('aria-expanded',String(!folded.has(id)));$('pm-'+id).hidden=folded.has(id);return;
 }
 const el=e.target.closest('.proj-card');
 if(!el||e.target.closest('select'))return;
 const card=projects[Number(el.dataset.record)];
 if(!card)return;
 const remove=!!e.target.closest('.pcDelete');
 withBoardLock(()=>remove?modifyCard(card,'remove'):openCard(card));
};
$('pmGroups').onchange=e=>{
 const el=e.target.closest('select');if(!el)return;
 const card=projects[Number(el.closest('.proj-card').dataset.record)],value=el.value;
 if(!card)return;
 el.value=card.stage;
 if(value!==card.stage)withBoardLock(()=>modifyCard(card,'stage',value));
};
function recoverProjects(){
 const row=(p,prev)=>`<div class="recoverItem"><div><strong>${esc(cardName(p))}</strong>
 <small>${esc(dayText(prev?p.backupDate:p.deletedAt))} · ${won(prev?p.backupTotal:p.total)} · ${esc(p.client||'고객명 미입력')}</small></div>
 <button data-recover="${projects.indexOf(p)}">${prev?'사본 열기':'복구'}</button></div>`;
 const trash=projects.filter(c=>!c.invalid&&c.deletedAt);
 const versions=projects.filter(c=>!c.invalid&&!c.deletedAt&&c.backupDate);
 modal('이전 데이터 복구',`<div class="pmRecovery"><h3>삭제한 프로젝트 ${trash.length}건</h3>
 ${trash.length?trash.map(c=>row(c,false)).join(''):'<p>삭제한 프로젝트가 없습니다.</p>'}
 ${versions.length?'<details><summary>직전 저장본 '+versions.length+'건</summary><p>직전 저장본을 사본으로 엽니다. ERP 저장을 누르면 새 프로젝트로 등록됩니다.</p>'+versions.map(c=>row(c,true)).join('')+'</details>':''}
 <div class="dialogFoot"><button id="pmImportBackup">파일 불러오기</button><button id="pmDismiss">닫기</button></div></div>`);
 $('pmImportBackup').onclick=()=>{dialog.close();$('restore').click()};
 $('pmDismiss').onclick=()=>dialog.close();
 body.querySelector('.pmRecovery').onclick=e=>{
  const btn=e.target.closest('[data-recover]');if(!btn)return;
  const card=projects[Number(btn.dataset.recover)];
  withBoardLock(async()=>{
   if(card.deletedAt){
    dialog.close();await modifyCard(card,'restore');return;
   }
   if(!overwrite())return;
   const record=await store.open(card.id);
   if(!record.backup||record.backup.revision!==card.backupDate)throw Error('직전 저장본이 바뀌었습니다. 다시 선택하세요.');
   const next=parseDoc(record.backup.quote);
   next.name=(next.name||'상가 견적')+' (복구본)';next.stage='estimate';
   dialog.close();reset(next);persist();
  });
 };
}
$('pmRecover').onclick=recoverProjects;
$('pmRefresh').onclick=refreshBoard;
$('pmCompleted').onclick=()=>{completedOnly=!completedOnly;history.replaceState(null,'',location.pathname+(completedOnly?'#completed':''));paintBoard();window.scrollTo(0,0)};
$('pmDraft').onclick=()=>{showEditor();render()};
$('pmImport').onclick=()=>$('restore').click();
for(const btn of board.querySelectorAll('[data-create-project]'))btn.onclick=startNew;
$('erpSave').onclick=()=>saveERP();
$('erpList').onclick=()=>showBoard();
$('editorPhase').onchange=e=>{
 const stage=phaseOf(e.target.value);
 if(stage==='completed'&&!confirm('이 프로젝트를 준공 현장 목록으로 옮길까요?')){e.target.value=phaseOf(state.stage);return}
 state.stage=stage;e.target.dataset.stage=stage;persist();syncProjectInfo();
};
$('title').onclick=()=>$('project').click();
$('title').onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();$('project').click()}};
window.addEventListener('popstate',()=>{
 if(location.hash==='#edit'&&(!project.id||!projects.some(c=>c.id===project.id&&c.deletedAt))){showEditor(false);render()}
 else {completedOnly=location.hash==='#completed';showBoard()}
});
window.addEventListener('pageshow',e=>{if(e.persisted&&!board.hidden)refreshBoard()});

function showAmounts(b){
 watchSurface(b);
 for(const k of ['total','base','management','supply','tax'])$(k).textContent=fmt(b[k]);
 $('costs').innerHTML=`<div class="flex"><span class="dot lab">인건비</span><b>${fmt(b.labor)}</b></div><div class="flex"><span class="dot mat">자재비</span><b>${fmt(b.material)}</b></div>`;
 const split=document.querySelector('.split');split.firstElementChild.style.width=(b.base?b.labor/b.base*100:0)+'%';split.style.background=b.base?'':'#e1e4e8';
 $('mobTotal').querySelector('b').textContent=fmt(b.total);
 $('alert').innerHTML=b.missing.length?`<button data-edit="${b.missing[0].r.uid}">수량·단가 미입력 ${b.missing.length}건 제외 · 확인하기</button>`:'';
 $('customer').disabled=!b.act.length;
}

const indexOfId=new Map(DETAIL_CATALOG.map((d,i)=>[d.id,i]));
const catalogIndex=r=>indexOfId.get(r.id)??9999;
const isIdle=r=>!!(r.idle||r.parent&&find(r.parent)?.idle);
const pool=new Map();
let onlyActive=false,gridQuery='';
const normalized=x=>String(x??'').toLowerCase().replace(/[\s·]/g,'').replace(/목작업/g,'목공').replace(/천정/g,'천장').replace(/폐기물처리/g,'폐기물');
const lookup=id=>find(id)||pool.get(id);
const subName=r=>cat.get(r.id)?.zone||cat.get(r.id)?.sub||(r.group===Z?'집기':'기타');
function exclusiveWaste(r){
 if(!['waste','waste-area'].includes(r.id)||r.idle)return [];
 const reset=[];
 for(const z of state.rows)if(z.uid!==r.uid&&['waste','waste-area'].includes(z.id)&&!z.idle){
  z.idle=true;z.mode='direct';z.count=1;z.qty=0;reset.push(z)
 }
 if(reset.length)notify('폐기물은 '+(r.id==='waste'?'일괄':'평당')+' 금액만 반영했습니다.');
 return reset
}
function rowMeasure(r){
 const x=measure(r),idle=isIdle(r);
 if(idle)return {r,qty:r.mode==='direct'?r.qty:0,formula:'',labor:0,material:0,total:0,problem:false,skip:false,idle:true};
 return {...x,r,idle:false}
}
function gridItems(g){
 const present=state.rows.filter(r=>tradeOf(r)===g),ids=new Set(state.rows.map(r=>r.id)),out=present.slice();
 if(!onlyActive)for(const d of DETAIL_CATALOG)if(d.trade===g&&!ids.has(d.id)){
  const r=item(d.id,0,{idle:true});pool.set(r.uid,r);out.push(r)
 }
 return out.filter(r=>{
  if(onlyActive&&isIdle(r))return false;
  if(!gridQuery)return true;
  if(/^\d{2}$/.test(gridQuery)&&groups[Number(gridQuery)-1])return tradeNo(g)===gridQuery;
  if(groups.some(n=>normalized(n)===gridQuery))return normalized(g)===gridQuery;
  const d=cat.get(r.id)||{};
  return normalized([tradeNo(g),g,subName(r),r.name,d.alias,d.family,r.remark,r.group,r.method?methodName(r):''].join(' ')).includes(gridQuery)
 }).sort((a,b)=>catalogIndex(a)-catalogIndex(b))
}
function infoText(r,x){
 if(isIdle(r))return r.parent&&find(r.parent)?.idle?'본체 수량 대기':'';
 const p=find(r.parent);
 return [p?bodyName(p):'',x.formula,(['mirror1','mirror2'].includes(r.id))?fmt(x.qty*(r.id==='mirror2'?2:1))+'석':'',r.included?'마감 포함':r.bundled?'제작비 포함':'',r.method==='bundle'?'일괄 견적 · 합산 단가':'',r.remark].filter(Boolean).join(' · ')
}
const cellSum=x=>x.idle?'—':x.skip?'본체 포함':x.problem?'확인 필요':fmt(x.total);
const amount=(x,k)=>x.idle||x.problem||x.skip?'—':fmt(x[k]);
function trClass(x){return x.idle?'idle':x.skip?'excluded':x.problem?'pending':'priced'}
function rowTemplate(r){
 const x=rowMeasure(r),d=cat.get(r.id),label=esc(r.name),p=find(r.parent);
 const cell=(k,l,v)=>`<input class="cell ${k}" data-field="${k}" data-row="${r.uid}" inputmode="${k==='qty'?'decimal':'numeric'}" autocomplete="off" aria-label="${label} ${l}" placeholder="0" value="${k==='qty'&&v===0?'':fmt(v)}" ${x.skip||p?.idle?'disabled':''}>`;
 const actions=r.group===F?`<span class="tActions">${r.method?`<button class="tiny mode" data-edit="${r.uid}">${methodName(r)}</button>`:''}${!r.included?`<button class="tiny linkedAction" data-finish="${r.uid}">+ 마감</button>`:''}</span>`:topcoat(r)?`<button class="tiny linkedAction" data-swap="${r.uid}">마감 변경</button>`:'';
 return `<tr class="${trClass(x)}" data-uid="${r.uid}" data-code="${esc(r.id)}">
 <td class="subName">${esc(subName(r))}</td>
 <td class="nameCell"><button class="plain itemName" data-edit="${r.uid}" title="${esc(r.desc||d?.desc||'산출 기준 및 비고')}">${label}</button>${actions}<div class="meta">${esc(infoText(r,x))}</div></td>
 <td class="unit">${esc(r.unit)}</td>
 <td class="qtyCell"><span class="mobLab">수량 (${esc(r.unit)})</span>${cell('qty','수량',x.qty)}</td>
 <td class="rateCell"><span class="mobLab">인건비 단가</span>${cell('labor','인건비 단가',r.labor)}</td>
 <td class="rateCell"><span class="mobLab">${r.method==='bundle'?'합산':'자재비'} 단가</span>${cell('material','자재비 단가',r.material)}</td>
 <td class="component lab">${amount(x,'labor')}</td><td class="component mat">${amount(x,'material')}</td>
 <td class="sum"><span class="mobLab">합계</span><strong>${cellSum(x)}</strong></td>
 </tr>`
}
function rowsHeader(b){
 return `<span class="headCosts"><span class="lab">인건비 <b>${fmt(b.labor)}</b></span><span class="mat">자재비 <b>${fmt(b.material)}</b></span><strong>${fmt(b.total)}원</strong></span>`
}
function tradeHint(g){
 const message={
  '폐기물':'반출·처리비는 평당 또는 일괄 중 한 가지만 반영합니다. 현장 정리 인건비는 별도 계약한 경우에만 입력하세요.',
  '설비 1차':'급배수 배관 신설과 연장 비용입니다. 수전이나 샴푸대 연결은 26 설비 2차에서 입력하세요.',
  '전기 1차':'기본 전기·LED 조명은 배선과 기본 조명 설치를 포함한 묶음 단가입니다. 추가 기구는 27 전기 2차·조명에서 입력하세요.',
  '설비 2차':'기구 설치와 연결 비용입니다. 06 설비 1차의 배관 비용까지 포함된 일괄 견적은 중복 입력하지 마세요.',
  '전기 2차·조명':'11 전기 1차에 포함된 기구를 제외하고 추가분만 입력하세요.'
 }[g];
 return message?'<div class="wHint">'+message+'</div>':''
}
function blockTemplate(b,i,list){
 const g=b.g,hide=closed.has(g);
 return `<section class="block sheet ${hide?'collapsed':''}" id="g${i}">
 <div class="blockHead flex"><button class="plain opener" data-collapse="${i}" aria-expanded="${!hide}">${ico('down')}${tradeBadge(g)}${alias(g)}</button>${rowsHeader(b)}
 <button class="plain add" data-add="${i}" aria-label="${alias(g)} 항목 추가">${ico('plus')}추가</button></div>
 ${hide?'':`${tradeHint(g)}
 <table class="table ledger" aria-label="${alias(g)}">
 <colgroup>${[7.8,20.3,4.5,8.7,10.6,10.6,12.1,12.1,13.3].map(k=>'<col style="width:'+k+'%">').join('')}</colgroup>
 <thead><tr><th>중분류</th><th>항목 내용</th><th>단위</th><th>수량</th><th>인건비 단가</th><th>자재비 단가</th><th class="lab">인건비 합계</th><th class="mat">자재비 합계</th><th>합계</th></tr></thead>
 <tbody>${list.map(rowTemplate).join('')}</tbody>
 <tfoot><tr><td colspan="6">${alias(g)} 소계</td><td class="lab">${fmt(b.labor)}</td><td class="mat">${fmt(b.material)}</td><td>${fmt(b.total)}</td></tr></tfoot>
 </table>`}</section>`
}
function syncTotals(b){
 showAmounts(b);
 $('nRows').textContent=b.rows.length?b.rows.length+'건 입력':'공종을 선택한 뒤 수량을 입력하세요.';
 const demolition=b.blocks.find(t=>t.g==='철거'),disposal=b.blocks.find(t=>t.g==='폐기물');
 $('demoCost').textContent=fmt(demolition.total)+'원';$('trashCost').textContent=fmt(disposal.total)+'원';
 const w=disposal.list.find(x=>x.r.id==='waste-area'||x.r.id==='waste');
 $('disposalNote').textContent=w?fmt(w.qty)+w.r.unit+' × '+fmt(w.r.labor+w.r.material)+'원'+(disposal.list.some(x=>x.r.id==='cleaning-progress')?' · 현장 정리 별도 합산':''):demolition.total?'폐기물 처리비를 확인하세요.':'평당 또는 일괄 중 하나를 입력하세요.';
 for(const [i,bl] of b.blocks.entries()){
  const nav=$('nav').querySelector('[data-jump="'+i+'"] em');if(nav)nav.textContent=bl.list.length||'';
  const section=$('g'+i);if(!section)continue;
  const el=section.querySelector('.headCosts'),values=[bl.labor,bl.material,bl.total];
  el.querySelectorAll('b,strong').forEach((e,k)=>{const v=fmt(values[k])+(k===2?'원':'');if(e.textContent!==v)e.textContent=v});
  const foot=section.querySelector('tfoot tr');if(foot)values.forEach((v,k)=>{if(foot.cells[k+1].textContent!==fmt(v))foot.cells[k+1].textContent=fmt(v)})
 }
}
function render(){
 const b=budget();
 $('editorPhase').innerHTML=phaseOptions(state.stage);$('editorPhase').dataset.stage=phaseOf(state.stage);
 syncProjectInfo();
 $('surfaceExample').textContent=state.example&&state.surfaceExample?'전체 공사 예시 보기':'마감 예시 보기';$('rate').value=state.rate;
 $('nGroups').textContent=groups.length+'개 공정';
 $('nav').innerHTML=b.blocks.map(({g,list},i)=>`<button class="navItem" data-jump="${i}" aria-label="${alias(g)}">${tradeBadge(g)}${alias(g)}<em>${list.length||''}</em></button>`).join('');
 $('notes').innerHTML=state.notes.length?`<details class="notice"><summary>가견적에서 가져온 참고 사항 ${state.notes.length}건</summary>${state.notes.map(t=>`<p>${esc(t)}</p>`).join('')}</details>`:'';
 const excluded=b.rows.filter(x=>x.skip);
 if(excluded.length)$('notes').innerHTML+=`<div class="notice">제작비에 포함된 마감 ${excluded.length}건을 별도로 합산하지 않았습니다.</div>`;
 pool.clear();
 const visible=b.blocks.map(v=>gridItems(v.g));
 $('sections').innerHTML=b.blocks.map((v,i)=>visible[i].length?blockTemplate(v,i,visible[i]):'').join('')||`<div class="sheet empty"><h2>${gridQuery?'일치하는 항목이 없습니다':'입력한 항목이 없습니다'}</h2><button class="accent" data-unfilter="yes">전체 목록 보기</button></div>`;
 $('only').setAttribute('aria-pressed',String(onlyActive));$('only').textContent=onlyActive?'전체 목록':'입력분만';
 $('toggle').textContent=b.blocks.some((v,i)=>visible[i].length&&!closed.has(v.g))?'전체 접기':'전체 펼치기';
 $('toggle').disabled=!visible.some(x=>x.length);
 syncTotals(b);highlight();
}
function highlight(){
 let current=document.querySelector('.block');
 for(const el of document.querySelectorAll('.block'))if(el.getBoundingClientRect().top<156)current=el;
 if(window.scrollY>0&&window.innerHeight+window.scrollY>=document.documentElement.scrollHeight-3)current=document.querySelector('#sections .block:last-child')||current;
 const prev=$('nav').querySelector('.on');
 for(const el of document.querySelectorAll('.navItem'))el.classList.toggle('on',current?.id==='g'+el.dataset.jump);
 if(prev!==$('nav').querySelector('.on'))placeNav()
}
window.addEventListener('scroll',highlight,{passive:true});
function changed(){state.example=false;persist();render()}
function clearFilter(){gridQuery='';onlyActive=false;$('filterRows').value=''}
function jump(g){
 const i=groups.indexOf(g);
 if(!$('g'+i)||closed.has(g)||gridQuery||onlyActive){clearFilter();closed.delete(g);render()}
 $('g'+i)?.scrollIntoView({block:'start'})
}
function remove(id){
 const r=find(id),links=state.rows.filter(m=>m.parent===id);
 if(!confirm(links.length?`${r.name} 및 연결한 마감 ${links.length}건을 함께 삭제할까요?`:`${r.name} 항목을 삭제할까요?`))return;
 state.rows=state.rows.filter(x=>x.uid!==id&&x.parent!==id);changed()
}
function openGridRow(id){
 const r=lookup(id);if(!r)return;
 const d=cat.get(r.id),entry={...r};
 if(r.parent&&find(r.parent)?.idle)return notify('먼저 연결된 집기의 수량을 입력하세요.');
 if(r.idle){
  entry.idle=false;
  if(d?.mode==='partition')Object.assign(entry,{mode:'partition',autoH:true,length:1,height:state.height/1000});
  else if(state.area&&['waste-area','fl-demodeco','electric','clean','ceiling','175'].includes(r.id))entry.mode='floor';
  else if(state.area&&d?.topcoat&&r.group!=='벽 마감'&&!state.rows.some(x=>!isIdle(x)&&x.group===r.group&&topcoat(x)))entry.mode='floor';
  else if(d?.topcoat&&r.group==='벽 마감'&&!state.rows.some(x=>!isIdle(x)&&x.group===r.group&&topcoat(x))&&state.rows.some(z=>!isIdle(z)&&['wall','126','94'].includes(z.id)))entry.mode='paintNet';
 }
 edit(entry,!!find(id))
}
$('filterRows').oninput=e=>{if(e.isComposing)return;gridQuery=normalized(e.target.value);closed.clear();render();window.scrollTo(0,0)};
$('filterRows').oncompositionend=e=>$('filterRows').oninput(e);
$('only').onclick=()=>{onlyActive=!onlyActive;gridQuery='';$('filterRows').value='';closed.clear();render();window.scrollTo(0,0)};
$('toggle').onclick=()=>{closed=$('toggle').textContent==='전체 접기'?new Set(groups):new Set();render()};
$('mobTotal').onclick=()=>$('right').scrollIntoView();
$('pick').onclick=$('mobAdd').onclick=()=>choose('');
$('workspace').addEventListener('click',e=>{
 const el=e.target.closest('button');if(!el)return;const k=el.dataset;
 if(k.unfilter){clearFilter();render();return}
 if(k.swap){const old=find(k.swap);if(old)return choose(old.group,'','',old.uid);return}
 if(k.jump!=null)jump(groups[k.jump]);
 if(k.costTrade)jump(k.costTrade);
 if(k.collapse!=null){
  const g=groups[k.collapse];closed.has(g)?closed.delete(g):closed.add(g);render()
 }
 if(k.add!=null)choose(groups[k.add]||'');
 if(k.edit)openGridRow(k.edit);
 if(k.finish)choose(Z,k.finish)
});
$('sections').addEventListener('focusin',e=>{if(e.target.dataset.field){e.target.value=e.target.value.replaceAll(',','');e.target.select()}});
function redisplay(r){
 const tr=document.querySelector('tr[data-uid="'+r.uid+'"]');if(!tr)return;
 const x=rowMeasure(r);tr.className=trClass(x);
 tr.querySelector('.lab').textContent=amount(x,'labor');
 tr.querySelector('.mat').textContent=amount(x,'material');
 tr.querySelector('.sum strong').textContent=cellSum(x);
 tr.querySelector('.meta').textContent=infoText(r,x);
 const qty=tr.querySelector('input.qty');if(qty!==document.activeElement)qty.value=x.qty?fmt(x.qty):'';
 for(const el of tr.querySelectorAll('input'))el.disabled=!!(x.skip||r.parent&&find(r.parent)?.idle);
}
function acceptInput(el){
 const k=el.dataset.field,r=lookup(el.dataset.row),txt=el.value.replaceAll(',','').trim();
 if(!r)return;
 const bad=!/^\d*(?:\.\d{0,6})?$/.test(txt)||txt==='.'||+txt>(k==='qty'?1e5:1e9)||((k!=='qty'||isCount(r.unit))&&!Number.isInteger(+txt));
 el.setCustomValidity(bad?'수량과 단가를 확인하세요. 단가와 개수는 정수로 입력합니다.':'');
 if(bad){el.reportValidity();return}
 if(!find(r.uid)){state.rows.push(r);pool.delete(r.uid)}
 if(k==='qty'){r.mode='direct';r.count=1;r.idle=+txt===0;r.qty=+txt}
 else{r[k]=+txt;r.custom=true}
 const switched=exclusiveWaste(r);
 for(const z of switched)redisplay(z);
 state.example=false;persist();$('badge').textContent='';
 const b=budget();syncTotals(b);redisplay(r);
 for(const z of state.rows)if(z!==r&&(z.parent===r.uid||z.mode==='paintNet'))redisplay(z)
}
$('sections').addEventListener('input',e=>{if(e.target.dataset.field)acceptInput(e.target)});
$('sections').addEventListener('focusout',e=>{
 const el=e.target,k=el.dataset.field;if(!k)return;
 const r=lookup(el.dataset.row);if(!r)return;
 if(!el.validity.valid){el.setCustomValidity('');notify('범위를 벗어난 값은 적용하지 않았습니다.')}
 const value=k==='qty'?rowMeasure(r).qty:r[k];el.value=k==='qty'&&!value?'':fmt(value)
});
$('sections').addEventListener('keydown',e=>{
 const el=e.target,k=el.dataset.field;if(!k||e.key!=='Enter'||e.isComposing)return;
 e.preventDefault();const fields=Array.from($('sections').querySelectorAll('input[data-field="'+k+'"]:enabled')).filter(e=>!e.closest('[hidden]'));
 const go=fields[fields.indexOf(el)+(e.shiftKey?-1:1)];
 if(go){go.focus({preventScroll:true});go.scrollIntoView({block:'nearest'})}else el.blur()
});

$('rate').oninput=e=>{const t=e.target;if(t.value!==''&&t.validity.valid){state.rate=+t.value;state.example=false;$('badge').textContent='';persist();showAmounts(budget())}else if(t.value!=='')t.reportValidity()};
$('rate').onblur=e=>e.target.value=state.rate;

const dialog=$('dialog'),body=$('dlgBody');
function modal(title,html){
 $('dlgTitle').textContent=title;body.innerHTML=html;
 if(!dialog.open)dialog.showModal();dialog.scrollTop=0
}
$('close').onclick=()=>dialog.close();
const footer=(save,back='취소',remove=false)=>`<div class="dialogFoot">${remove?'<button type="button" class="danger" id="delete">항목 삭제</button>':''}<button id="cancel" type="button">${back}</button><button class="primary" id="apply" type="submit">${save}</button></div>`;
const field=(k,title,v,type='text',extra='',cls='')=>`<label class="${cls}">${title}<input id="f-${k}" name="${k}" type="${type}" value="${esc(v)}" ${extra} maxlength="180"></label>`;
const number=(k,t,v,max=1e5,step='any',min=0)=>field(k,t,v,'number',`required min="${min}" step="${step}" max="${max}"`);
const sel=(k,t,arr,v,cls='full')=>`<label class="${cls}">${t}<select id="f-${k}" name="${k}">${arr.map(([x,l])=>opt(x,l,v)).join('')}</select></label>`;
const check=(k,t,v)=>`<label class="full check"><input type="checkbox" name="${k}" id="f-${k}" ${v?'checked':''}>${t}</label>`;
const textArea=(k,t,v)=>`<label class="full">${t}<textarea name="${k}" id="f-${k}" maxlength="600">${esc(v)}</textarea></label>`;
const planes=['벽','바닥','천장'];
const planeGroup=g=>planes.find(p=>g===p+' 마감'||g===p+' 바탕');
const surfaceUnit=u=>u==='평'||u==='㎡';
const topcoat=r=>!!cat.get(r.id)?.topcoat&&surfaceUnit(r.unit);
const wallAreas=r=>r.group==='벽 마감'||(r.group==='벽 바탕'&&r.id!=='wall');
function sampleSurfaces(){
 const full=id=>item(id,82.645,{mode:'floor'});
 return {...blank(),example:true,name:'미용실 마감 공사',surfaceExample:true,area:25,
 memo:'바닥과 천장은 전용면적, 벽은 실측 가정 30㎡ 기준입니다. 벽·천장 보드 신설과 설비 등 다른 공종은 제외했습니다.',
 rows:[full('fl-demodeco'),item('w-primer',30),item('w-stucco',30),full('175'),full('fl-marmo'),full('c-primer'),full('c-euro')]}
}
function withSurface(old,d){
 const x=measure(old);
 const q=old.unit===d.unit?x.qty:old.unit==='평'?+(x.qty/.3025).toFixed(4):+(x.qty*.3025).toFixed(6);
 const r=item(d.id,q,{uid:old.uid,remark:old.remark||''});
 if(['paintNet','floor','rect','partition'].includes(old.mode)){
  r.mode=old.mode;
  for(const k of ['length','width','height','autoH','count'])if(old[k]!=null)r[k]=old[k]
 }
 if(old.id===d.id)return {...old};
 return r
}
function watchSurface(b){
 let warnings=[];
 for(const p of planes){
  const coats=b.act.filter(x=>x.r.group===p+' 마감'&&topcoat(x.r));
  const m2=coats.reduce((s,x)=>s+x.qty*(x.r.unit==='평'?3.3058:1),0);
  if(coats.length>1&&(p==='벽'||!state.area||m2>state.area*3.3058+.02))warnings.push(p+' 마감이 '+coats.length+'건입니다. 같은 면을 바꾸려면 ‘마감 변경’을 사용하세요. 구간이 다르면 수량을 확인하세요.');
 }
 const ids=new Set(b.act.map(x=>x.r.id));
 if(ids.has('ceiling')&&ids.has('127'))warnings.push('천장 석고 2P 단가에 목상이 포함됩니다. 별도 천장 목재 하지는 다른 구간인지 확인하세요.');
 if(ids.has('fl-polish')&&ids.has('fl-grind'))warnings.push('콘크리트 폴리싱 구간과 바닥 연삭 면적이 겹치지 않는지 확인하세요.');
 if(ids.has('fl-demodeco')&&ids.has('26'))warnings.push('데코타일 철거와 일반 바닥재 철거에 같은 면적이 중복되지 않았는지 확인하세요.');
 if(ids.has('electric')&&['74','75','211','212','213'].some(id=>ids.has(id)))warnings.push('기본 전기·LED 조명과 2차 기구를 함께 합산했습니다. 기본 단가에 포함된 기구가 있는지 확인하세요.');
 if(ids.has('fl-water')&&(ids.has('62')||ids.has('waterproof-commercial')))warnings.push('방수 공정에 같은 시공 면적이 중복으로 들어갔는지 확인하세요.');
 if(ids.has('porcelain')&&(ids.has('tile600')||ids.has('tileInstall')))warnings.push('포세린 타일 단가에는 본품과 붙임이 포함됩니다. 같은 면의 타일 본품·압착 시공을 중복 합산하지 마세요.');
 $('surfaceWarnings').innerHTML=warnings.length?'<div class="notice">'+warnings.map(w=>'<p>'+esc(w)+'</p>').join('')+'</div>':''
}
function choose(group='',parent='',query='',from='',plane=''){
 const par=find(parent),source=find(from),now=source&&measure(source);
 const target=source?.group||plane;
 const allowed=par||target?new Set(DETAIL_CATALOG.filter(d=>par?d.group===Z:d.group===target&&d.topcoat).map(d=>d.trade)):null;
 const selected=allowed&&!allowed.has(group)?'':group;
 let family='';
 modal(source?source.group+' 변경':par?bodyName(par)+' 마감 추가':target?target+' 추가':group?group+' 항목 추가':'견적 항목 추가',`
 ${source?`<div class="current"><strong>${esc(source.name)} · ${fmt(now.qty)}${source.unit}</strong><span>${fmt(now.total)}원</span></div><p class="fnotes">기존 면적과 바탕 작업을 유지하고 마감 한 건만 교체합니다. 금액은 관리비·부가세 전 기준입니다.</p>`:''}
 <div class="searchTop"><input id="q" type="search" aria-label="항목 검색" placeholder="스타코, 유럽미장, 마모륨 등" value="${esc(query)}"><select id="filter" aria-label="공정 선택">${opt('','전체 공정',selected)}${workTypeOptions(selected,allowed)}</select></div>
 <div id="families"></div>
 <div class="flex" style="margin-top:10px"><small id="hits"></small><button class="plain" id="custom">${source?'+ 다른 구간 추가':'+ 직접 작성'}</button></div>
 <div class="find" id="find"></div><small>기본단가 · 인건비와 자재비의 합계</small>`);
 const queryKey=s=>s.toLowerCase().replace(/[\s·]/gu,'').replace(/목작업/g,'목공').replace(/헤베/g,'㎡').replace(/오브젝트/g,'집기').replace(/천정/g,'천장').replace(/벽체|벽면/g,'벽').replace(/스터코|스투코/g,'스타코');
 function list(){
  const g=$('filter').value,t=queryKey($('q').value);
  const relevant=DETAIL_CATALOG.filter(d=>(!g||g===d.trade||(!par&&!target&&g==='목공'&&d.alt))&&(!par||d.group===Z)&&(!target||d.group===target&&d.topcoat));
  const fams=[...new Set(relevant.map(d=>d.family).filter(Boolean))];
  $('families').innerHTML=target&&fams.length>1?['',...fams].map(f=>`<button class="chip" aria-pressed="${family===f}" data-family="${esc(f)}">${esc(f||'전체')}</button>`).join(''):'';
  const list=relevant.filter(d=>(!family||d.family===family)&&(!t||queryKey([d.name,d.trade,d.zone||d.sub,d.group,d.alias||'',d.desc,d.family||'',d.alt?'목공 가구팀':'',d.group===F?'제작가구 집기':''].join(' ')).includes(t)));
  const order=['w-stucco','w-euro','w-micro','c-stucco','c-euro','c-micro','fl-marmo','fl-wood','fl-polish'];
  const rank=d=>order.includes(d.id)?order.indexOf(d.id):30;
  list.sort((a,b)=>groups.indexOf(a.trade)-groups.indexOf(b.trade)||rank(a)-rank(b));
  $('find').innerHTML=list.map(d=>{
    const current=d.id===source?.id,change=source&&measure(withSurface(source,d));
    const onsite=g==='목공'&&d.alt,unitCost=onsite?d.alt[0]+d.alt[1]:d.labor+d.material;
    const amount=change?change.total-now.total:0;
    const difference=!change||current||change.problem?'':`<small class="${amount>0?'lab':'mat'}">${amount>0?'+':''}${fmt(amount)}원</small>`;
    return `<button class="result flex" data-id="${esc(d.id)}" ${current?'disabled':''}><span><strong>${esc(d.name)}${current?' · 현재 적용':''}</strong><small>${onsite?'현장 목공':d.trade}${d.alt?' · 제작 방식 선택':''} · ${esc(d.desc)}</small></span><span class="rates"><b>${unitCost?fmt(unitCost)+'원/'+esc(d.unit):'별도 견적'}</b>${difference}</span></button>`
  }).join('')||'<div class="empty">일치하는 항목이 없습니다. 분류와 검색어를 확인하세요.</div>';
  $('find').scrollTop=0;$('hits').textContent=fmt(list.length)+'개 항목'+(source?' · 단가와 총액 차이':'')
 }
 const again=()=>{const g=$('filter').value,t=$('q').value;return ()=>choose(g,parent,t,from,plane)};
 $('filter').onchange=()=>{family='';list()};$('q').oninput=()=>{family='';list()};
 $('families').onclick=e=>{const b=e.target.closest('[data-family]');if(!b)return;family=b.dataset.family;$('q').value='';list()};
 $('find').onclick=e=>{
  const button=e.target.closest('[data-id]');if(!button)return;
  const d=cat.get(button.dataset.id);
  if(source)return edit(withSurface(source,d),true,again(),source);
  const r=item(d.id);const p=find(parent);
  if($('filter').value==='목공'&&d.alt){r.method='wood';[r.labor,r.material]=d.alt}
  if(p)r.parent=p.uid;
  if(d.mode==='partition')Object.assign(r,{mode:'partition',height:state.height/1000,autoH:true,length:1});
  const extra=d.topcoat&&state.rows.some(v=>!isIdle(v)&&v.group===d.group&&topcoat(v));
  if(extra)r.qty=0;
  else if(state.area&&(['ceiling','paintCeiling','porcelain','deco','electric','clean','fl-demodeco','175'].includes(r.id)||(d.topcoat&&['바닥 마감','천장 마감'].includes(d.group))))r.mode='floor';
  else if(d.group==='벽 마감'&&d.topcoat&&state.rows.some(z=>['wall','126','94'].includes(z.id)))r.mode='paintNet';
  else if(planeGroup(d.group)&&surfaceUnit(d.unit))r.qty=0;
  if(p?.unit==='m'&&r.unit==='m')r.mode='linked';
  if(p?.unit==='대'&&r.id==='fmirror')Object.assign(r,{mode:'surface',length:.6,width:1.2,faces:p.id==='mirror2'?2:1});
  edit(r,false,again())
 };
 $('custom').onclick=()=>{
  if(source)return choose('','','','',source.group);
  const t=$('filter').value||(par?'인테리어 필름':target?'도장':'제작가구');
  edit(customItem(t,parent,!!par,target),false,again())
 };
 list();if(matchMedia('(min-width:761px)').matches)$('q').focus()
}
function edit(r,existing,back,source=null){
 const d=cat.get(r.id),free=!d,orig=r.uid,changes={};
 if(existing&&r.mode!=='direct')r.qty=measure(r).qty;
 const cache=()=>{if(r.method)changes[r.method]=[r.labor,r.material]};
 function paint(){
  const linked=find(r.parent),bodyItem=r.group===F,fin=r.group===Z;
  const modes=[['direct','수량 직접 입력']];
  if(surfaceUnit(r.unit)){
   modes.push(['rect','가로 × 세로 × 개수']);
   if(!r.group.startsWith('벽 ')||r.mode==='floor')modes.push(['floor','현장 전용면적 연동'])
  }
  if(wallAreas(r)&&surfaceUnit(r.unit))modes.push(['paintNet','벽 석고 + 가벽 양면 자동 합산']);
  if((r.unit==='㎡'||r.group.startsWith('벽 ')&&r.unit==='평'||r.mode==='partition')&&!fin)modes.push(['partition','길이 × 높이 × 개수']);
  if(r.unit==='m')modes.push(['perimeter','사각형 네 변 둘레']);
  if(linked&&fin){
   if(linked.unit==='m'&&r.unit==='m')modes.push(['linked','본체 길이 자동 연동']);
   if(r.unit==='㎡')modes.push(['surface',linked.unit==='m'?'본체 길이 × 높이 × 면수':'가로 × 높이 × 면수 × 본체 수량'])
  }
  if(!modes.some(([x])=>x===r.mode))r.mode='direct';
  const methods=bodyItem&&(d?.alt||free||r.method==='bundle')&&r.method!=='bundle';
  let html='<form id="editForm"><div class="form">';
  if(source)html+='<div class="current full"><strong>기존 '+esc(source.name)+'</strong><span>'+fmt(measure(source).total)+'원</span></div>';
  if(!existing&&d?.topcoat&&state.rows.some(z=>!isIdle(z)&&z.group===r.group&&topcoat(z)))html+='<div class="full notice">다른 구간을 추가합니다. 기존 마감은 유지되므로 이번 구간의 면적만 입력하세요.</div>';
  if(free)html+=sel('trade','공정',groups.map(g=>[g,g]),showTrade(r));
  html+=field('name','항목명',r.name,'text','required','full');
  if(free)html+=field('unit','단위',r.unit,'text','required','full');
  if(bodyItem&&existing){const parts=state.rows.filter(x=>!x.idle&&x.parent===r.uid);if(parts.length)html+='<small class="full">연결 마감 · '+parts.map(x=>esc(x.name)).join(', ')+'</small>'}
  if(d||r.desc)html+=`<div class="full fine">${esc(r.desc||d?.desc)}</div>`;
  if(d?.alt&&(!r.labor&&!r.material||r.method==='bundle'))html+=`<button type="button" class="accent full" id="sampleRate">기본단가로 제작 방식 선택</button>`;
  if(methods){
   html+=`<div class="full formTitle">제작 방식<div class="chooser">${[['wood','현장 목공'],['team','가구팀 제작']].map(([v,t])=>{
    const arr=v===r.method?[r.labor,r.material]:changes[v]||(v==='wood'?d?.alt:d?[d.labor,d.material]:null);
    return `<button type="button" aria-pressed="${v===r.method}" data-method="${v}">${t}<small>${arr?fmt(arr[0]+arr[1])+'원/'+esc(r.unit):'단가 직접 입력'}</small></button>`}).join('')}</div><small>현장 목공은 목공 공정에, 가구팀 제작은 제작가구 공정에 합산합니다.</small></div>`;
  }
  if(bodyItem)html+=check('included','제작 단가에 마감 포함 · 연결된 마감 비용 전부 제외',r.included);
  if(fin)html+=sel('parent','마감 대상',[['','독립 항목으로 계산'],...bodies().map(p=>[p.uid,bodyName(p)+(p.included?' (마감 포함)':'')])],r.parent||'');
  if(fin&&linked)html+=linked.included?'<small class="full">본체에 전체 마감이 포함되어 있습니다. 별도 합산하려면 본체 설정을 변경하세요.</small>':check('bundled','이 마감만 제작 단가에 포함 · 별도 금액 제외',r.bundled);
  if(modes.length>1)html+=sel('mode','수량 산출 방식',modes,r.mode);
  if(r.mode==='direct')html+=number('qty','수량 ('+esc(r.unit)+')',r.qty,1e5,isCount(r.unit)?1:'any',isCount(r.unit)?1:.000001);
  if(['rect','partition','perimeter'].includes(r.mode)){
   html+=number('length',r.mode==='partition'?'길이 (m)':'가로 (m)',r.length??1,1000,'any',.000001);
   if(r.mode==='partition'){
    html+=number('height','높이 (m)',r.autoH?state.height/1000:r.height??state.height/1000,30,'any',.000001)+check('autoH','현장 층고 '+fmt(state.height)+'mm 연동',r.autoH);
   }else html+=number('width','세로 (m)',r.width??1,1000,'any',.000001);
   html+=number('count','동일 규격 수량',r.count??1,1000,1,1)
  }
  if(r.mode==='surface'){
   if(linked?.unit!=='m')html+=number('length','한 면 가로 (m)',r.length??1,1000,'any',.000001);
   html+=number('width','높이 또는 폭 (m)',r.width??1,1000,'any',.000001)+number('faces','동일 규격 면수',r.faces??(linked.id==='mirror2'?2:1),1000,1,1)
  }
  if(r.mode==='floor')html+=`<small class="full">현장 전용면적 ${fmt(state.area)}평 · 현장 정보에서 변경</small>`;
  html+='</div><div class="form">';
  html+=number('labor','인건비 단가 (원)',r.labor,1e9,1)+number('material',r.method==='bundle'?'일괄 단가 (원)':'자재비 단가 (원)',r.material,1e9,1);
  if(r.method==='bundle')html+='<small class="full">일괄 단가는 자재비에 합산합니다. 단가를 분리할 때는 두 칸에 각각 입력하세요.</small>';
  html+=textArea('remark','고객용 비고',r.remark||'')+'</div><div class="calc" id="breakdown"></div><div id="err"></div>'+footer(source?'마감 변경':existing?'수정 적용':'견적에 추가',back?'목록':'취소',existing&&!source)+'</form>';
  modal(source?'마감 변경 확인':existing?'견적 항목 수정':'항목 작성',html);
  const form=$('editForm');
  if($('sampleRate'))$('sampleRate').onclick=()=>{r.method='team';r.labor=d.labor;r.material=d.material;r.desc=d.desc;paint()};
  if($('f-autoH'))$('f-height').readOnly=r.autoH;
  function read(){
   for(const el of form.elements)if(el.name)r[el.name]=el.type==='number'?+el.value:el.type==='checkbox'?el.checked:el.value;
   if(r.mode==='partition'&&r.autoH)r.height=state.height/1000;
   const x=measure(r);
   $('breakdown').innerHTML=x.problem?'수량과 단가를 확인하세요.':x.skip?'본체 단가에 마감이 포함되어 별도 합산하지 않습니다.':`<div class="flex"><b>${esc(x.formula?x.formula+' = ':'')}${fmt(x.qty)}${esc(r.unit)}</b><strong>${fmt(x.total)}원</strong></div><div class="flex"><span class="lab">인건비 ${fmt(x.labor)}원</span><span class="mat">자재비 ${fmt(x.material)}원</span></div>`;
   return x
  }
  read();
  form.oninput=e=>{
   const k=e.target.name;
   read();if(k==='labor'||k==='material'){r.custom=true;const chosen=form.querySelector('[data-method][aria-pressed=true] small');if(chosen)chosen.textContent=fmt(r.labor+r.material)+'원/'+r.unit}
   if(k==='parent'){r.bundled=false;paint();return}
   if(k==='trade'&&r.group!==Z){r.group=groupForTrade(r.trade);r.included=false;r.method=r.group===F?'team':'';if(r.mode==='paintNet'&&!wallAreas(r)){r.mode='direct';r.count=1}}
   if(['mode','parent','trade','autoH'].includes(k))paint()
  };
  form.onchange=e=>{if(e.target.name==='unit')paint()};
  form.querySelectorAll('[data-method]').forEach(btn=>btn.onclick=()=>{
   read();const v=btn.dataset.method;if(v===r.method)return;
   cache();r.method=v;[r.labor,r.material]=changes[v]||(v==='wood'?d?.alt:d?[d.labor,d.material]:null)||[0,0];paint()
  });
  $('cancel').onclick=()=>back?back():dialog.close();
  if(existing&&!source)$('delete').onclick=()=>{remove(r.uid);if(!find(r.uid))dialog.close()};
  form.onsubmit=e=>{
   e.preventDefault();const x=read();
   if(x.problem||!r.name.trim()||!r.unit.trim()||x.qty<=0||!Number.isFinite(x.qty)){
     $('err').innerHTML='<div class="notice">항목명, 단위, 수량과 단가를 입력하세요. 전용면적 연동 시 현장 면적이 필요합니다.</div>';return
   }
   if(existing&&r.group!==F&&state.rows.some(v=>v.parent===orig)){$('err').innerHTML='<div class="notice">연결된 마감의 대상을 먼저 변경하세요.</div>';return}
   r.qty=x.qty;r.idle=false;exclusiveWaste(r);
   if(r.method==='bundle'&&r.labor>0)r.method=d?.alt?'team':'';
   const moved=existing&&tradeOf(find(orig))!==tradeOf(r);
   if(existing)state.rows[state.rows.findIndex(v=>v.uid===orig)]=r;
   else state.rows.push(r);
   closed.delete(tradeOf(r));dialog.close();if(!existing||source||moved)clearFilter();changed();
   if(source)notify(r.name+' 적용 · 기존 마감 한 건을 교체했습니다.');
   if(moved&&!source)notify(r.name+' 항목을 '+tradeOf(r)+' 공정으로 이동했습니다.');
   if(!existing||source||moved){const tr=document.querySelector('tr[data-uid="'+orig+'"]');tr?.scrollIntoView({block:'center'});if(!source&&!moved)notify(r.name+' 항목을 추가했습니다.')}
  }
 }
 paint()
}
$('project').onclick=()=>{
 modal('현장 정보 수정',`<form id="projectForm"><div class="form">${field('name','현장명',state.name,'text','required','full')}${field('client','고객명',state.client)}${field('contact','연락처',state.contact,'tel')}${field('address','현장 주소',state.address,'text','','full')}
 ${number('area','전용면적 (평)',state.area,10000)}${number('height','층고 (mm)',state.height,30000,1,1)}<small class="full">전용면적·층고에 연동된 항목만 수량이 자동 변경됩니다. 실측 수량은 그대로 유지합니다.</small>
 ${field('date','견적일',state.date,'date','required')}${field('moveIn','입주예정일',state.moveIn,'date')}${field('start','착공 예정일',state.start,'date')}${field('end','완료 예정일',state.end,'date')}${textArea('memo','고객용 특기사항',state.memo)}</div>${footer('적용')}</form>`);
 $('cancel').onclick=()=>dialog.close();
 $('projectForm').onsubmit=e=>{e.preventDefault();if($('f-start').value&&$('f-end').value&&$('f-start').value>$('f-end').value){$('f-end').setCustomValidity('완료일이 착공일보다 빠릅니다.');$('f-end').reportValidity();return}
  for(const [k,v] of new FormData(e.target))state[k]=['area','height'].includes(k)?+v:v.trim();
  dialog.close();changed()
 };
 $('projectForm').oninput=()=>$('f-end').setCustomValidity('')
};

// Keep the editor fields and the existing project dialog on the same draft.
const infoFields = [...document.querySelectorAll('#projectInfo [data-info]')];
function syncProjectInfo() {
 const name = state.name || state.address || '새 프로젝트';
 $('title').textContent=name;
 document.querySelectorAll('.shortName').forEach(el=>el.textContent=name);
 $('badge').textContent=state.example?(state.surfaceExample?'마감 예시':'미용실 예시'):'';
 $('facts').textContent=[state.client||'고객 미입력',state.area?fmt(state.area)+'평':'평수 미입력',phaseLabels[phaseOf(state.stage)]].join('　·　');
 for(const input of infoFields) {
  if(document.activeElement!==input)input.value=state[input.dataset.info]||'';
 }
}
for(const input of infoFields){
 input.addEventListener('input',()=>{
  const k=input.dataset.info;
  if(!input.validity.valid)return;
  state[k]=input.type==='number'?Number(input.value):input.value.trim();
  state.example=false;
  persist();
  if(input.type==='number')render();else syncProjectInfo();
 });
 input.addEventListener('blur',()=>{
  if(!input.validity.valid)notify('입력 범위를 확인해 주세요. 직전 값으로 복원했습니다.');
  input.value=state[input.dataset.info]||'';
 });
}
function summaryHtml(b) {
 const body=previewHtml(b);
 const rows=b.blocks.filter(v=>v.total>0).map(v=>'<tr><td>'+esc(alias(v.g))+'</td><td>'+fmt(v.total)+'원</td></tr>').join('');
 return body.replace('상가 공사 견적서','상가 견적 요약서').replace(/<section>[\s\S]*<\/section>/,'<table><tbody>'+rows+'</tbody></table>');
}
let transferring=false, summaryMode=false;
async function openContract(){
 if(transferring)return;
 const b=budget();
 if(b.missing.length)return notify('수량이나 단가가 빠진 '+b.missing.length+'개 항목을 확인해 주세요.');
 if(!b.total)return notify('견적 금액을 입력한 뒤 계약서를 작성해 주세요.');
 if(state.start&&state.end&&state.start>state.end)return notify('준공일이 착공일보다 빠릅니다.');
 transferring=true;
 const panel=$('preview').hidden?$('workspace'):$('preview');
 panel.inert=true;
 try{
  if(saving)await saving;
  if(project.conflict)return notify('다른 곳에서 수정한 견적입니다. 목록에서 다시 열거나 사본을 저장하세요.');
  if(project.dirty||!project.revision)await saveERP(true);
  if(!project.revision||project.dirty||project.busy||project.conflict)return;
  const record=await store.open(project.id);
  if(record.revision!==project.revision||record.total!==b.total){
   return notify('저장된 견적이 변경되었습니다. 목록에서 다시 열어 금액을 확인해 주세요.');
  }
  if(!window.DahamCommercialContract)throw Error('계약서 연결을 불러오지 못했습니다. 새로고침 후 다시 시도하세요.');
  await window.DahamCommercialContract.launch({
   kind:'current',id:project.id,revision:project.revision,name:state.name,
   client:{name:state.client,address:state.address,phone:state.contact,workStart:state.start,workEnd:state.end,moveIn:state.moveIn},
   sections:b.blocks.filter(v=>v.total>0).map(v=>({name:alias(v.g),total:v.total})),
   base:b.base,management:b.management,profit:0,rate:state.rate,vatRate:10,tax:b.tax,total:b.total
  });
 }catch(error){notify(error.message||'계약서로 이동할 수 없습니다.')}
 finally{panel.inert=false;transferring=false}
}
document.querySelectorAll('[data-contract]').forEach(el=>el.onclick=openContract);
document.querySelector('[data-save]').onclick=()=>$('erpSave').click();
document.querySelector('[data-list]').onclick=()=>$('erpList').click();
document.querySelectorAll('[data-scroll]').forEach(el=>el.onclick=()=>$(el.dataset.scroll).scrollIntoView());
document.querySelectorAll('[data-fold]').forEach(el=>el.onclick=()=>{
 closed=el.dataset.fold==='expand'?new Set():new Set(groups);
 render();
});
document.querySelectorAll('[data-preview],[data-summary],[data-print]').forEach(el=>el.onclick=()=>{
 if($('customer').disabled)return notify('수량을 입력한 다음 견적서를 확인해 주세요.');
 showPreview(el.hasAttribute('data-summary'));
 if(el.hasAttribute('data-print')&&!$('preview').hidden)window.print();
});
async function resumeProject(id){
 try{
  const record=await store.open(id);
  reset(parseDoc(record.quote),{id,revision:record.revision});
 }catch{
  await showBoard();notify('연결된 견적을 열 수 없습니다. 프로젝트 목록에서 확인해 주세요.');
 }
}

function previewHtml(b){
 const client=state.client?esc(state.client)+' 고객님':'';
 const period=[state.start,state.end].filter(Boolean).map(esc).join(' ~ ');
 const showrow=x=>{
  const r=x.r,p=find(r.parent);
  const caption=[p?bodyName(p):'',r.group===F?methodName(r):'',r.included?'마감 포함':'',r.id==='mirror2'?fmt(x.qty*2)+'석':'',r.remark].filter(Boolean).map(esc);
  if(r.group===F)for(const c of b.rows.filter(z=>z.r.parent===r.uid&&z.skip))caption.push(esc(c.r.name)+' '+fmt(c.qty)+esc(c.r.unit)+' 포함');
  return `<tr><td><strong>${esc(r.name)}</strong>${caption.length?'<small>'+caption.join(' · ')+'</small>':''}</td><td>${fmt(x.qty)} ${esc(r.unit)}</td></tr>`
 };
 return `<div class="flex"><div class="brand">DAHAM</div><strong>다함 인테리어</strong></div>
 <div class="lead flex"><h1>상가 공사 견적서</h1><div>${esc(state.date)}</div></div>
 <div class="flex"><strong>${esc(state.name||'현장명 미입력')}</strong><b>${client}</b></div>
 <div>${[state.address,state.area?fmt(state.area)+'평':'','층고 '+fmt(state.height)+'mm'].filter(Boolean).map(esc).join(' · ')}</div>
 ${period?'<div>공사 예정 '+period+'</div>':''}
 ${state.example?'<p>미용실 예시 견적 · 실측 및 사양 확정 전</p>':''}
 ${b.blocks.map(v=>{const list=v.list.filter(x=>!x.skip&&!x.problem);if(!list.length)return '';
 return `<section><h2 class="flex"><span>${alias(v.g)}</span><b>${fmt(v.total)}원</b></h2><table><tbody>${list.map(showrow).join('')}</tbody></table></section>`}).join('')}
 <div class="totals">
 ${[['직접공사비',b.base],['일반관리비 ('+fmt(state.rate)+'%)',b.management],['공급가액',b.supply],['부가세 (10%)',b.tax]].map(([k,v])=>`<div class="flex"><span>${k}</span><b>${fmt(v)}원</b></div>`).join('')}
 <div class="flex"><strong>총 견적금액</strong><strong>${fmt(b.total)}원</strong></div>
 ${b.missing.length?`<p>별도 협의 · 금액 미포함<br>${b.missing.map(x=>esc(x.r.name)).join(', ')}</p>`:''}
 ${state.memo?`<p>${esc(state.memo)}</p>`:''}
 <p><small>현장 실측, 자재 사양 및 공사 범위에 따라 금액이 달라질 수 있습니다.</small></p></div>`
}
let scrollPos=0;
$('customer').onclick=()=>showPreview(false);
function showPreview(summary){
 const b=budget();if(!b.act.length)return;
 summaryMode=summary;
 if(b.missing.length&&!confirm('금액이 확정되지 않은 항목 '+b.missing.length+'건을 별도 협의로 표기하고 제외할까요?')){summaryMode=false;return}
 scrollPos=scrollY;$('paper').classList.toggle('compactQuote',b.act.length<=8);$('paper').innerHTML=summaryMode?summaryHtml(b):previewHtml(b);$('workspace').hidden=true;$('preview').hidden=false;window.scrollTo(0,0)
}
$('back').onclick=()=>{summaryMode=false;$('workspace').hidden=false;$('preview').hidden=true;window.scrollTo(0,scrollPos);$('paper').innerHTML=''};
window.addEventListener('beforeprint',()=>{if(!board.hidden)return;$('paper').classList.toggle('compactQuote',budget().act.length<=8);$('paper').innerHTML=summaryMode?summaryHtml(budget()):previewHtml(budget())});
$('print').onclick=()=>window.print();
$('surfaceExample').onclick=()=>{if(overwrite())reset(state.example&&state.surfaceExample?demo():sampleSurfaces())};
$('sample').onclick=$('sample2').onclick=()=>{if(overwrite())reset(demo())};
$('new').onclick=startNew;
$('save').onclick=()=>{
 const data=JSON.stringify(state,null,2);
 const url=URL.createObjectURL(new Blob([data],{type:'application/json;charset=utf-8'}));
 const a=document.createElement('a');a.href=url;a.download='다함_상가상세견적_'+(state.name||'현장').replace(/[^\w가-힣.-]/gu,'_').slice(0,55)+'_'+state.date+'.json';
 document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1500);notify('이 화면의 불러오기에서 이어서 작성할 수 있습니다.')
};
$('restore').onclick=()=>{$('import').value='';$('import').click()};
$('import').onchange=async e=>{
 const file=e.target.files[0];if(!file)return;
 try{if(file.size>4000000)throw Error();const raw=JSON.parse(await file.text());
 if(String(raw.version).startsWith('daham-quick'))return notify('문장 가견적에서 불러온 뒤 상세 견적서로 옮겨 주세요.');
 const safe=parseDoc(raw);if(overwrite()){reset(safe);notify('상세 견적을 불러왔습니다.')}}
 catch{notify('상가 상세 견적서에서 저장한 JSON 파일을 선택하세요.')}
};
$('startup').hidden=true;
init();

}
function showLoadError(){
 document.getElementById('workspace').hidden=true;
 document.getElementById('projectBoard').hidden=true;
 const panel=document.getElementById('startup');
 panel.hidden=false;
 panel.querySelector('p').textContent='상가 단가표를 열지 못했습니다. 로그인과 인터넷 연결을 확인한 후 다시 시도해 주세요.';
 document.getElementById('startupActions').hidden=false;
}
if(window.DahamCommercialStore)window.DahamCommercialStore.ready.then(startCommercialEditor).catch(showLoadError);
else showLoadError();
