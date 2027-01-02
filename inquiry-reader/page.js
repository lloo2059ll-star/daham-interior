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
  function render(rows){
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
      offset=0; render(await api.login(email,password));
      form.reset(); show('');
    }catch(error){ clear(); show(error.message); }
    finally{ busy=false; signIn.disabled=false; }
  });
  async function fetchPage(wanted){
    if(busy) return;
    busy=true; reload.disabled=true; previous.disabled=true; next.disabled=true;
    list.replaceChildren(); summary.textContent='';
    show('문의 조회 중…');
    try{ const rows=await api.refresh(wanted); offset=wanted; render(rows); show(''); }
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
