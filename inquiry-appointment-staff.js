(function(root){
  'use strict';
  async function load(container,auth,request=fetch){
    if(!container||!auth||!auth.getAccessToken())return;
    const status=container.querySelector('[data-appointment-status]'),list=container.querySelector('[data-appointment-list]');
    try{
      const c=auth.getSupabaseConfig(),token=auth.getAccessToken();
      const options={
        method:'POST',headers:{apikey:c.key,Authorization:'Bearer '+token,'Content-Type':'application/json'},
        body:JSON.stringify({p_limit:100}),cache:'no-store',referrerPolicy:'no-referrer'
      };
      const result=await request(c.url+'/rest/v1/rpc/list_website_inquiry_appointments',{
        method:'POST',headers:{apikey:c.key,Authorization:'Bearer '+token,'Content-Type':'application/json'},
        body:JSON.stringify({p_limit:100}),cache:'no-store',referrerPolicy:'no-referrer'
      });
      if(!result.ok)throw Error('unavailable');
      const rows=await result.json();
      if(!Array.isArray(rows))throw Error('invalid');
      list.replaceChildren();
      for(const row of rows){
        if(!/^web_[0-9a-f]{32}$/.test(row.consultation_id))continue;
        const li=document.createElement('li'),a=document.createElement('a');
        a.href='consult.html?consult='+encodeURIComponent(row.consultation_id);
        a.textContent=(row.site_name||'현장 미기재')+' · '+(row.method==='site'?'현장 실측':'사무실 상담');
        const time=new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',dateStyle:'medium',timeStyle:'short',hourCycle:'h23'}).format(new Date(row.starts_at));
        li.append(document.createTextNode(time+' (한국 시간) · '),a);
        if(row.method==='site'&&row.site_address){
          const detail=document.createElement('details'),summary=document.createElement('summary'),address=document.createElement('p');
          summary.textContent='확정 현장 주소 보기';address.textContent=[row.site_address,row.site_address_detail].filter(Boolean).join(' ');
          detail.append(summary,address);li.append(detail);
        }
        list.append(li);
      }
      try{
        const pendingResult=await request(c.url+'/rest/v1/rpc/list_website_inquiry_appointment_requests',options);
        if(!pendingResult.ok)throw Error('unavailable');
        const pending=await pendingResult.json();
        if(!Array.isArray(pending))throw Error('invalid');
        let holds=null;
        try{
          let holdResult=await request(c.url+'/rest/v1/rpc/list_inquiry_appointment_link_holds_v2',options);
          if(!holdResult.ok)holdResult=await request(c.url+'/rest/v1/rpc/list_inquiry_appointment_link_holds',options);
          if(holdResult.ok){const data=await holdResult.json();if(Array.isArray(data))holds=new Map(data.map(r=>[r.request_id,r]));}
        }catch(e){}
        for(const row of pending){
          if(!/^web_[0-9a-f]{32}$/.test(row.consultation_id))continue;
          const li=document.createElement('li'),a=document.createElement('a');
          a.href='consult.html?consult='+encodeURIComponent(row.consultation_id);
          a.textContent=(row.site_name||'현장 미기재')+' · '+(row.method==='site'?'현장 실측':row.method==='office'?'사무실 상담':'방식 미정');
          const hold=holds?.get(row.request_id);
          const prefix=hold?.is_test?'운영 테스트 (실제 일정 아님)':hold?'고객 링크 요청':holds?'피클 등록 / 고객 회신 기반 요청':'고객 회신 기반 요청';
          li.append(document.createTextNode(prefix+' · 확정 전 · '+(row.requested_date||'날짜 미정')+' '+(row.requested_time?String(row.requested_time).slice(0,5):'시간 미정')+' (한국 시간) · '),a);
          if(hold){
            const active=!hold.is_test&&!hold.hold_released_at&&Date.parse(hold.hold_until)>Date.now();
            const holdStatus=document.createElement('span');
            holdStatus.textContent=hold.is_test?' · 실제 시간 확보 없음':hold.hold_released_at?' · 보류 해제':active?' · 24시간 임시 확보 (예약 확정 아님)':' · 임시 확보 만료';
            li.append(holdStatus);
            if(active){
              const button=document.createElement('button');button.type='button';button.textContent='임시 확보 해제';
              button.addEventListener('click',async()=>{
                if(button.disabled||!root.confirm('임시 확보만 해제하고 고객 요청 기록은 유지하시겠습니까?'))return;
                button.disabled=true;
                try{
                  const response=await request(c.url+'/rest/v1/rpc/release_inquiry_appointment_link_hold',{...options,body:JSON.stringify({p_request_id:row.request_id})});
                  if(!response.ok||await response.json()!==true)throw Error('release');
                  await load(container,auth,request);
                }catch(e){holdStatus.textContent=' · 해제 여부 확인 필요 (새로 고침)';}
              });
              li.append(button);
            }
          }
          if(row.method==='site'){
            const detail=document.createElement('details'),summary=document.createElement('summary'),address=document.createElement('p');
            summary.textContent=row.site_address?'회신 기반 현장 주소 보기':'상세주소 확인 대기';
            address.textContent=[row.site_address,row.site_address_detail].filter(Boolean).join(' ')||'고객 확인 필요';
            detail.append(summary,address);li.append(detail);
          }
          list.append(li);
        }
        status.textContent='확정 일정 '+rows.length+'건 · 확정 전 요청 '+pending.length+'건 (일반 일정과 별도 표시)'+(holds?'':' · 임시 확보 조회 확인 필요');
      }catch(e){status.textContent='확정 일정 '+rows.length+'건 · 확정 전 요청 조회 실패';}
    }catch(e){list.replaceChildren();status.textContent='확정 일정 조회를 완료하지 못했습니다. 다시 확인하세요.';}
  }
  const api={load};
  root.DAHAM_APPOINTMENT_STAFF=api;
  if(typeof module==='object'&&module.exports)module.exports=api;
  if(typeof document!=='undefined')document.addEventListener('DOMContentLoaded',()=>{
    const container=document.getElementById('website-confirmed-appointments');
    if(!container||!root.DAHAM_AUTH)return;
    root.DAHAM_AUTH.ready.then(ready=>{
      if(!ready)return;
      const refresh=()=>load(container,root.DAHAM_AUTH);
      container.querySelector('[data-appointment-refresh]').addEventListener('click',refresh);
      refresh();
    });
  });
})(typeof window!=='undefined'?window:globalThis);
