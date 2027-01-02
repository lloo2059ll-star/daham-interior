-- Explicit operator test stage only, without live provider or real customer data.
insert into public.website_inquiries(id,created_at,source_channel,site_name,area,budget,move_date,message,privacy_consent,name,phone,email,address,address_detail)
values('00000000-0000-4000-8000-000000000106',now()-interval '1 minute','website','','','',null,'',true,'Synthetic','01012345671','','',''),
('00000000-0000-4000-8000-000000000107',now()-interval '1 minute','website','','','',null,'',true,'Synthetic','01012345677','','','');
update private.inquiry_appointment_link_config set enabled=false,test_inquiry_id='00000000-0000-4000-8000-000000000106';
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000011',false);
do $$ begin
 if (select link_available from public.get_website_inquiry_sms_status_v3(array['00000000-0000-4000-8000-000000000107'::uuid])) then raise exception 'normal link opt-in during staging';end if;
 begin perform public.request_website_inquiry_sms_v3('00000000-0000-4000-8000-000000000107','다함 인테리어 문의',false,true);raise exception 'normal customer link staged';exception when insufficient_privilege then null;end;
 if public.request_website_inquiry_sms('00000000-0000-4000-8000-000000000107','다함 인테리어 문의',false)<>'pending' then raise exception 'ordinary SMS interrupted';end if;
end $$;
reset role;
set role service_role;
do $$ declare j record; begin
 if exists(select 1 from public.claim_inquiry_sms_relay_v3(repeat('a',64),'test',repeat('1',64))) then raise exception 'test allowed while SMS live';end if;
 select * into j from public.claim_inquiry_sms_relay_v3(repeat('a',64),'live',repeat('2',64));
 if j.inquiry_id is distinct from '00000000-0000-4000-8000-000000000107'::uuid or j.link_issued or j.is_test then raise exception 'ordinary live SMS interrupted';end if;
 perform public.finish_inquiry_sms_relay_v3(repeat('a',64),j.claim_id,j.inquiry_id,'accepted','M2');
 if public.inspect_inquiry_appointment_link(repeat('e',64)) is distinct from '{"usable":false}'::jsonb then raise exception 'real link usable in stage';end if;
end $$;
reset role;
-- Test inquiry deliberately shares previous synthetic phone, proving test bypass
-- doesn't require changing the normal live 24h dedupe.
update private.inquiry_sms_config set enabled=false,test_inquiry_id='00000000-0000-4000-8000-000000000106';
insert into private.inquiry_sms_outbox(inquiry_id,received_at,requested_by,request_text,requested_at,attach_card,include_schedule_link)
values('00000000-0000-4000-8000-000000000106',now(),'00000000-0000-4000-8000-000000000011','다함 인테리어 문의',now(),true,true);
-- Minimal legacy snapshot is required for availability, no real records.
insert into public.sync_data(key,value) values('daham_consult_v1','[]'),('daham_schedule_general_v1','[]') on conflict(key) do update set value=excluded.value;
set role service_role;
do $$ declare j record;d date:=(now() at time zone 'Asia/Seoul')::date+4; begin
 if exists(select 1 from public.claim_inquiry_sms_relay_v3(repeat('a',64),'live',repeat('3',64))) then raise exception 'live claim during SMS test';end if;
 select * into j from public.claim_inquiry_sms_relay_v3(repeat('a',64),'test',repeat('4',64));
 if j.inquiry_id is distinct from '00000000-0000-4000-8000-000000000106'::uuid or j.is_test is distinct from true or j.link_issued is distinct from true or j.attach_card is distinct from true then raise exception 'exact test link missing';end if;
 if not public.finish_inquiry_sms_relay_v3(repeat('a',64),j.claim_id,j.inquiry_id,'accepted','MTEST') then raise exception 'test finish';end if;
 if exists(select 1 from public.claim_inquiry_sms_relay_v3(repeat('a',64),'test',repeat('5',64))) then raise exception 'test reissued';end if;
 if public.inspect_inquiry_appointment_link(repeat('4',64)) is distinct from '{"usable":true}'::jsonb then raise exception 'test token unusable';end if;
 if public.submit_inquiry_appointment_link(repeat('4',64),d,time '14:00','office',null,null,true) is distinct from '{"accepted":true}'::jsonb then raise exception 'test pending request failed';end if;
end $$;
reset role;
do $$ begin
 if not exists(select 1 from private.inquiry_appointment_link_tokens where token_hash=repeat('4',64) and is_test) then raise exception 'test token not marked';end if;
 if not exists(select 1 from private.website_inquiry_appointment_requests where inquiry_id='00000000-0000-4000-8000-000000000106' and link_test) then raise exception 'test request not isolated';end if;
 if not private.inquiry_link_slot_available((now() at time zone 'Asia/Seoul')::date+4,time '14:00','office',null) then raise exception 'test hold blocked live calendar';end if;
end $$;
update private.inquiry_appointment_link_config set test_inquiry_id=null;
set role service_role;
do $$ begin
 if public.inspect_inquiry_appointment_link(repeat('4',64)) is distinct from '{"usable":false}'::jsonb then raise exception 'test link usable after stage';end if;
end $$;
reset role;
do $$ begin
 if (select enabled from private.inquiry_appointment_link_config) then raise exception 'stage forced live switch';end if;
end $$;
-- Synthetic test requests must never be converted to official appointments.
insert into private.website_inquiry_appointment_confirmations(id,inquiry_id,reader_id,reply_event_hash,confirmed_at,starts_at,method)
values('00000000-0000-4000-8000-000000000206','00000000-0000-4000-8000-000000000106','00000000-0000-4000-8000-000000000011',repeat('6',64),now(),(((now() at time zone 'Asia/Seoul')::date+4)+time '14:00') at time zone 'Asia/Seoul','office');
do $$ begin
 begin insert into private.website_inquiry_appointments(inquiry_id,confirmation_id,reader_id,starts_at,method)
 values('00000000-0000-4000-8000-000000000106','00000000-0000-4000-8000-000000000206','00000000-0000-4000-8000-000000000011',(((now() at time zone 'Asia/Seoul')::date+4)+time '14:00') at time zone 'Asia/Seoul','office');
 raise exception 'synthetic test finalized';exception when invalid_parameter_value then null;end;
end $$;
