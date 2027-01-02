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
    let addressFlags=[];
    try{addressFlags=await api.addressPresence(rows.map(row=>row.id));}catch(e){}
    const addressById=new Map(addressFlags.map(row=>[row.inquiry_id,row.address_detail_provided]));
    let appointments=[];
    try{appointments=await api.appointmentStatus(rows.map(row=>row.id));}catch(e){}
    const appointmentById=new Map(appointments.map(row=>[row.inquiry_id,row]));
    let requests=[];
    try{requests=await api.appointmentRequests(rows.map(row=>row.id));}catch(e){}
    const requestById=new Map(requests.map(row=>[row.inquiry_id,row]));
    list.replaceChildren();
    for(const row of rows){
      const article=document.createElement('article');
      const title=document.createElement('h3');
      title.textContent=row.site_name||'현장 미기재';
      article.append(title);
      const fields=[
        ['접수일',row.created_at],['문의 번호',row.id],['경로',row.source_channel],
        ['상세주소',addressById.get(row.id)===true?'제공됨':addressById.get(row.id)===false?'없음':'확인 필요'],['평형',row.area],['예산',row.budget],['입주 예정일',row.move_date],['문의 내용',row.message]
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
          const linkLabel=document.createElement('label'),link=document.createElement('input');link.type='checkbox';link.checked=false;link.disabled=info.link_available!==true;linkLabel.hidden=link.disabled;linkLabel.append(link,document.createTextNode('고객이 상담·실측 희망시간을 직접 입력하는 1회용 링크 추가 (확정 예약 아님 · 72시간 유효)'));
          const size=document.createElement('p');
          const button=document.createElement('button'); button.type='button'; button.textContent='문자 발송 요청';
          const update=()=>{const baseBytes=new TextEncoder().encode(box.value.trim()).length,bytes=baseBytes+(link.checked?84:0); size.textContent=(card.checked?'MMS':bytes>90?'LMS':'SMS')+' · '+bytes+'/2000 bytes · 등록된 문의 연락처로만 발송';button.disabled=baseBytes===0||bytes>2000;};
          box.addEventListener('input',update); card.addEventListener('change',update); link.addEventListener('change',update); update();
          const confirmText=document.createElement('p'); confirmText.textContent='해당 문의에 대한 첫 접수 안내만 발송하세요. 발송 후 재발송할 수 없습니다.';
          button.addEventListener('click',async()=>{
            if(busy||button.disabled||!window.confirm(link.checked?'고객 일정 입력 링크를 포함한 안내 문자를 1건 발송 요청하시겠습니까? 링크는 확정 예약이 아닙니다.':'이 문의에 입력하신 안내 문자를 1건 발송 요청하시겠습니까?'))return;
            busy=true;button.disabled=true;box.disabled=true;state.textContent='발송 요청 중…';
            try{const result=await api.requestSms(row.id,box.value,card.checked,link.checked);state.textContent='문자 상태: '+(states[result]||'확인 필요');label.remove();cardLabel.remove();linkLabel.remove();button.remove();size.remove();confirmText.remove();show('발송 요청이 접수되었습니다. 새로 고침하여 발송 상태를 확인하세요.');}
            catch(e){state.textContent='발송 요청 결과 확인 필요. 새로 고침 후 상태를 확인하세요.';show(state.textContent);}
            finally{busy=false;}
          });
          section.append(label,cardLabel,linkLabel,size,confirmText,button);
        }
        article.append(section);
      }
      const pending=requestById.get(row.id);
      if(pending&&pending.state!=='confirmed'){
        const section=document.createElement('section'),info=document.createElement('p');
        const formatRequest=r=>[r.requested_date||'날짜 미정',r.requested_time?String(r.requested_time).slice(0,5):'시간 미정',r.method==='site'?'현장 실측':r.method==='office'?'사무실 상담':'방법 미정'].join(' · ');
        info.textContent=pending.state==='pending'?'고객 회신 기반 요청 (확정 전): '+formatRequest(pending):'고객 회신 내용 기반 상담/실측 요청 등록 (확정 전)';
        section.append(info);
        if(pending.state==='not_recorded'){
          const makeField=(title,type)=>{const label=document.createElement('label'),input=document.createElement('input');label.textContent=title;input.type=type;label.append(input);return {label,input};};
          const date=makeField('희망 날짜 (회신에 없으면 비움)','date'),time=makeField('희망 시간 (한국 시간 · 14:00 이후, 미정이면 비움)','time');
          time.input.min='14:00';time.input.step='60';
          const methodLabel=document.createElement('label'),method=document.createElement('select');methodLabel.textContent='상담 방식';
          for(const [value,text] of [['','미정'],['site','현장 실측'],['office','사무실 상담']]){const option=document.createElement('option');option.value=value;option.textContent=text;method.append(option);}
          methodLabel.append(method);
          const address=makeField('고객이 회신한 정확한 현장 주소 (모르면 비움)','text'),detail=makeField('고객이 회신한 상세 주소 (모르면 비움)','text');
          address.input.maxLength=300;detail.input.maxLength=200;
          const addressFields=document.createElement('details'),addressSummary=document.createElement('summary');
          addressSummary.textContent=addressById.get(row.id)===true?'기존 상세주소 있음 · 고객이 새 주소를 회신한 경우만 입력':'현장 상세주소 (고객이 확인한 경우만 입력)';
          addressFields.append(addressSummary,address.label,detail.label);addressFields.hidden=true;
          method.addEventListener('change',()=>{addressFields.hidden=method.value!=='site';if(addressFields.hidden){address.input.value='';detail.input.value='';}});
          const attestLabel=document.createElement('label'),attest=document.createElement('input');attest.type='checkbox';attestLabel.append(attest,document.createTextNode('실제 고객 회신에 포함된 내용만 입력했습니다. 최종 확정은 아닙니다.'));
          const button=document.createElement('button');button.type='button';button.textContent='피클 상담/실측 요청 등록';
          button.addEventListener('click',async()=>{
            if(busy||button.disabled||!attest.checked||!time.input.reportValidity()||!date.input.reportValidity())return;
            if(!date.input.value&&!time.input.value&&!method.value){show('고객이 회신한 날짜, 시간 또는 상담 방식 중 하나 이상을 입력하세요.');return;}
            if(Boolean(address.input.value.trim())!==Boolean(detail.input.value.trim())){show('현장 주소와 상세주소는 함께 입력하거나 모두 비워 주세요.');return;}
            if(!window.confirm('실제 고객 회신 내용을 확정 전 요청으로 1회 기록하시겠습니까? 등록 후 피클이 수정할 수 없습니다.'))return;
            busy=true;button.disabled=true;
            try{
              await api.submitAppointmentRequest(row.id,{date:date.input.value,time:time.input.value,method:method.value,address:address.input.value.trim(),detail:detail.input.value.trim(),attested:attest.checked});
              info.textContent='피클 등록 · 고객 회신 기반 요청 (확정 전): '+formatRequest({requested_date:date.input.value,requested_time:time.input.value,method:method.value});
              for(const el of [date.label,time.label,methodLabel,addressFields,attestLabel,button])el.remove();
              show('요청을 기록했습니다. 확정 일정은 아닙니다.');
            }catch(e){show('요청 등록 결과를 확인하려면 새로 고침하세요.');}
            finally{busy=false;}
          });
          section.append(date.label,time.label,methodLabel,addressFields,attestLabel,button);
        }
        article.append(section);
      }
      const appointment=appointmentById.get(row.id);
      if(appointment){
        const section=document.createElement('section'), info=document.createElement('p');
        const time=appointment.starts_at?new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',dateStyle:'medium',timeStyle:'short',hourCycle:'h23'}).format(new Date(appointment.starts_at)):'';
        const method=appointment.method==='site'?'현장 실측':appointment.method==='office'?'사무실 상담':'';
        info.textContent=appointment.state==='registered'?'확정 일정 등록 완료: '+time+' (한국 시간) · '+method:appointment.state==='confirmed'?'고객 회신 확인 완료: '+time+' (한국 시간) · '+method:appointment.state==='awaiting_address'?'현장 실측 주소 확인 대기':'고객 확정 회신 확인 대기';
        section.append(info);
        if(appointment.state==='confirmed'&&appointment.confirmation_id){
          const button=document.createElement('button');button.type='button';button.textContent='확정 상담/실측 일정 등록';
          button.addEventListener('click',async()=>{
            if(busy||button.disabled||!window.confirm(time+' (한국 시간) · '+method+' 일정을 등록하시겠습니까?'))return;
            busy=true;button.disabled=true;
            try{await api.registerAppointment(row.id,appointment.confirmation_id);info.textContent='확정 일정 등록 완료: '+time+' (한국 시간) · '+method;button.remove();show('상담/실측 확정 일정을 등록했습니다.');}
            catch(e){info.textContent='일정 등록 결과 확인 필요. 새로 고침 후 상태를 확인하세요.';show(info.textContent);}
            finally{busy=false;}
          });
          section.append(button);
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
