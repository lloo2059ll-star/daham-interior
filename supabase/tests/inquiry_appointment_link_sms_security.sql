-- Disposable synthetic only. No live SMS and no provider use.
insert into private.website_inquiry_readers(profile_id) values ('00000000-0000-4000-8000-000000000011'),('00000000-0000-4000-8000-000000000012');
insert into private.website_inquiry_sms_senders(profile_id) values ('00000000-0000-4000-8000-000000000011'),('00000000-0000-4000-8000-000000000012');
insert into private.website_inquiry_appointment_writers(profile_id) values ('00000000-0000-4000-8000-000000000011');
update private.inquiry_sms_config set enabled=true,dispatch_mode='reader',mms_enabled=true,starts_at=now()-interval '1 hour',receipt_text='다함 인테리어 문의',relay_token_sha256=repeat('a',64);
insert into public.website_inquiries(id,created_at,source_channel,site_name,area,budget,move_date,message,privacy_consent,name,phone,email,address,address_detail)
select ('00000000-0000-4000-8000-00000000010'||g)::uuid, now()-interval '1 minute','website','','','',null,'',true,'Synthetic','0101234567'||g,'','','' from generate_series(1,5) g;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000011',false);
do $$ begin
 begin perform public.request_website_inquiry_sms_v3('00000000-0000-4000-8000-000000000101','다함 인테리어 문의',true,true);raise exception 'disabled accepted';exception when insufficient_privilege then null;end;
end $$;
reset role;
update private.inquiry_appointment_link_config set enabled=true;
set role authenticated;
do $$ begin
 if not (select link_available from public.get_website_inquiry_sms_status_v3(array['00000000-0000-4000-8000-000000000101'::uuid])) then raise exception 'eligible flag missing';end if;
 begin perform public.request_website_inquiry_sms_v3('00000000-0000-4000-8000-000000000101','다함 인테리어 문의 https://evil.example',true,true);raise exception 'arbitrary URL accepted';exception when invalid_parameter_value then null;end;
 begin perform public.request_website_inquiry_sms_v3('00000000-0000-4000-8000-000000000101','다함 인테리어 문의 '||repeat('x',1916),true,true);raise exception 'oversize accepted';exception when invalid_parameter_value then null;end;
 if public.request_website_inquiry_sms_v3('00000000-0000-4000-8000-000000000101','다함 인테리어 문의',true,true)<>'pending' then raise exception 'link not queued';end if;
 if public.request_website_inquiry_sms('00000000-0000-4000-8000-000000000102','다함 인테리어 문의',false)<>'pending' then raise exception 'normal not queued';end if;
 begin perform public.request_website_inquiry_sms_v3('00000000-0000-4000-8000-000000000102','다함 인테리어 문의',true,true);raise exception 'normal job promoted to link';exception when invalid_parameter_value then null;end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000012',false);
do $$ begin
 begin perform public.request_website_inquiry_sms_v3('00000000-0000-4000-8000-000000000103','다함 인테리어 문의',true,true);raise exception 'sender-only accepted';exception when insufficient_privilege then null;end;
end $$;
reset role;
set role service_role;
do $$ declare j record;
begin
 select * into j from public.claim_inquiry_sms_relay_v2(repeat('a',64),'live');
 if j.inquiry_id is distinct from '00000000-0000-4000-8000-000000000102'::uuid then raise exception 'legacy claim must skip link jobs';end if;
 if not public.finish_inquiry_sms_relay(repeat('a',64),j.claim_id,j.inquiry_id,'accepted','M1') then raise exception 'legacy finish failed';end if;
 select * into j from public.claim_inquiry_sms_relay_v3(repeat('a',64),'live',repeat('b',64));
 if j.inquiry_id is distinct from '00000000-0000-4000-8000-000000000101'::uuid or j.link_issued is distinct from true or j.receipt_text<>'다함 인테리어 문의' then raise exception 'link claim not issued';end if;
 if not public.finish_inquiry_sms_relay_v3(repeat('a',64),j.claim_id,j.inquiry_id,'failed',null) then raise exception 'failed finish failed';end if;
