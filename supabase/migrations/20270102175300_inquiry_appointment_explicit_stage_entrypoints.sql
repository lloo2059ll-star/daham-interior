-- Explicit operator-deployed stage endpoints, no feature flags modified.
begin;
create function private.inquiry_appointment_stage_token(p_hash text)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from private.inquiry_appointment_link_config c
 join private.inquiry_appointment_link_tokens t on t.inquiry_id=c.test_inquiry_id and t.is_test
 where c.singleton and not c.enabled and t.token_hash=p_hash)
$$;
revoke all on function private.inquiry_appointment_stage_token(text) from public,anon,authenticated,service_role;

create function public.inspect_inquiry_appointment_link_stage(p_hash text)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if not private.inquiry_appointment_stage_token(p_hash) then return '{"usable":false}'::jsonb;end if;
 return public.inspect_inquiry_appointment_link(p_hash);
end $$;
create function public.available_inquiry_appointment_link_stage(p_hash text,p_date date,p_method text)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if not private.inquiry_appointment_stage_token(p_hash) then return '{"usable":false}'::jsonb;end if;
 return public.available_inquiry_appointment_link(p_hash,p_date,p_method);
end $$;
create function public.submit_inquiry_appointment_link_stage(p_hash text,p_date date,p_time time,p_method text,p_address text,p_detail text,p_attested boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 perform pg_advisory_xact_lock(hashtext('daham-website-inquiry-appointment-v1'));
 perform 1 from private.inquiry_appointment_link_config c where c.singleton for share;
 if not private.inquiry_appointment_stage_token(p_hash) then return '{"accepted":false}'::jsonb;end if;
 return public.submit_inquiry_appointment_link(p_hash,p_date,p_time,p_method,p_address,p_detail,p_attested);
end $$;

-- Stage broker cannot finish a live job even if its ticket were supplied.
create function public.finish_inquiry_sms_relay_appointment_test(p_hash text,p_claim_id uuid,p_id uuid,p_status text,p_message_id text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 perform pg_advisory_xact_lock(hashtext('daham-website-inquiry-appointment-v1'));
 perform pg_advisory_xact_lock(hashtext('daham-inquiry-sms-claim-v1'));
 perform 1 from private.inquiry_sms_config c where c.singleton for share;
 perform 1 from private.inquiry_appointment_link_config c where c.singleton for share;
 if not exists(select 1 from private.inquiry_appointment_link_tokens t
   join private.inquiry_appointment_link_config l on l.singleton and not l.enabled and l.test_inquiry_id=t.inquiry_id
   join private.inquiry_sms_config c on c.singleton and not c.enabled and c.test_inquiry_id=t.inquiry_id
   where t.is_test and t.inquiry_id=p_id and t.claim_id=p_claim_id) then return false;end if;
 return public.finish_inquiry_sms_relay(p_hash,p_claim_id,p_id,p_status,p_message_id);
end $$;
-- Later explicitly deployed LIVE broker cannot finish any staged link.
create function public.finish_inquiry_sms_relay_appointment_live(p_hash text,p_claim_id uuid,p_id uuid,p_status text,p_message_id text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 perform pg_advisory_xact_lock(hashtext('daham-website-inquiry-appointment-v1'));
 perform pg_advisory_xact_lock(hashtext('daham-inquiry-sms-claim-v1'));
 if exists(select 1 from private.inquiry_appointment_link_tokens t where t.inquiry_id=p_id and t.claim_id=p_claim_id and t.is_test) then return false;end if;
 return public.finish_inquiry_sms_relay(p_hash,p_claim_id,p_id,p_status,p_message_id);
end $$;
revoke all on function public.inspect_inquiry_appointment_link_stage(text),public.available_inquiry_appointment_link_stage(text,date,text),public.submit_inquiry_appointment_link_stage(text,date,time,text,text,text,boolean),
 public.finish_inquiry_sms_relay_appointment_test(text,uuid,uuid,text,text),public.finish_inquiry_sms_relay_appointment_live(text,uuid,uuid,text,text) from public,anon,authenticated,service_role;
grant execute on function public.inspect_inquiry_appointment_link_stage(text),public.available_inquiry_appointment_link_stage(text,date,text),public.submit_inquiry_appointment_link_stage(text,date,time,text,text,text,boolean),
 public.finish_inquiry_sms_relay_appointment_test(text,uuid,uuid,text,text),public.finish_inquiry_sms_relay_appointment_live(text,uuid,uuid,text,text) to service_role;
commit;
