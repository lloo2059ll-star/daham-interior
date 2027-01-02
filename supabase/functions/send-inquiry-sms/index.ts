import { createClient } from "npm:@supabase/supabase-js@2.57.4";
import { handleRelay } from "./broker.mjs";

Deno.serve(async(request)=>{
  const url=Deno.env.get("SUPABASE_URL")??"",serviceKey=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")??"";
  const enabled=Deno.env.get("INQUIRY_SMS_ENABLED")==="true"&&!!url&&!!serviceKey;
  const supabase=enabled?createClient(url,serviceKey,{auth:{persistSession:false}}):null;
  return handleRelay(request,{enabled,rpc:(name:string,args:Record<string,unknown>)=>{
    if(!supabase)throw Error("disabled");
    return supabase.rpc(name,args);
  }});
});
