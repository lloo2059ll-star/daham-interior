-- Synthetic only; previous fixtures deliberately revoked the account.
update private.website_inquiry_readers set enabled=true where profile_id='00000000-0000-4000-8000-000000000011';
update private.website_inquiry_appointment_writers set enabled=true where profile_id='00000000-0000-4000-8000-000000000011';
insert into public.website_inquiries
select ('00000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,now()-interval '1 day','website','Synthetic site','34','',null,'Synthetic',true,'SYNTHETIC','SYNTHETIC','synthetic@example.invalid','SYNTHETIC',''
from generate_series(29,34) n;
update public.website_inquiries set address='Synthetic road 12',address_detail='Synthetic unit 101' where id='00000000-0000-4000-8000-000000000030';
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000011',false);
do $$ declare first uuid; again uuid; d date:=(now() at time zone 'Asia/Seoul')::date+1; rows jsonb; begin
 begin perform public.submit_website_inquiry_appointment_request('00000000-0000-4000-8000-000000000029',d,time '13:59','site',null,null,true);raise exception 'early time accepted';exception when invalid_parameter_value then null;end;
 begin perform public.submit_website_inquiry_appointment_request('00000000-0000-4000-8000-000000000029',d,time '14:00','site',null,null,false);raise exception 'unattested reply accepted';exception when invalid_parameter_value then null;end;
 begin perform public.submit_website_inquiry_appointment_request('00000000-0000-4000-8000-000000000029',null,null,null,null,null,true);raise exception 'empty reply accepted';exception when invalid_parameter_value then null;end;
 begin perform public.submit_website_inquiry_appointment_request('00000000-0000-4000-8000-000000000022',d,null,'office',null,null,true);raise exception 'no consent accepted';exception when insufficient_privilege then null;end;
 begin perform public.submit_website_inquiry_appointment_request('00000000-0000-4000-8000-000000000029',d,null,'office','Synthetic road 12','Unit 101',true);raise exception 'office address accepted';exception when invalid_parameter_value then null;end;
 begin perform public.submit_website_inquiry_appointment_request('00000000-0000-4000-8000-000000000029',d,null,'site','Synthetic road 12',null,true);raise exception 'partial site address accepted';exception when invalid_parameter_value then null;end;
 begin perform public.submit_website_inquiry_appointment_request('00000000-0000-4000-8000-000000000021',d,null,'office',null,null,true);raise exception 'already confirmed inquiry accepted';exception when invalid_parameter_value then null;end;
 first:=public.submit_website_inquiry_appointment_request('00000000-0000-4000-8000-000000000029',d,null,'site',null,null,true);
 again:=public.submit_website_inquiry_appointment_request('00000000-0000-4000-8000-000000000029',d,null,'site',null,null,true);
 if first is null or first is distinct from again then raise exception 'request not idempotent';end if;
 begin perform public.submit_website_inquiry_appointment_request('00000000-0000-4000-8000-000000000029',d,time '14:00','site',null,null,true);raise exception 'request overwritten';exception when invalid_parameter_value then null;end;
 perform public.submit_website_inquiry_appointment_request('00000000-0000-4000-8000-000000000030',d,time '14:00','site',null,null,true);
 perform public.submit_website_inquiry_appointment_request('00000000-0000-4000-8000-000000000031',null,time '15:00','site','Synthetic road 25','Unit 201',true);
 perform public.submit_website_inquiry_appointment_request('00000000-0000-4000-8000-000000000032',null,null,'office',null,null,true);
 perform public.submit_website_inquiry_appointment_request('00000000-0000-4000-8000-000000000033',d,null,null,null,null,true);
 select jsonb_agg(to_jsonb(r)) into rows from public.get_website_inquiry_appointment_requests(array['00000000-0000-4000-8000-000000000029'::uuid,'00000000-0000-4000-8000-000000000030'::uuid,'00000000-0000-4000-8000-000000000031'::uuid]) r;
 if exists(select 1 from jsonb_array_elements(rows) r where r ? 'site_address' or r ? 'site_address_detail' or r ? 'phone') then raise exception 'contact projection leaked';end if;
 if (select state from public.get_website_inquiry_appointment_requests(array['00000000-0000-4000-8000-000000000029'::uuid]))<>'pending' then raise exception 'pending state lost';end if;
 begin perform public.list_website_inquiry_appointment_requests(100);raise exception 'reader broad view';exception when insufficient_privilege then null;end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000012',false);
do $$ begin
 begin perform public.submit_website_inquiry_appointment_request('00000000-0000-4000-8000-000000000034',null,null,'office',null,null,true);raise exception 'other reader accepted';exception when insufficient_privilege then null;end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000013',false);
do $$ begin
 if (select count(*) from public.list_website_inquiry_appointment_requests(100))<>5 then raise exception 'staff requests missing';end if;
 begin perform public.submit_website_inquiry_appointment_request('00000000-0000-4000-8000-000000000034',null,null,'office',null,null,true);raise exception 'ordinary staff can submit';exception when insufficient_privilege then null;end;
end $$;
reset role;
do $$ begin
 if (select count(*) from private.website_inquiry_appointments)<>3 then raise exception 'pending created confirmed event';end if;
 if (select count(*) from private.website_inquiry_appointment_requests)<>5 then raise exception 'request duplicate';end if;
 if not exists(select 1 from private.website_inquiry_appointment_requests where inquiry_id='00000000-0000-4000-8000-000000000029' and requested_time is null and site_address is null) then raise exception 'incomplete reply fabricated values';end if;
 if not exists(select 1 from private.website_inquiry_appointment_requests where inquiry_id='00000000-0000-4000-8000-000000000030' and address_source='original') then raise exception 'original address not reused';end if;
 if not exists(select 1 from private.website_inquiry_appointment_requests where inquiry_id='00000000-0000-4000-8000-000000000031' and address_source='reported') then raise exception 'reported address not recorded';end if;
 if has_table_privilege('authenticated','private.website_inquiry_appointment_requests','UPDATE') or has_function_privilege('anon','public.submit_website_inquiry_appointment_request(uuid,date,time without time zone,text,text,text,boolean)','EXECUTE') then raise exception 'broad request privileges';end if;
end $$;
