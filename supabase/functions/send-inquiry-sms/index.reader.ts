import { createClient } from "npm:@supabase/supabase-js@2.57.4";
import { handleRelay } from "./broker.mjs";

Deno.serve(async(request)=>{
  const url=Deno.env.get("SUPABASE_URL")??"",serviceKey=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")??"";
  // Explicit operator-deployed reader-mode entrypoint. DB and worker switches remain mandatory.
  const enabled=Deno.env.get("INQUIRY_SMS_ENABLED")!=="false"&&!!url&&!!serviceKey;
  const supabase=enabled?createClient(url,serviceKey,{auth:{persistSession:false}}):null;
  return handleRelay(request,{enabled,rpc:(name:string,args:Record<string,unknown>)=>{
    if(!supabase)throw Error("disabled");
    if(name==="claim_inquiry_sms_relay_v2"&&args.p_mode!=="live")throw Error("reader_live_mode_only");
    return supabase.rpc(name,args);
  }});
});
