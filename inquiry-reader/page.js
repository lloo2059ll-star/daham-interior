(function(){
  'use strict';
  const api=window.DAHAM_INQUIRY_READER;
  const byId=id=>document.getElementById(id);
  const form=byId('login'),reader=byId('reader'),list=byId('inquiries'),status=byId('status');
  const summary=byId('summary'),next=byId('next'),previous=byId('previous'),reload=byId('refresh'),logout=byId('logout'),signIn=byId('sign-in');
  let offset=0,busy=false;
  const show=(msg)=>{status.textContent=msg;};
  function clear(){
    list.replaceChildren();
    summary.textContent='';
    reader.hidden=true;
    form.hidden=false;
    offset=0;
  }
  const states={ready:'발송 가능',pending:'발송 대기',sending:'발송 처리 중',accepted:'솔라피 정상 접수',failed:'발송 실패(재시도 금지)',uncertain:'발송 결과 확인 필요(재시도 금지)',suppressed:'중복/권한으로 차단',expired:'발송 가능 시간 경과',disabled:'발송 기능 비활성',ineligible:'발송 대상 아님'};
  async function render(rows){
    let statuses=[];
    try{statuses=await api.smsStatus(rows.map(row=>row.id));}catch(e){}
    const smsById=new Map(statuses.map(row=>[row.inquiry_id,row]));
    list.replaceChildren();
    for(const row of rows){
      const article=document.createElement('article');
      const title=document.createElement('h3');
      title.textContent=row.site_name||'현장 미기재';
      article.append(title);
      const fields=[
        ['접수일',row.created_at],['문의 번호',row.id],['경로',row.source_channel],
        ['평형',row.area],['예산',row.budget],['입주 예정일',row.move_date],['문의 내용',row.message]
      ];
      for(const [label,value] of fields){
        const p=document.createElement('p');
        const strong=document.createElement('strong');
        strong.textContent=label+': ';
        const detail=document.createElement('span');
        detail.textContent=value==null||value===''?'미기재':String(value);
        p.append(strong,detail);
        article.append(p);
      }
      const info=smsById.get(row.id);
      if(info){
        const section=document.createElement('section');
        const state=document.createElement('p'); state.textContent='문자 상태: '+(states[info.state]||'확인 필요');
        section.append(state);
        if(info.state==='ready'){
          const label=document.createElement('label'); label.textContent='상담 접수 안내 문자';
          const box=document.createElement('textarea'); box.rows=6; box.maxLength=2000;
          box.value='안녕하세요, 다함 인테리어입니다. 견적 문의 감사드립니다. 접수 내용 확인 후 연락드리겠습니다.';
          label.append(box);
          const cardLabel=document.createElement('label');const card=document.createElement('input');card.type='checkbox';card.checked=info.card_available===true;card.disabled=!info.card_available;cardLabel.append(card,document.createTextNode('회사 명함 이미지 첨부(MMS)'));
          const size=document.createElement('p');
          const button=document.createElement('button'); button.type='button'; button.textContent='문자 발송 요청';
          const update=()=>{const bytes=new TextEncoder().encode(box.value.trim()).length; size.textContent=(card.checked?'MMS':bytes>90?'LMS':'SMS')+' · '+bytes+'/2000 bytes · 등록된 문의 연락처로만 발송';button.disabled=bytes===0||bytes>2000;};
          box.addEventListener('input',update); card.addEventListener('change',update); update();
          const confirmText=document.createElement('p'); confirmText.textContent='해당 문의에 대한 첫 접수 안내만 발송하세요. 발송 후 재발송할 수 없습니다.';
          button.addEventListener('click',async()=>{
            if(busy||button.disabled||!window.confirm('이 문의에 입력하신 안내 문자를 1건 발송 요청하시겠습니까?'))return;
            busy=true;button.disabled=true;box.disabled=true;state.textContent='발송 요청 중…';
            try{const result=await api.requestSms(row.id,box.value,card.checked);state.textContent='문자 상태: '+(states[result]||'확인 필요');label.remove();cardLabel.remove();button.remove();size.remove();confirmText.remove();show('발송 요청이 접수되었습니다. 새로 고침하여 발송 상태를 확인하세요.');}
            catch(e){state.textContent='발송 요청 결과 확인 필요. 새로 고침 후 상태를 확인하세요.';show(state.textContent);}
            finally{busy=false;}
          });
          section.append(label,cardLabel,size,confirmText,button);
        }
        article.append(section);
      }
      list.append(article);
    }
    summary.textContent=rows.length?('조회 결과 '+(offset+1)+'~'+(offset+rows.length)+'건'):'조회된 문의가 없습니다.';
    previous.disabled=offset===0;
    next.disabled=rows.length<100||offset>=10000;
    reader.hidden=false;
    form.hidden=true;
  }
  form.addEventListener('submit',async e=>{
    e.preventDefault();
    if(busy) return;
    busy=true; signIn.disabled=true;
    show('로그인 및 조회 권한 확인 중…');
    const email=form.elements.email.value,password=form.elements.password.value;
    form.elements.password.value='';
    try{
      offset=0; await render(await api.login(email,password));
      form.reset(); show('');
    }catch(error){ clear(); show(error.message); }
    finally{ busy=false; signIn.disabled=false; }
  });
  async function fetchPage(wanted){
    if(busy) return;
    busy=true; reload.disabled=true; previous.disabled=true; next.disabled=true;
    list.replaceChildren(); summary.textContent='';
    show('문의 조회 중…');
    try{ const rows=await api.refresh(wanted); offset=wanted; await render(rows); show(''); }
    catch(error){clear(); show(error.message);}
    finally{busy=false;reload.disabled=false;}
  }
  previous.addEventListener('click',()=>fetchPage(Math.max(0,offset-100)));
  next.addEventListener('click',()=>fetchPage(Math.min(10000,offset+100)));
  reload.addEventListener('click',()=>fetchPage(offset));
  logout.addEventListener('click',async()=>{
    if(busy) return;
    busy=true;clear();show('로그아웃되었습니다.');
    try{await api.logout();}finally{busy=false;}
  });
  // A restored page must not display previous inquiry data without reauth.
  window.addEventListener('pageshow',e=>{if(e.persisted){clear();api.logout();}});
})();
