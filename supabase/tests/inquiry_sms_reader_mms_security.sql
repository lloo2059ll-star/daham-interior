insert into public.website_inquiries values('00000000-0000-4000-8000-000000000106','01012345676','website',true,now());
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000011',false);
do $$ begin
 begin
 perform public.request_website_inquiry_sms('00000000-0000-4000-8000-000000000106','다함 인테리어 견적문의 감사합니다.',true);
 raise exception 'unconfigured MMS accepted';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
update private.inquiry_sms_config set mms_enabled=true;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000011',false);
do $$ declare ready record; begin
 select * into ready from public.get_website_inquiry_sms_status_v2(array['00000000-0000-4000-8000-000000000106'::uuid]);
 if ready.state<>'ready' or not ready.card_available then raise exception 'card status missing'; end if;
 if public.request_website_inquiry_sms('00000000-0000-4000-8000-000000000106','다함 인테리어 견적문의 감사합니다.',true)<>'pending' then raise exception 'MMS not queued'; end if;
end $$;
reset role;
update private.inquiry_sms_config set relay_token_sha256=repeat('a',64);
set role service_role;
do $$ declare j record; begin
 select * into j from public.claim_inquiry_sms_relay_v2(repeat('a',64),'live');
 if j.inquiry_id is distinct from '00000000-0000-4000-8000-000000000106'::uuid or j.attach_card is distinct from true or j.phone<>'01012345676' then raise exception 'MMS claim invalid'; end if;
 if not public.finish_inquiry_sms_relay(repeat('a',64),j.claim_id,j.inquiry_id,'accepted','MMMS1') then raise exception 'MMS finish failed'; end if;
end $$;
reset role;
