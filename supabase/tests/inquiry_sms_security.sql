do $$
begin
 if (select enabled from private.inquiry_sms_config) then raise exception 'not disabled by default'; end if;
 if has_function_privilege('authenticated','public.claim_inquiry_sms()','EXECUTE') or has_function_privilege('anon','public.claim_inquiry_sms()','EXECUTE') then raise exception 'claim exposed'; end if;
 if has_function_privilege('authenticated','public.finish_inquiry_sms(uuid,text,text)','EXECUTE') or has_function_privilege('anon','public.finish_inquiry_sms(uuid,text,text)','EXECUTE') then raise exception 'finish exposed'; end if;
 if has_table_privilege('authenticated','private.inquiry_sms_outbox','SELECT') or has_table_privilege('anon','private.inquiry_sms_outbox','SELECT') then raise exception 'outbox exposed'; end if;
end $$;
insert into public.website_inquiries values ('00000000-0000-4000-8000-000000000001','01012345678','website',true,now());
do $$ begin if exists(select 1 from private.inquiry_sms_outbox) then raise exception 'disabled enqueue'; end if; end $$;
-- Override start only inside this disposable fixture (production stays at 1/4).
update private.inquiry_sms_config set enabled=true, starts_at=now()-interval '1 minute', receipt_text='다함 인테리어입니다. 견적문의가 접수되었습니다. 감사합니다.';
insert into public.website_inquiries values
 ('00000000-0000-4000-8000-000000000002','010-1234-5678','website',true,now()),
 ('00000000-0000-4000-8000-000000000003','01012345678','website',true,now()),
 ('00000000-0000-4000-8000-000000000004','01012345679','naver_blog',true,now()),
 ('00000000-0000-4000-8000-000000000005','01012345677','website',false,now()),
 ('00000000-0000-4000-8000-000000000006','02-123-4567','website',true,now()),
 ('00000000-0000-4000-8000-000000000007','01012345670','website',true,now());
do $$ begin if (select count(*) from private.inquiry_sms_outbox)<>4 then raise exception 'website eligibility mismatch'; end if; end $$;
set role service_role;
do $$
declare c record;
begin
 select * into c from public.claim_inquiry_sms();
 if c.inquiry_id is null or c.phone <> '01012345678' then raise exception 'wrong canonical phone'; end if;
 perform public.finish_inquiry_sms(c.inquiry_id,'accepted','MTEST0001');
 select * into c from public.claim_inquiry_sms();
 if c.phone <> '01012345670' then raise exception 'duplicate or invalid recipient claimed'; end if;
 perform public.finish_inquiry_sms(c.inquiry_id,'uncertain',null);
 if exists(select 1 from public.claim_inquiry_sms()) then raise exception 'claimed duplicate/invalid/uncertain'; end if;
end $$;
reset role;
do $$ begin
 if (select count(*) from private.inquiry_sms_outbox where status='suppressed')<>2 then raise exception 'suppression count'; end if;
 if (select count(*) from private.inquiry_sms_outbox where status='accepted')<>1 then raise exception 'acceptance absent'; end if;
end $$;
update private.inquiry_sms_config set enabled=false;
insert into public.website_inquiries values ('00000000-0000-4000-8000-000000000008','01012345671','website',true,now());
set role service_role;
do $$ begin if exists(select 1 from public.claim_inquiry_sms()) then raise exception 'claim while disabled'; end if; end $$;
reset role;

-- Re-enable and demonstrate expiry, stale claims, and global cap in synthetic DB.
update private.inquiry_sms_config set enabled=true, starts_at=now()-interval '1 day';
insert into public.website_inquiries values
 ('00000000-0000-4000-8000-000000000009','01012345672','website',true,now()),
 ('00000000-0000-4000-8000-000000000010','01012345673','website',true,now());
update private.inquiry_sms_outbox set received_at=now()-interval '31 minutes' where inquiry_id='00000000-0000-4000-8000-000000000009';
update private.inquiry_sms_outbox set status='sending',claimed_at=now()-interval '6 minutes' where inquiry_id='00000000-0000-4000-8000-000000000010';
set role service_role;
do $$ begin if exists(select 1 from public.claim_inquiry_sms()) then raise exception 'expired or stale claim resent'; end if; end $$;
reset role;
do $$ begin
 if (select status from private.inquiry_sms_outbox where inquiry_id='00000000-0000-4000-8000-000000000009')<>'expired' then raise exception 'did not expire'; end if;
 if (select status from private.inquiry_sms_outbox where inquiry_id='00000000-0000-4000-8000-000000000010')<>'uncertain' then raise exception 'stale did not become uncertain'; end if;
end $$;
insert into public.website_inquiries
select ('00000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,('0100000'||lpad(n::text,4,'0')),'website',true,now()
from generate_series(11,35) n;
set role service_role;
do $$ declare job record; n integer:=0; begin
 loop
  select * into job from public.claim_inquiry_sms();
  exit when job.inquiry_id is null;
  perform public.finish_inquiry_sms(job.inquiry_id,'failed',null);
  n:=n+1;
 end loop;
 if n<>17 then raise exception 'cap failed, expected 17 additional attempts, got %',n; end if;
end $$;
reset role;
