const encoder = new TextEncoder();
const result = (status,messageId=null) => ({status,messageId});
const endpoint = 'https://api.solapi.com/messages/v4/send-many/detail';

export async function authorization(apiKey, apiSecret, date, salt) {
  const key = await crypto.subtle.importKey('raw',encoder.encode(apiSecret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const bytes = await crypto.subtle.sign('HMAC',key,encoder.encode(date+salt));
  const signature = Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
  return `HMAC-SHA256 apiKey=${apiKey}, date=${date}, salt=${salt}, signature=${signature}`;
}

export async function sendReceipt(input, request=fetch) {
  const { apiKey,apiSecret,sender,phone,text,inquiryId,imageId }=input;
  if (!/^[a-zA-Z0-9_-]+$/.test(apiKey||'') || !apiSecret ||
      !/^[0-9]{8,11}$/.test(sender||'') || !/^010[0-9]{8}$/.test(phone||'') ||
      typeof text!=='string' || !text.trim() || encoder.encode(text).length>2000 ||
      !/^[a-f0-9-]{36}$/i.test(inquiryId||'')) return result('failed');
  if(imageId!==undefined && !/^[A-Za-z0-9_-]{16,100}$/.test(imageId))return result('failed');
  const salt=crypto.randomUUID().replaceAll('-','');
  const date=new Date().toISOString();
  try {
    const auth=await authorization(apiKey,apiSecret,date,salt);
    const response=await request(endpoint,{
      method:'POST',redirect:'error',
      headers:{Authorization:auth,'Content-Type':'application/json'},
      signal:AbortSignal.timeout(8000),
      body:JSON.stringify({messages:[{to:phone,from:sender,text,type:imageId?'MMS':encoder.encode(text).length>90?'LMS':'SMS',country:'82',...(imageId?{imageId,subject:'다함 인테리어 견적문의'}:{}),
        autoTypeDetect:false,customFields:{inquiryId}}],strict:true,allowDuplicates:false,showMessageList:true}),
    });
    const body=await response.json().catch(()=>null);
    const count=body?.groupInfo?.count;
    const message=body?.messageList?.[0];
    if(response.ok && count?.registeredSuccess===1 && count?.registeredFailed===0 &&
      Array.isArray(body.failedMessageList) && body.failedMessageList.length===0 &&
      body.messageList?.length===1 && message?.statusCode==='2000' &&
      /^[a-zA-Z0-9_-]{1,100}$/.test(message.messageId||'')) {
      return result('accepted',message.messageId);
    }
    if(response.ok && count?.registeredSuccess===0 && count?.registeredFailed===1 &&
      Array.isArray(body.failedMessageList) && body.failedMessageList.length===1) return result('failed');
    // Never retry: a network or unrecognized result may represent an accepted message.
    return result('uncertain');
  } catch {
    return result('uncertain');
  }
}

export async function processReceipts({enabled,claim,finish,send,max=5}) {
  const summary={accepted:0,failed:0,uncertain:0};
  if(!enabled) return summary;
  for(let i=0;i<max;i++){
    const job=await claim();
    if(!job) break;
    let result;
    try{result=await send(job);}catch{result={status:'uncertain',messageId:null};}
    // If persistence fails, leave the sending claim untouched; never resend.
    await finish(job.inquiry_id,result.status,result.messageId);
    summary[result.status]++;
  }
  return summary;
}