end $$;
reset role;
do $$ begin
 if not exists(select 1 from private.inquiry_appointment_link_tokens where token_hash=repeat('b',64) and revoked_at is not null and expires_at-issued_at=interval '72 hours') then raise exception 'digest / expiry / revoke missing';end if;
 if exists(select 1 from private.inquiry_sms_outbox where request_text like '%http%' or request_text like '%'||repeat('b',64)||'%') then raise exception 'credential in outbox';end if;
end $$;
-- A queued link must fail closed if the exact writer grant is revoked.
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000011',false);
do $$ begin
 if public.request_website_inquiry_sms_v3('00000000-0000-4000-8000-000000000103','다함 인테리어 문의',false,true)<>'pending' then raise exception 'link not queued';end if;
 if public.request_website_inquiry_sms_v3('00000000-0000-4000-8000-000000000103','다함 인테리어 문의',false,true)<>'pending' then raise exception 'link retry duplicated';end if;
end $$;
reset role;
update private.website_inquiry_appointment_writers set enabled=false;
set role service_role;
do $$ begin
 if exists(select 1 from public.claim_inquiry_sms_relay_v3(repeat('a',64),'live',repeat('c',64))) then raise exception 'revoked writer link job sent';end if;
end $$;
reset role;
do $$ begin
 if (select status from private.inquiry_sms_outbox where inquiry_id='00000000-0000-4000-8000-000000000103')<>'failed' then raise exception 'revoked job not failed';end if;
 if exists(select 1 from private.inquiry_appointment_link_tokens where token_hash=repeat('c',64)) then raise exception 'revoked token issued';end if;
end $$;
update private.website_inquiry_appointment_writers set enabled=true;
set role authenticated;
do $$ begin
 if public.request_website_inquiry_sms_v3('00000000-0000-4000-8000-000000000104','다함 인테리어 문의',false,true)<>'pending' then raise exception 'link not queued';end if;
 if public.request_website_inquiry_sms_v3('00000000-0000-4000-8000-000000000105','다함 인테리어 문의',false,true)<>'pending' then raise exception 'link not queued';end if;
end $$;
reset role;
-- A pending preference created after queue must prevent a later link grant.
insert into private.website_inquiry_appointment_requests(inquiry_id,reader_id,method,customer_reply_attested)
values('00000000-0000-4000-8000-000000000104','00000000-0000-4000-8000-000000000011','office',true);
set role service_role;
do $$ declare j record; begin
 if exists(select 1 from public.claim_inquiry_sms_relay_v3(repeat('a',64),'live',repeat('d',64))) then raise exception 'pending appointment link sent';end if;
 select * into j from public.claim_inquiry_sms_relay_v3(repeat('a',64),'live',repeat('e',64));
 if j.inquiry_id is distinct from '00000000-0000-4000-8000-000000000105'::uuid or j.link_issued is distinct from true then raise exception 'valid link not issued';end if;
 if not public.finish_inquiry_sms_relay_v3(repeat('a',64),j.claim_id,j.inquiry_id,'uncertain',null) then raise exception 'uncertain finish failed';end if;
end $$;
reset role;
do $$ begin
 if not exists(select 1 from private.inquiry_appointment_link_tokens where token_hash=repeat('e',64) and revoked_at is null) then raise exception 'uncertain token should not be revoked';end if;
 if exists(select 1 from private.inquiry_appointment_link_tokens where token_hash=repeat('d',64)) then raise exception 'pending appointment token issued';end if;
 if has_function_privilege('authenticated','public.claim_inquiry_sms_relay_v3(text,text,text)','execute') or
 has_function_privilege('service_role','private.claim_inquiry_sms_dispatch(boolean)','execute') then raise exception 'claim helper exposed';end if;
end $$;
