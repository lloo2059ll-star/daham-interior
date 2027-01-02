-- Explicit public LIVE entrypoint, no flag changes or automatic activation.
begin;
create function private.inquiry_appointment_live_token(p_hash text)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from private.inquiry_appointment_link_config c
 join private.inquiry_appointment_link_tokens t on not t.is_test
 where c.singleton and c.enabled and c.test_inquiry_id is null and t.token_hash=p_hash)
$$;
revoke all on function private.inquiry_appointment_live_token(text) from public,anon,authenticated,service_role;
create function public.inspect_inquiry_appointment_link_live(p_hash text)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if not private.inquiry_appointment_live_token(p_hash) then return '{"usable":false}'::jsonb;end if;
 return public.inspect_inquiry_appointment_link(p_hash);
end $$;
create function public.available_inquiry_appointment_link_live(p_hash text,p_date date,p_method text)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if not private.inquiry_appointment_live_token(p_hash) then return '{"usable":false}'::jsonb;end if;
 return public.available_inquiry_appointment_link(p_hash,p_date,p_method);
end $$;
create function public.submit_inquiry_appointment_link_live(p_hash text,p_date date,p_time time,p_method text,p_address text,p_detail text,p_attested boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 perform pg_advisory_xact_lock(hashtext('daham-website-inquiry-appointment-v1'));
 perform 1 from private.inquiry_appointment_link_config c where c.singleton for share;
 if not private.inquiry_appointment_live_token(p_hash) then return '{"accepted":false}'::jsonb;end if;
 return public.submit_inquiry_appointment_link(p_hash,p_date,p_time,p_method,p_address,p_detail,p_attested);
end $$;
revoke all on function public.inspect_inquiry_appointment_link_live(text),public.available_inquiry_appointment_link_live(text,date,text),public.submit_inquiry_appointment_link_live(text,date,time,text,text,text,boolean) from public,anon,authenticated,service_role;
grant execute on function public.inspect_inquiry_appointment_link_live(text),public.available_inquiry_appointment_link_live(text,date,text),public.submit_inquiry_appointment_link_live(text,date,time,text,text,text,boolean) to service_role;
commit;
