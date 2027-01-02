-- Run after the appointment fixture assertions; writer is disabled but
-- reader access stays independent, and address details remain private.
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000011',false);
do $$ declare rows jsonb; begin
 select jsonb_agg(to_jsonb(r)) into rows from public.get_website_inquiry_address_presence(array[
 '00000000-0000-4000-8000-000000000021'::uuid,
 '00000000-0000-4000-8000-000000000022'::uuid,
 '00000000-0000-4000-8000-000000000027'::uuid]) r;
 if jsonb_array_length(rows)<>2 then raise exception 'consent filter failed';end if;
 if not exists(select 1 from jsonb_array_elements(rows) r where r->>'inquiry_id'='00000000-0000-4000-8000-000000000021' and r->>'address_detail_provided'='true') then raise exception 'meaningful address flag missing';end if;
 if not exists(select 1 from jsonb_array_elements(rows) r where r->>'inquiry_id'='00000000-0000-4000-8000-000000000027' and r->>'address_detail_provided'='false') then raise exception 'original address missing flag wrong';end if;
 if exists(select 1 from jsonb_array_elements(rows) r where r-'inquiry_id'-'address_detail_provided'<>'{}'::jsonb) then raise exception 'address projection leaked';end if;
 begin perform public.get_website_inquiry_address_presence(array_fill('00000000-0000-4000-8000-000000000021'::uuid,array[101]));raise exception 'unbounded IDs accepted';exception when invalid_parameter_value then null;end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000012',false);
do $$ begin
 if not (select address_detail_provided from public.get_website_inquiry_address_presence(array['00000000-0000-4000-8000-000000000021'::uuid])) then raise exception 'reader-only address flag blocked';end if;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000013',false);
do $$ begin
 begin perform public.get_website_inquiry_address_presence(array['00000000-0000-4000-8000-000000000021'::uuid]);raise exception 'non-reader allowed';exception when insufficient_privilege then null;end;
 if has_function_privilege('anon','public.get_website_inquiry_address_presence(uuid[])','EXECUTE') then raise exception 'anonymous RPC allowed';end if;
end $$;
reset role;
update private.website_inquiry_readers set enabled=false where profile_id='00000000-0000-4000-8000-000000000011';
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000011',false);
do $$ begin
 begin perform public.get_website_inquiry_address_presence(array['00000000-0000-4000-8000-000000000021'::uuid]);raise exception 'revoked reader allowed';exception when insufficient_privilege then null;end;
end $$;
reset role;
