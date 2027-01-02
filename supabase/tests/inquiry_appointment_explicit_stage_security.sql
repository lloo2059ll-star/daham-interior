-- Stage endpoint denies live config even when live token exists.
update private.inquiry_appointment_link_config set enabled=true,test_inquiry_id=null;
set role service_role;
do $$ declare d date:=(now() at time zone 'Asia/Seoul')::date+4; begin
 if public.inspect_inquiry_appointment_link_stage(repeat('e',64)) is distinct from '{"usable":false}'::jsonb then raise exception 'stage exposes live token';end if;
 if public.available_inquiry_appointment_link_stage(repeat('e',64),d,'office') is distinct from '{"usable":false}'::jsonb then raise exception 'stage exposes live availability';end if;
 if public.submit_inquiry_appointment_link_stage(repeat('e',64),d,time '14:00','office',null,null,true) is distinct from '{"accepted":false}'::jsonb then raise exception 'stage accepted live submit';end if;
 if has_function_privilege('authenticated','public.inspect_inquiry_appointment_link_stage(text)','EXECUTE') or has_function_privilege('anon','public.submit_inquiry_appointment_link_stage(text,date,time,text,text,text,boolean)','EXECUTE') then raise exception 'stage RPC exposed';end if;
end $$;
reset role;
-- Exact configured synthetic ID permits only same consumed replay while staged.
update private.inquiry_appointment_link_config set enabled=false,test_inquiry_id='00000000-0000-4000-8000-000000000106';
set role service_role;
do $$ declare d date:=(now() at time zone 'Asia/Seoul')::date+4; begin
 if public.submit_inquiry_appointment_link_stage(repeat('4',64),d,time '14:00','office',null,null,true) is distinct from '{"accepted":true}'::jsonb then raise exception 'stage exact replay denied';end if;
 if public.submit_inquiry_appointment_link_stage(repeat('4',64),d,time '15:00','office',null,null,true) is distinct from '{"accepted":false}'::jsonb then raise exception 'stage changed replay accepted';end if;
end $$;
reset role;
-- Test finish cannot touch a live token; live finish cannot touch test token.
set role service_role;
do $$ declare t uuid; live_ticket uuid; begin
 -- Use fake tickets for safe negative check; existing records terminal.
 if public.finish_inquiry_sms_relay_appointment_test(repeat('a',64),gen_random_uuid(),'00000000-0000-4000-8000-000000000105','failed',null) then raise exception 'test finished live';end if;
 if public.finish_inquiry_sms_relay_appointment_live(repeat('a',64),gen_random_uuid(),'00000000-0000-4000-8000-000000000106','failed',null) then raise exception 'live finished test';end if;
end $$;
reset role;
update private.inquiry_appointment_link_config set test_inquiry_id=null;
-- End-to-end stage-only path, synthetic fixture only; exact staged finish
-- and live finish denial with the SAME actual claim ticket, then public link.
insert into public.website_inquiries(id,created_at,source_channel,site_name,area,budget,move_date,message,privacy_consent,name,phone,email,address,address_detail)
values('00000000-0000-4000-8000-000000000108',now()-interval '1 minute','website','','','',null,'',true,'Synthetic','01012345671','','','');
update private.inquiry_sms_config set enabled=false,test_inquiry_id='00000000-0000-4000-8000-000000000108';
update private.inquiry_appointment_link_config set enabled=false,test_inquiry_id='00000000-0000-4000-8000-000000000108';
insert into private.inquiry_sms_outbox(inquiry_id,received_at,requested_by,request_text,requested_at,attach_card,include_schedule_link)
values('00000000-0000-4000-8000-000000000108',now(),'00000000-0000-4000-8000-000000000011','다함 인테리어 문의',now(),true,true);
set role service_role;
do $$ declare j record; d date:=(now() at time zone 'Asia/Seoul')::date+5; v jsonb; begin
 select * into j from public.claim_inquiry_sms_relay_v3(repeat('a',64),'test',repeat('8',64));
 if not j.is_test or not j.link_issued or j.inquiry_id is distinct from '00000000-0000-4000-8000-000000000108'::uuid then raise exception 'stage claim absent';end if;
 if public.finish_inquiry_sms_relay_appointment_live(repeat('a',64),j.claim_id,j.inquiry_id,'accepted','MTEST') then raise exception 'live finished actual test ticket';end if;
 if not public.finish_inquiry_sms_relay_appointment_test(repeat('a',64),j.claim_id,j.inquiry_id,'accepted','MTEST') then raise exception 'stage finish failed';end if;
 if public.inspect_inquiry_appointment_link_stage(repeat('8',64)) is distinct from '{"usable":true}'::jsonb then raise exception 'stage inspect failed';end if;
 v:=public.available_inquiry_appointment_link_stage(repeat('8',64),d,'office');
 if v->'slots' is distinct from '["14:00","15:00","16:00","17:00","18:00","19:00"]'::jsonb then raise exception 'stage slots failed';end if;
 if public.submit_inquiry_appointment_link_stage(repeat('8',64),d,time '14:00','office',null,null,true) is distinct from '{"accepted":true}'::jsonb then raise exception 'stage submit failed';end if;
end $$;
reset role;
update private.inquiry_appointment_link_config set test_inquiry_id=null;
