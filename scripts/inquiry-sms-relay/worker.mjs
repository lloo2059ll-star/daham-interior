import { sendReceipt } from './provider.mjs';
import { pathToFileURL } from 'node:url';

export async function runRelay(env,request=fetch) {
  if(env.INQUIRY_SMS_ENABLED!=='true')return {disabled:true};
  const {RELAY_URL:url,RELAY_TOKEN:token,RELAY_MODE:mode,SOLAPI_API_KEY:apiKey,SOLAPI_API_SECRET:apiSecret,SOLAPI_SENDER_NUMBER:sender,SOLAPI_BUSINESS_CARD_IMAGE_ID:cardImage}=env;
  const endpoint=new URL(url??'invalid');
  if(endpoint.protocol!=='https:'||endpoint.username||endpoint.password||endpoint.search||endpoint.hash||
    !/^[a-z0-9-]+\.supabase\.co$/.test(endpoint.hostname)||endpoint.pathname!=='/functions/v1/send-inquiry-sms'||
    !/^[0-9a-f]{64}$/.test(token??'')||!['test','live'].includes(mode)||!/^010[0-9]{8}$/.test(sender??'')||
    !/^[a-zA-Z0-9_-]+$/.test(apiKey??'')||!apiSecret)throw Error('invalid_configuration');
  async function broker(body){
    const response=await request(endpoint.href,{method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),
      headers:{'content-type':'application/json','x-relay-token':token},body:JSON.stringify(body)});
    if(!response.ok)throw Error('broker_failed');
    return response.json();
  }
  const summary={accepted:0,failed:0,uncertain:0};
  for(let i=0;i<(mode==='test'?1:3);i++){
    const {job}=await broker({action:'claim',mode});
    if(job===null)break;
    if(!job||typeof job.inquiry_id!=='string'||typeof job.claim_id!=='string'||typeof job.is_test!=='boolean'||typeof job.attach_card!=='boolean')throw Error('malformed_job');
    // A test worker can never send to a customer. Mode mismatch also fails closed.
    if(job.is_test!==(mode==='test')||(mode==='test'&&job.phone!==sender))throw Error('job_mode_or_recipient_mismatch');
    if(job.attach_card===true && !/^[A-Za-z0-9_-]{16,100}$/.test(cardImage??''))throw Error('business_card_unavailable');
    const result=await sendReceipt({apiKey,apiSecret,sender,phone:job.phone,text:job.receipt_text,inquiryId:job.inquiry_id,...(job.attach_card===true?{imageId:cardImage}:{})},request);
    const final=await broker({action:'finish',inquiry_id:job.inquiry_id,claim_id:job.claim_id,status:result.status,message_id:result.messageId});
    if(final.finished!==true)throw Error('finish_failed');
    summary[result.status]++;
    if(result.status==='uncertain')break;
  }
  return summary;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try{console.log(JSON.stringify(await runRelay(process.env)));}
  catch{console.error('Inquiry SMS relay stopped; inspect outbox/provider status before any retry.');process.exitCode=1;}
}
