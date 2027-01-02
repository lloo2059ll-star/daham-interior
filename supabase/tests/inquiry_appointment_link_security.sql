-- Synthetic fixture from existing isolated appointments suite, no real data.
update private.website_inquiry_readers set enabled=true where profile_id='00000000-0000-4000-8000-000000000011';
update private.website_inquiry_appointment_writers set enabled=true where profile_id='00000000-0000-4000-8000-000000000011';
update private.inquiry_appointment_link_config set enabled=true;
-- 3 new consented inquiry identities, original address only on #35.
insert into public.website_inquiries
select ('00000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,now()-interval '1 day','website','Synthetic site','34','',null,'Synthetic',true,'SYNTHETIC','SYNTHETIC','synthetic@example.invalid',case when n=35 then 'Synthetic road 12' else '' end,case when n=35 then 'Synthetic unit 101' else '' end
from generate_series(35,39) n;
insert into private.inquiry_appointment_link_tokens(token_hash,inquiry_id,issuer_id,claim_id,issued_at,expires_at)
select repeat(to_hex(n-34),64),('00000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'00000000-0000-4000-8000-000000000011',gen_random_uuid(),now(),now()+interval '72 hours'
from generate_series(35,39) n;
-- Calendar day far enough to avoid previous fixture. One known office at 17,
-- unknown/general at 14; exact 2h spacing allowed from unknown, 1h office/office.
update public.sync_data set value=jsonb_build_array(jsonb_build_object('start',((now() at time zone 'Asia/Seoul')::date+5)::text,'end',((now() at time zone 'Asia/Seoul')::date+5)::text,'startTime','14:00','generalType','personal'))::text where key='daham_schedule_general_v1';
set role service_role;
do $$ declare d date:=(now() at time zone 'Asia/Seoul')::date+5; v jsonb; begin
 v:=public.inspect_inquiry_appointment_link(repeat('1',64));
 if v is distinct from '{"usable":true}'::jsonb then raise exception 'inspect shape';end if;
 v:=public.available_inquiry_appointment_link(repeat('1',64),d,'office');
 if v->'slots' is distinct from '["16:00","17:00","18:00","19:00"]'::jsonb then raise exception 'general 2 hour spacing';end if;
 if public.submit_inquiry_appointment_link(repeat('1',64),d,time '15:00','office',null,null,true) is distinct from '{"accepted":false}'::jsonb then raise exception 'conflicting slot accepted';end if;
 if public.submit_inquiry_appointment_link(repeat('1',64),d,time '16:30','office',null,null,true) is distinct from '{"accepted":false}'::jsonb then raise exception 'nonhour accepted';end if;
 if public.submit_inquiry_appointment_link(repeat('1',64),d,time '16:00','site',null,null,true) is distinct from '{"accepted":true}'::jsonb then raise exception 'valid site request failed';end if;
 if public.submit_inquiry_appointment_link(repeat('1',64),d,time '16:00','site',null,null,true) is distinct from '{"accepted":true}'::jsonb then raise exception 'idempotent submit failed';end if;
 if public.submit_inquiry_appointment_link(repeat('1',64),d,time '18:00','site',null,null,true) is distinct from '{"accepted":false}'::jsonb then raise exception 'changed replay accepted';end if;
 v:=public.available_inquiry_appointment_link(repeat('2',64),d,'office');
 if v->'slots' is distinct from '["18:00","19:00"]'::jsonb then raise exception 'site hold spacing';end if;
 if public.submit_inquiry_appointment_link(repeat('2',64),d,time '18:00','site',null,null,true) is distinct from '{"accepted":false}'::jsonb then raise exception 'missing site address accepted';end if;
 if public.submit_inquiry_appointment_link(repeat('2',64),d,time '18:00','office',null,null,true) is distinct from '{"accepted":true}'::jsonb then raise exception 'office request failed';end if;
 v:=public.available_inquiry_appointment_link(repeat('3',64),d,'office');
 if v->'slots' is distinct from '["19:00"]'::jsonb then raise exception 'office 1 hour spacing';end if;
 v:=public.available_inquiry_appointment_link(repeat('3',64),d,'site');
 if v->'slots' is distinct from '[]'::jsonb then raise exception 'site 2 hour spacing';end if;
 if public.inspect_inquiry_appointment_link(repeat('f',64)) is distinct from '{"usable":false}'::jsonb then raise exception 'generic missing';end if;
 if public.rate_limit_inquiry_appointment_link(repeat('a',64),1,60) is distinct from true or public.rate_limit_inquiry_appointment_link(repeat('a',64),1,60) is distinct from false then raise exception 'rate limit';end if;
end $$;
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000013',false);
do $$ declare r uuid; begin
 select request_id into r from public.list_inquiry_appointment_link_holds(100) where inquiry_id='00000000-0000-4000-8000-000000000035';
 if r is null or not public.release_inquiry_appointment_link_hold(r) then raise exception 'staff release failed';end if;
end $$;
reset role;
set role service_role;
do $$ declare d date:=(now() at time zone 'Asia/Seoul')::date+5; v jsonb; begin
 v:=public.available_inquiry_appointment_link(repeat('3',64),d,'office');
 if v->'slots' is distinct from '["16:00","17:00","19:00"]'::jsonb then raise exception 'released hold still blocking';end if;
end $$;
reset role;
do $$ begin
 if (select count(*) from private.website_inquiry_appointment_requests where submission_source='customer_link')<>2 then raise exception 'pending records missing';end if;
 if (select count(*) from private.website_inquiry_appointments)<>3 then raise exception 'booking fabricated';end if;
 if has_function_privilege('anon','public.submit_inquiry_appointment_link(text,date,time without time zone,text,text,text,boolean)','EXECUTE') then raise exception 'anonymous DB endpoint exposed';end if;
end $$;
-- More conflict classes: timed legacy office vs office; unknown all-day;
-- finalized normalized appointment; expired/revoked token and unauthorized.
update public.sync_data set value=jsonb_build_array(jsonb_build_object('start',((now() at time zone 'Asia/Seoul')::date+6)::text,'end',((now() at time zone 'Asia/Seoul')::date+6)::text,'generalType','contract'))::text where key='daham_schedule_general_v1';
do $$ declare d date:=(now() at time zone 'Asia/Seoul')::date+6; begin
 if private.inquiry_link_slot_available(d,time '19:00','office',null) then raise exception 'all-day legacy conflict ignored';end if;
end $$;
update public.sync_data set value='[{}]' where key='daham_schedule_general_v1';
do $$ begin
 if private.inquiry_link_slot_available((now() at time zone 'Asia/Seoul')::date+7,time '19:00','office',null) then raise exception 'malformed general row did not fail closed';end if;
end $$;
update public.sync_data set value='[]' where key='daham_schedule_general_v1';
update private.inquiry_appointment_link_tokens set revoked_at=now() where token_hash=repeat('4',64);
update private.inquiry_appointment_link_tokens set issued_at=now()-interval '73 hours',expires_at=now()-interval '1 hour' where token_hash=repeat('5',64);
set role service_role;
do $$ begin
 if public.inspect_inquiry_appointment_link(repeat('4',64)) is distinct from '{"usable":false}'::jsonb
 or public.inspect_inquiry_appointment_link(repeat('5',64)) is distinct from '{"usable":false}'::jsonb then raise exception 'revoked or expired link usable';end if;
end $$;
reset role;
-- Existing native consult with appointment method office, matching general link.
update public.sync_data set value=(value::jsonb||jsonb_build_array(jsonb_build_object('id','legacy-office','schedPlace','사무실 방문','schedDate',((now() at time zone 'Asia/Seoul')::date+7)::text,'schedTime','16:00','status','scheduled','scheduleReservations','{}'::jsonb)))::text where key='daham_consult_v1';
update public.sync_data set value=jsonb_build_array(jsonb_build_object('consultationId','legacy-office','eventType','consultation_inquiry','start',((now() at time zone 'Asia/Seoul')::date+7)::text,'startTime','16:00'))::text where key='daham_schedule_general_v1';
do $$ declare d date:=(now() at time zone 'Asia/Seoul')::date+7; begin
 if not private.inquiry_link_slot_available(d,time '15:00','office',null) or private.inquiry_link_slot_available(d,time '15:00','site',null) or not private.inquiry_link_slot_available(d,time '14:00','site',null) then raise exception 'legacy consult spacing incorrect';end if;
end $$;
-- Final confirmed insert is blocked by another active customer-link hold.
insert into private.website_inquiry_appointment_confirmations(id,inquiry_id,reader_id,reply_event_hash,confirmed_at,starts_at,method)
values('00000000-0000-4000-8000-000000000139','00000000-0000-4000-8000-000000000039','00000000-0000-4000-8000-000000000011',repeat('9',64),now(),(((now() at time zone 'Asia/Seoul')::date+5)+time '17:00') at time zone 'Asia/Seoul','site');
do $$ begin
 begin
  insert into private.website_inquiry_appointments(inquiry_id,confirmation_id,reader_id,starts_at,method,site_address,site_address_detail)
  values('00000000-0000-4000-8000-000000000039','00000000-0000-4000-8000-000000000139','00000000-0000-4000-8000-000000000011',(((now() at time zone 'Asia/Seoul')::date+5)+time '17:00') at time zone 'Asia/Seoul','site','Synthetic road 12','Unit 101');
  raise exception 'final confirmed overlap accepted';
 exception when invalid_parameter_value then null;end;
end $$;
-- Opt-out after creation invalidates link; direct reader cannot inspect or release.
update public.website_inquiries set privacy_consent=false where id='00000000-0000-4000-8000-000000000037';
set role service_role;
do $$ begin
 if public.inspect_inquiry_appointment_link(repeat('3',64)) is distinct from '{"usable":false}'::jsonb then raise exception 'withdrawn consent accepted';end if;
end $$;
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000011',false);
do $$ begin
 begin perform public.list_inquiry_appointment_link_holds(100);raise exception 'reader broad hold list';exception when insufficient_privilege then null;end;
 begin perform public.release_inquiry_appointment_link_hold(gen_random_uuid());raise exception 'reader released hold';exception when insufficient_privilege then null;end;
end $$;
reset role;
