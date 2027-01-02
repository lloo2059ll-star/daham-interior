-- owner-only grant to one verified isolated reader. Other reader never gains send.
insert into private.website_inquiry_sms_senders(profile_id) values('00000000-0000-4000-8000-000000000011');
update private.inquiry_sms_config set enabled=true,dispatch_mode='reader',starts_at=clock_timestamp()-interval '20 minutes',receipt_text='기본 상담 접수 안내';
insert into public.website_inquiries values
('00000000-0000-4000-8000-000000000101','01012345678','website',true,now()),
('00000000-0000-4000-8000-000000000102','01012345679','website',false,now()),
('00000000-0000-4000-8000-000000000103','01012345670','naver',true,now()),
('00000000-0000-4000-8000-000000000104','01012345677','website',true,now()-interval '31 minutes'),
('00000000-0000-4000-8000-000000000105','01012345678','website',true,now());
do $$ begin
 if exists(select 1 from private.inquiry_sms_outbox) then raise exception 'reader mode auto-queued'; end if;
 if has_function_privilege('anon','public.request_website_inquiry_sms(uuid,text)','EXECUTE') then raise exception 'anonymous send possible'; end if;
end $$;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000012',false);
do $$ begin
 begin
  perform public.request_website_inquiry_sms('00000000-0000-4000-8000-000000000101','다함 인테리어 견적문의 감사합니다.');
  raise exception 'ordinary reader could send';
 exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000011',false);
do $$ declare s text; k int; begin
 select state into s from public.get_website_inquiry_sms_status(array['00000000-0000-4000-8000-000000000101'::uuid]);
 if s<>'ready' then raise exception 'not ready: %',s; end if;
 if public.request_website_inquiry_sms('00000000-0000-4000-8000-000000000101',repeat('다함 인테리어 견적문의 감사합니다. ',6))<>'pending' then raise exception 'not pending'; end if;
 if public.request_website_inquiry_sms('00000000-0000-4000-8000-000000000101','다함 인테리어 견적문의 감사합니다.')<>'pending' then raise exception 'idempotency failed'; end if;
 foreach k in array array[102,103,104] loop
 begin
  perform public.request_website_inquiry_sms(('00000000-0000-4000-8000-'||lpad(k::text,12,'0'))::uuid,'다함 인테리어 견적문의 감사합니다.');
  raise exception 'ineligible inquiry could send';
 exception when insufficient_privilege then null; end;
 end loop;
end $$;
reset role;
do $$ begin
 if (select count(*) from private.inquiry_sms_outbox)<>1 then raise exception 'more than one queued'; end if;
 if (select requested_by from private.inquiry_sms_outbox) <> '00000000-0000-4000-8000-000000000011'::uuid then raise exception 'missing request audit'; end if;
end $$;
set role service_role;
do $$ declare j record; begin
 select * into j from public.claim_inquiry_sms();
 if j.inquiry_id is distinct from '00000000-0000-4000-8000-000000000101'::uuid or j.phone<>'01012345678' or octet_length(j.receipt_text)<=90 then raise exception 'wrong LMS claim'; end if;
 perform public.finish_inquiry_sms(j.inquiry_id,'accepted','MTESTLMS');
end $$;
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000011',false);
do $$ begin
 if public.request_website_inquiry_sms('00000000-0000-4000-8000-000000000101','다함 인테리어 견적문의 감사합니다.')<>'accepted' then raise exception 'duplicate accepted state not returned'; end if;
 perform public.request_website_inquiry_sms('00000000-0000-4000-8000-000000000105','다함 인테리어 견적문의 감사합니다.');
end $$;
reset role;
set role service_role;
do $$ begin if exists(select 1 from public.claim_inquiry_sms()) then raise exception 'duplicate phone claimed'; end if; end $$;
reset role;
do $$ begin
 if (select status from private.inquiry_sms_outbox where inquiry_id='00000000-0000-4000-8000-000000000105')<>'suppressed' then raise exception 'duplicate phone not suppressed'; end if;
end $$;
