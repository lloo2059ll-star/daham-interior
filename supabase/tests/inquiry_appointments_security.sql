-- Disposable fixture uses the existing reader schema/policies first.
insert into private.website_inquiry_readers(profile_id) values
 ('00000000-0000-4000-8000-000000000011'),('00000000-0000-4000-8000-000000000012');
insert into private.website_inquiry_appointment_writers(profile_id) values ('00000000-0000-4000-8000-000000000011');
insert into public.website_inquiries
select ('00000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,now()-interval '1 day','website','Synthetic site','34','',null,'Synthetic',true,'SYNTHETIC','SYNTHETIC','synthetic@example.invalid','SYNTHETIC',''
from generate_series(24,28) n;
update public.website_inquiries set address='Synthetic road 12',address_detail='Synthetic unit 101' where id='00000000-0000-4000-8000-000000000021';
insert into public.sync_data(key,value) values('daham_consult_v1',
 (select jsonb_agg(jsonb_build_object('id','web_'||replace(id::text,'-',''),'websiteInquiryId',id::text,'status','inquiry','schedDate','','schedTime','','scheduleReservations','[]'::jsonb))::text from public.website_inquiries));
insert into public.sync_data(key,value) values('daham_schedule_general_v1','[]');
-- Owner-controlled evidence: upcoming exact KST minute, independent reply hashes.
insert into private.website_inquiry_appointment_confirmations(id,inquiry_id,reader_id,reply_event_hash,confirmed_at,starts_at,method)
select ('00000000-0000-4000-8000-'||lpad((n+100)::text,12,'0'))::uuid,
 ('00000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,
 '00000000-0000-4000-8000-000000000011',repeat(to_hex(n-20),64),now()-interval '1 hour',
 (((now() at time zone 'Asia/Seoul')::date+1)+time '14:00') at time zone 'Asia/Seoul',
 case when n in (21,25) then 'site' else 'office' end
from (values(21),(22),(24),(25)) q(n);
update private.website_inquiry_appointment_confirmations set starts_at=starts_at+interval '2 hours' where inquiry_id='00000000-0000-4000-8000-000000000025';
insert into private.website_inquiry_appointment_confirmations(id,inquiry_id,reader_id,reply_event_hash,confirmed_at,starts_at,method,confirmed_address,confirmed_address_detail)
values('00000000-0000-4000-8000-000000000127','00000000-0000-4000-8000-000000000027','00000000-0000-4000-8000-000000000011',repeat('d',64),now()-interval '1 hour',
 (((now() at time zone 'Asia/Seoul')::date+1)+time '17:00') at time zone 'Asia/Seoul','site','Synthetic confirmed road 25','Synthetic unit 201');
insert into private.website_inquiry_appointment_confirmations(id,inquiry_id,reader_id,reply_event_hash,confirmed_at,starts_at,method)
values('00000000-0000-4000-8000-000000000128','00000000-0000-4000-8000-000000000028','00000000-0000-4000-8000-000000000011',repeat('c',64),now()-interval '1 hour',
 (((now() at time zone 'Asia/Seoul')::date+1)+time '18:00') at time zone 'Asia/Seoul','office');
-- A second valid slot with an existing legacy schedule must be blocked.
insert into private.website_inquiry_appointment_confirmations(id,inquiry_id,reader_id,reply_event_hash,confirmed_at,starts_at,method)
values('00000000-0000-4000-8000-000000000126','00000000-0000-4000-8000-000000000026','00000000-0000-4000-8000-000000000011',repeat('f',64),now()-interval '1 hour',
 (((now() at time zone 'Asia/Seoul')::date+1)+time '15:00') at time zone 'Asia/Seoul','office');
update public.sync_data set value=jsonb_build_array(jsonb_build_object('start',((now() at time zone 'Asia/Seoul')::date+1)::text,'startTime','15:00'))::text where key='daham_schedule_general_v1';
do $$ begin
 begin
  insert into private.website_inquiry_appointment_confirmations(inquiry_id,reader_id,reply_event_hash,confirmed_at,starts_at,method)
  values('00000000-0000-4000-8000-000000000027','00000000-0000-4000-8000-000000000011',repeat('e',64),now(),
  (((now() at time zone 'Asia/Seoul')::date+1)+time '13:59') at time zone 'Asia/Seoul','site');
  raise exception 'before 14:00 accepted';
 exception when check_violation then null; end;
 if has_table_privilege('authenticated','private.website_inquiry_appointments','UPDATE')
 or has_table_privilege('authenticated','private.website_inquiry_appointment_confirmations','INSERT')
 or has_function_privilege('anon','public.register_website_inquiry_appointment(uuid,uuid)','EXECUTE') then raise exception 'broad access'; end if;
end $$;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000011',false);
do $$ declare first uuid; again uuid; begin
 if (select state from public.get_website_inquiry_appointment_status(array['00000000-0000-4000-8000-000000000021'::uuid]))<>'confirmed' then raise exception 'missing confirmation'; end if;
 if (select state from public.get_website_inquiry_appointment_status(array['00000000-0000-4000-8000-000000000025'::uuid]))<>'awaiting_address' then raise exception 'missing address status'; end if;
 if (select state from public.get_website_inquiry_appointment_status(array['00000000-0000-4000-8000-000000000027'::uuid]))<>'confirmed' then raise exception 'explicit evidence missing'; end if;
 begin perform public.register_website_inquiry_appointment('00000000-0000-4000-8000-000000000027','00000000-0000-4000-8000-000000000121');raise exception 'wrong inquiry accepted'; exception when insufficient_privilege then null;end;
 begin perform public.register_website_inquiry_appointment('00000000-0000-4000-8000-000000000022','00000000-0000-4000-8000-000000000122');raise exception 'no consent accepted'; exception when insufficient_privilege then null;end;
 first:=public.register_website_inquiry_appointment('00000000-0000-4000-8000-000000000021','00000000-0000-4000-8000-000000000121');
 again:=public.register_website_inquiry_appointment('00000000-0000-4000-8000-000000000021','00000000-0000-4000-8000-000000000121');
 if first is null or first is distinct from again then raise exception 'not idempotent'; end if;
 begin perform public.register_website_inquiry_appointment('00000000-0000-4000-8000-000000000024','00000000-0000-4000-8000-000000000124');raise exception 'duplicate slot accepted'; exception when invalid_parameter_value then null;end;
 begin perform public.register_website_inquiry_appointment('00000000-0000-4000-8000-000000000025','00000000-0000-4000-8000-000000000125');raise exception 'missing site address accepted'; exception when invalid_parameter_value then null;end;
 perform public.register_website_inquiry_appointment('00000000-0000-4000-8000-000000000027','00000000-0000-4000-8000-000000000127');
 perform public.register_website_inquiry_appointment('00000000-0000-4000-8000-000000000028','00000000-0000-4000-8000-000000000128');
 begin perform public.register_website_inquiry_appointment('00000000-0000-4000-8000-000000000026','00000000-0000-4000-8000-000000000126');raise exception 'legacy slot accepted'; exception when invalid_parameter_value then null;end;
 begin perform public.list_website_inquiry_appointments(100);raise exception 'reader broad view'; exception when insufficient_privilege then null;end;
 if exists(select 1 from public.sync_data) then raise exception 'reader raw sync access'; end if;
 if exists(select 1 from public.website_inquiries) then raise exception 'reader raw inquiry access'; end if;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000012',false);
do $$ begin
 begin perform public.get_website_inquiry_appointment_status(array['00000000-0000-4000-8000-000000000021'::uuid]);raise exception 'other reader allowed'; exception when insufficient_privilege then null;end;
 begin perform public.register_website_inquiry_appointment('00000000-0000-4000-8000-000000000021','00000000-0000-4000-8000-000000000121');raise exception 'other reader can register'; exception when insufficient_privilege then null;end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000013',false);
do $$ begin
 if (select count(*) from public.list_website_inquiry_appointments(100))<>3 then raise exception 'staff view missing'; end if;
 begin perform public.register_website_inquiry_appointment('00000000-0000-4000-8000-000000000021','00000000-0000-4000-8000-000000000121');raise exception 'staff reader registration allowed'; exception when insufficient_privilege then null;end;
end $$;
reset role;
update private.website_inquiry_appointment_writers set enabled=false;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000011',false);
do $$ begin
 begin perform public.register_website_inquiry_appointment('00000000-0000-4000-8000-000000000021','00000000-0000-4000-8000-000000000121');raise exception 'revoked writer can register'; exception when insufficient_privilege then null;end;
end $$;
reset role;
do $$ begin
 if (select count(*) from private.website_inquiry_appointments)<>3 then raise exception 'duplicate appointment'; end if;
 if not exists(select 1 from private.website_inquiry_appointments where inquiry_id='00000000-0000-4000-8000-000000000021' and site_address='Synthetic road 12' and site_address_detail='Synthetic unit 101') then raise exception 'original address not reused';end if;
 if not exists(select 1 from private.website_inquiry_appointments where inquiry_id='00000000-0000-4000-8000-000000000027' and site_address='Synthetic confirmed road 25' and site_address_detail='Synthetic unit 201') then raise exception 'confirmed address not stored';end if;
 if not exists(select 1 from private.website_inquiry_appointments where inquiry_id='00000000-0000-4000-8000-000000000028' and site_address is null and site_address_detail is null and method='office') then raise exception 'office address required or leaked';end if;
 if exists(select 1 from jsonb_array_elements((select value::jsonb from public.sync_data where key='daham_consult_v1')) r where r->>'schedDate'<>'') then raise exception 'legacy array mutated'; end if;
end $$;
