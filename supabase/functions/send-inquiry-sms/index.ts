import { createClient } from "npm:@supabase/supabase-js@2.57.4";
import { processReceipts, sendReceipt } from "./provider.mjs";

const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{
  status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"},
});
const equal=async(a:string,b:string)=>{
  const enc=new TextEncoder();
  const [left,right]=await Promise.all([crypto.subtle.digest("SHA-256",enc.encode(a)),crypto.subtle.digest("SHA-256",enc.encode(b))]);
  const x=new Uint8Array(left),y=new Uint8Array(right);
  let diff=0;
  for(let i=0;i<x.length;i++) diff|=x[i]^y[i];
  return diff===0;
};

Deno.serve(async(request)=>{
  if(request.method!=="POST")return json({error:"method_not_allowed"},405);
  const expected=Deno.env.get("INQUIRY_SMS_CRON_SECRET")??"";
  const provided=request.headers.get("x-cron-secret")??"";
  if(expected.length<32||!provided||!await equal(provided,expected))return json({error:"unauthorized"},401);
  if(Deno.env.get("INQUIRY_SMS_ENABLED")!=="true")return json({enabled:false});
  const url=Deno.env.get("SUPABASE_URL")??"",serviceKey=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")??"";
  const apiKey=Deno.env.get("SOLAPI_API_KEY")??"",apiSecret=Deno.env.get("SOLAPI_API_SECRET")??"";
  const sender=Deno.env.get("SOLAPI_SENDER_NUMBER")??"";
  if(!url||!serviceKey||!/^[A-Za-z0-9_-]+$/.test(apiKey)||!apiSecret||!/^[0-9]{8,11}$/.test(sender))return json({error:"missing_configuration"},503);
  const supabase=createClient(url,serviceKey,{auth:{persistSession:false}});
  try{
    // Request body is deliberately ignored; no arbitrary recipient or text.
    const summary=await processReceipts({
      enabled:true,max:3,
      claim:async()=>{
        const {data,error}=await supabase.rpc("claim_inquiry_sms");
        if(error)throw Error("claim_failed");
        return data?.[0]??null;
      },
      send:(job:{inquiry_id:string,phone:string,receipt_text:string})=>sendReceipt({
        apiKey,apiSecret,sender,inquiryId:job.inquiry_id,phone:job.phone,text:job.receipt_text
      }),
      finish:async(id:string,status:string,messageId:string|null)=>{
        const {data,error}=await supabase.rpc("finish_inquiry_sms",{p_id:id,p_status:status,p_message_id:messageId});
        if(error||data!==true)throw Error("finish_failed");
      },
    });
    return json({enabled:true,...summary});
  }catch{
    return json({error:"processing_failed"},500);
  }
});
