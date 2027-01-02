import {createClient} from "npm:@supabase/supabase-js@2.57.4";
import {handleLiveAppointmentLink} from "./handler.mjs";

// Explicit production deployment only on owner approval. Live-only SQL wrappers
// require the independent DB feature switch, no test ID and non-test token.
const url=Deno.env.get("SUPABASE_URL")??"",serviceKey=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")??"";
const enabled=!!url&&!!serviceKey;
const supabase=enabled?createClient(url,serviceKey,{auth:{persistSession:false,autoRefreshToken:false}}):null;
Deno.serve(request=>handleLiveAppointmentLink(request,{enabled,rpc:(name:string,args:Record<string,unknown>)=>{
  if(!supabase)throw Error("disabled");
  return supabase.rpc(name,args);
}}));
