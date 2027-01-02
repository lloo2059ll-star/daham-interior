import {createClient} from "npm:@supabase/supabase-js@2.57.4";
import {handleStagedAppointmentLink} from "./handler.mjs";

// Explicit operator staging deployment: stage-only SQL wrappers enforce exact
// synthetic inquiry and live link config disabled on every inspect/submit.
const url=Deno.env.get("SUPABASE_URL")??"",serviceKey=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")??"";
const enabled=!!url&&!!serviceKey;
const supabase=enabled?createClient(url,serviceKey,{auth:{persistSession:false,autoRefreshToken:false}}):null;
Deno.serve(request=>handleStagedAppointmentLink(request,{enabled,rpc:(name:string,args:Record<string,unknown>)=>{
  if(!supabase)throw Error("disabled");
  return supabase.rpc(name,args);
}}));
