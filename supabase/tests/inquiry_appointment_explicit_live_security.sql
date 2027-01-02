-- Existing synthetic fixture has both consumed staged token 8 and an unused
-- live token e. Explicit public-live wrapper must deny staged credentials.
update private.inquiry_appointment_link_config set enabled=false,test_inquiry_id='00000000-0000-4000-8000-000000000108';
set role service_role;
do $$ declare d date:=(now() at time zone 'Asia/Seoul')::date+5; begin
 if public.inspect_inquiry_appointment_link_live(repeat('8',64)) is distinct from '{"usable":false}'::jsonb then raise exception 'live inspected staged token';end if;
 if public.available_inquiry_appointment_link_live(repeat('8',64),d,'office') is distinct from '{"usable":false}'::jsonb then raise exception 'live exposed staged availability';end if;
 if public.submit_inquiry_appointment_link_live(repeat('8',64),d,time '14:00','office',null,null,true) is distinct from '{"accepted":false}'::jsonb then raise exception 'live accepted staged replay';end if;
 if public.inspect_inquiry_appointment_link_live(repeat('e',64)) is distinct from '{"usable":false}'::jsonb then raise exception 'live exposed token during staging';end if;
end $$;
reset role;
-- Explicit live config set only in this synthetic DB, never migration default.
update private.inquiry_appointment_link_config set enabled=true,test_inquiry_id=null;
set role service_role;
do $$ declare d date:=(now() at time zone 'Asia/Seoul')::date+6; v jsonb; begin
 if public.inspect_inquiry_appointment_link_stage(repeat('e',64)) is distinct from '{"usable":false}'::jsonb then raise exception 'stage inspected live';end if;
 if public.inspect_inquiry_appointment_link_live(repeat('8',64)) is distinct from '{"usable":false}'::jsonb then raise exception 'live inspected test token';end if;
 if public.inspect_inquiry_appointment_link_live(repeat('e',64)) is distinct from '{"usable":true}'::jsonb then raise exception 'valid live inspect failed';end if;
 v:=public.available_inquiry_appointment_link_live(repeat('e',64),d,'office');
 if v->'slots' is distinct from '["14:00","15:00","16:00","17:00","18:00","19:00"]'::jsonb then raise exception 'live slots failed';end if;
 if public.submit_inquiry_appointment_link_live(repeat('e',64),d,time '14:00','office',null,null,true) is distinct from '{"accepted":true}'::jsonb then raise exception 'live submit failed';end if;
 if public.submit_inquiry_appointment_link_live(repeat('e',64),d,time '14:00','office',null,null,true) is distinct from '{"accepted":true}'::jsonb then raise exception 'live same replay failed';end if;
 if public.submit_inquiry_appointment_link_live(repeat('e',64),d,time '15:00','office',null,null,true) is distinct from '{"accepted":false}'::jsonb then raise exception 'live changed replay accepted';end if;
 if has_function_privilege('anon','public.inspect_inquiry_appointment_link_live(text)','EXECUTE') or has_function_privilege('authenticated','public.submit_inquiry_appointment_link_live(text,date,time,text,text,text,boolean)','EXECUTE') then raise exception 'live direct RPC leaked';end if;
end $$;
reset role;
do $$ begin
 if not exists(select 1 from private.website_inquiry_appointment_requests where inquiry_id='00000000-0000-4000-8000-000000000105' and submission_source='customer_link' and not link_test and hold_until>now()) then raise exception 'live hold absent';end if;
end $$;
update private.inquiry_appointment_link_config set enabled=false;
