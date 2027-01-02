(function(){
  'use strict';
  // Same public project configuration as the existing site. Authentication
  // is completely separate from the ERP's persisted session.
  const base='https://famqvwnsustbxuizohni.supabase.co';
  const key='sb_publishable_Rm1rOYizfT6ichTlh2la9w_G4O7fTNf';
  let token='';

  async function post(path,body,accessToken=''){
    const headers={apikey:key,'Content-Type':'application/json'};
    if(accessToken) headers.Authorization='Bearer '+accessToken;
    const response=await fetch(base+path,{method:'POST',headers,body:JSON.stringify(body),cache:'no-store',referrerPolicy:'no-referrer'});
    if(!response.ok){
      const err=new Error('요청을 완료할 수 없습니다.');
      err.status=response.status;
      throw err;
    }
    return response.json();
  }

  async function refresh(offset=0){
    if(!token) throw new Error('다시 로그인하세요.');
    if(!Number.isInteger(offset)||offset<0||offset>10000) throw new Error('잘못된 조회 범위입니다.');
    try{
      const data=await post('/rest/v1/rpc/read_website_inquiries',{p_limit:100,p_offset:offset},token);
      if(!Array.isArray(data)) throw new Error('조회 결과 형식이 올바르지 않습니다.');
      return data;
    }catch(e){
      token='';
      throw new Error('조회 권한 또는 세션을 확인하세요. 다시 로그인해 주세요.');
    }
  }

  async function login(email,password){
    token='';
    try{
      const result=await post('/auth/v1/token?grant_type=password',{email:String(email||'').trim(),password});
      if(!result||typeof result.access_token!=='string'||!result.access_token) throw new Error('no token');
      token=result.access_token;
    }catch(e){
      throw new Error('로그인 정보를 확인하세요.');
    }
    return refresh();
  }

  async function smsStatus(ids){
    if(!token) throw new Error('다시 로그인하세요.');
    if(!Array.isArray(ids)||ids.length>100) throw new Error('잘못된 조회 범위입니다.');
    return post('/rest/v1/rpc/get_website_inquiry_sms_status_v2',{p_ids:ids},token);
  }
  async function requestSms(id,text,attachCard=false){
    if(!token) throw new Error('다시 로그인하세요.');
    if(typeof id!=='string'||typeof text!=='string') throw new Error('잘못된 발송 요청입니다.');
    return post('/rest/v1/rpc/request_website_inquiry_sms',{p_id:id,p_text:text,p_attach_card:attachCard===true},token);
  }
  async function logout(){
    const previous=token;
    token='';
    if(previous){
      try { await post('/auth/v1/logout',{},previous); } catch(e) {}
    }
  }
  window.DAHAM_INQUIRY_READER=Object.freeze({login,refresh,logout,smsStatus,requestSms});
})();
