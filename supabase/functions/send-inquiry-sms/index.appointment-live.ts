import {createClient} from "npm:@supabase/supabase-js@2.57.4";
import {handleAppointmentRelay} from "./broker.mjs";

// Future explicit live deployment only after separate owner approval;
// live database switches and exact reader/sender/writer grants remain mandatory.
const url=Deno.env.get("SUPABASE_URL")??"",serviceKey=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")??"";
const enabled=!!url&&!!serviceKey;
const supabase=enabled?createClient(url,serviceKey,{auth:{persistSession:false,autoRefreshToken:false}}):null;
Deno.serve(request=>handleAppointmentRelay(request,{enabled,mode:'live',rpc:(name:string,args:Record<string,unknown>)=>{
  if(!supabase)throw Error("disabled");
  return supabase.rpc(name,args);
}}));
