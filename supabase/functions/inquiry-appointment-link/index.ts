import { createClient } from 'npm:@supabase/supabase-js@2.57.4';
import { handleAppointmentLink } from './handler.mjs';

const url=Deno.env.get('SUPABASE_URL')??'';
const key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')??'';
const enabled=Deno.env.get('INQUIRY_APPOINTMENT_LINK_ENABLED')==='true'&&!!url&&!!key;
const supabase=enabled?createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}}):null;
Deno.serve(request=>handleAppointmentLink(request,{
  enabled,
  rpc:async(name:string,args:Record<string,unknown>)=>{
    if(!supabase)return {data:null,error:true};
    return await supabase.rpc(name,args);
  }
}));
