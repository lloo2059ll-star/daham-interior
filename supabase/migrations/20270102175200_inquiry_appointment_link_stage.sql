-- Explicit owner-number staging only; no config seeded/enabled by migration.
begin;
alter table private.inquiry_appointment_link_config
 add column test_inquiry_id uuid references public.website_inquiries(id) on delete set null,
 add constraint inquiry_link_test_exclusive check(not enabled or test_inquiry_id is null);
alter table private.inquiry_appointment_link_tokens add column is_test boolean not null default false;
alter table private.website_inquiry_appointment_requests
 add column link_test boolean not null default false,
 add constraint inquiry_link_test_request_source check(not link_test or submission_source='customer_link');
create or replace function private.inquiry_link_slot_available(p_date date,p_time time,p_method text,p_ignore_inquiry uuid default null)
returns boolean language plpgsql security definer set search_path='' as $$
declare candidate timestamp; cr jsonb; gr jsonb; r jsonb; reserved jsonb; k text; m text; consultation jsonb;
begin
 if p_date is null or p_time is null or p_method is null or p_method not in ('site','office') or not isfinite(p_date) then return false;end if;
 candidate:=p_date+p_time;
 if exists(select 1 from private.website_inquiry_appointments a
 where a.inquiry_id is distinct from p_ignore_inquiry
 and private.inquiry_link_conflicts(candidate,p_method,a.starts_at at time zone 'Asia/Seoul',a.method)) then return false;end if;
 if exists(select 1 from private.website_inquiry_appointment_requests r
 where r.submission_source='customer_link' and not r.link_test and r.hold_until>clock_timestamp() and r.hold_released_at is null
 and r.inquiry_id is distinct from p_ignore_inquiry
 and not exists(select 1 from private.website_inquiry_appointments a where a.inquiry_id=r.inquiry_id)
 and private.inquiry_link_conflicts(candidate,p_method,r.requested_date+r.requested_time,r.method)) then return false;end if;
 select s.value::jsonb into cr from public.sync_data s where s.key='daham_consult_v1';
 select s.value::jsonb into gr from public.sync_data s where s.key='daham_schedule_general_v1';
 if jsonb_typeof(cr) is distinct from 'array' or (gr is not null and jsonb_typeof(gr) is distinct from 'array') then return false;end if;
 for r in select value from jsonb_array_elements(cr) loop
  if jsonb_typeof(r)<>'object' then return false;end if;
  if r->>'status'='cancelled' or (p_ignore_inquiry is not null and r->>'websiteInquiryId'=p_ignore_inquiry::text) then continue;end if;
  m:=case when r->>'schedPlace'='사무실 방문' then 'office' else 'site' end;
  if private.inquiry_link_legacy_conflicts(candidate,p_method,r->>'schedDate',null,r->>'schedTime',m) then return false;end if;
  reserved:=r->'scheduleReservations';
  if reserved is null or reserved='null'::jsonb or reserved='[]'::jsonb then continue;end if;
  if jsonb_typeof(reserved)<>'object' then return false;end if;
  for k,reserved in select key,value from jsonb_each(reserved) loop
   if jsonb_typeof(reserved)<>'object' then return false;end if;
   m:=case when k='consultationInquiry' and r->>'schedPlace'='사무실 방문'
        and reserved->>'date'=r->>'schedDate' and reserved->>'time'=r->>'schedTime' then 'office' else 'site' end;
   if private.inquiry_link_legacy_conflicts(candidate,p_method,reserved->>'date',null,reserved->>'time',m) then return false;end if;
  end loop;
 end loop;
 for r in select value from jsonb_array_elements(coalesce(gr,'[]'::jsonb)) loop
  if jsonb_typeof(r)<>'object' then return false;end if;
  if r->>'status'='cancelled' or (p_ignore_inquiry is not null and r->>'consultationId'='web_'||replace(p_ignore_inquiry::text,'-','')) then continue;end if;
  if nullif(r->>'start','') is null then return false;end if;
  m:='site';
  if r->>'eventType'='consultation_inquiry' and r->>'consultationId' is not null then
   select c into consultation from jsonb_array_elements(cr) c where c->>'id'=r->>'consultationId' limit 1;
   if consultation->>'schedPlace'='사무실 방문' and consultation->>'schedDate'=r->>'start' and consultation->>'schedTime'=r->>'startTime' then m:='office';end if;
  end if;
  if private.inquiry_link_legacy_conflicts(candidate,p_method,r->>'start',r->>'end',r->>'startTime',m) then return false;end if;
 end loop;
 return true;
exception when others then return false;
end $$;

create or replace function private.inquiry_link_valid(p_hash text,p_allow_consumed boolean default false)
returns boolean language sql security definer set search_path='' as $$
 select exists(select 1 from private.inquiry_appointment_link_tokens t
 join public.website_inquiries i on i.id=t.inquiry_id and i.privacy_consent and i.source_channel='website'
 join private.inquiry_appointment_link_config c on c.singleton
 and ((c.enabled and c.test_inquiry_id is null and not t.is_test)
 or (not c.enabled and c.test_inquiry_id=t.inquiry_id and t.is_test))
 where t.token_hash=p_hash and t.revoked_at is null and t.expires_at>clock_timestamp()
 and (t.consumed_at is null or p_allow_consumed)
 and (p_allow_consumed or (not exists(select 1 from private.website_inquiry_appointment_requests r where r.inquiry_id=t.inquiry_id)
 and not exists(select 1 from private.website_inquiry_appointments a where a.inquiry_id=t.inquiry_id)))
 and private.inquiry_appointment_writer_valid(t.issuer_id))
$$;

create or replace function public.submit_inquiry_appointment_link(p_hash text,p_date date,p_time time,p_method text,p_address text,p_detail text,p_attested boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare tok private.inquiry_appointment_link_tokens%rowtype; i record; addr text:=nullif(btrim(p_address),''); detail text:=nullif(btrim(p_detail),'');
 source text; rid uuid; digest text; t timestamptz:=clock_timestamp();
begin
 if p_attested is distinct from true or p_date is null or p_time is null or p_method is null or not isfinite(p_date)
 or p_method not in ('site','office') or p_time not in (time '14:00',time '15:00',time '16:00',time '17:00',time '18:00',time '19:00')
 or p_date<(t at time zone 'Asia/Seoul')::date or p_date>(t at time zone 'Asia/Seoul')::date+90
 or (p_date+p_time) at time zone 'Asia/Seoul'<=t or (addr is null)<>(detail is null)
 or (addr is not null and (char_length(addr)>300 or char_length(detail)>200)) then return '{"accepted":false}'::jsonb;end if;
 -- The canonical digest binds exact submitted preference and address, not an identity.
 digest:=encode(sha256(convert_to(jsonb_build_array(p_date,p_time,p_method,addr,detail,p_attested)::text,'UTF8')),'hex');
 perform pg_advisory_xact_lock(hashtext('daham-website-inquiry-appointment-v1'));
 select * into tok from private.inquiry_appointment_link_tokens x where x.token_hash=p_hash for update;
 if tok.token_hash is null or not private.inquiry_link_valid(p_hash,true) then return '{"accepted":false}'::jsonb;end if;
 perform 1 from private.website_inquiry_appointment_writers w where w.profile_id=tok.issuer_id for share;
 perform 1 from private.website_inquiry_readers r where r.profile_id=tok.issuer_id for share;
 perform 1 from private.inquiry_appointment_link_config c where c.singleton for share;
 select x.id,x.address,x.address_detail,x.privacy_consent into i from public.website_inquiries x where x.id=tok.inquiry_id for share;
 if not found or i.privacy_consent is not true or not private.inquiry_link_valid(p_hash,true) then return '{"accepted":false}'::jsonb;end if;
 if tok.consumed_at is not null then
  return jsonb_build_object('accepted',tok.submission_hash=digest and tok.consumed_at>clock_timestamp()-interval '10 minutes');
 end if;
 if exists(select 1 from private.website_inquiry_appointment_requests r where r.inquiry_id=i.id)
 or exists(select 1 from private.website_inquiry_appointments a where a.inquiry_id=i.id) then return '{"accepted":false}'::jsonb;end if;
 if p_method='office' then
  if addr is not null then return '{"accepted":false}'::jsonb;end if;
 elsif private.inquiry_site_address_valid(i.address,i.address_detail,true) then
  if addr is not null then return '{"accepted":false}'::jsonb;end if;
  addr:=btrim(i.address);detail:=btrim(i.address_detail);source:='original';
 else
  if not private.inquiry_site_address_valid(addr,detail,false) then return '{"accepted":false}'::jsonb;end if;
  source:='reported';
 end if;
 if not private.inquiry_link_slot_available(p_date,p_time,p_method,null) then return '{"accepted":false}'::jsonb;end if;
 t:=clock_timestamp();
 if (p_date+p_time) at time zone 'Asia/Seoul'<=t then return '{"accepted":false}'::jsonb;end if;
 insert into private.website_inquiry_appointment_requests(inquiry_id,reader_id,requested_date,requested_time,method,site_address,site_address_detail,address_source,customer_reply_attested,submission_source,submitted_at,hold_until,link_test)
 values(i.id,tok.issuer_id,p_date,p_time,p_method,addr,detail,source,true,'customer_link',t,t+interval '24 hours',tok.is_test) returning id into rid;
 update private.inquiry_appointment_link_tokens set consumed_at=t,request_id=rid,submission_hash=digest where token_hash=p_hash;
 return '{"accepted":true}'::jsonb;
exception when unique_violation then return '{"accepted":false}'::jsonb;
end $$;

create or replace function private.guard_inquiry_appointment_link_conflict()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 perform pg_advisory_xact_lock(hashtext('daham-website-inquiry-appointment-v1'));
 if exists(select 1 from private.website_inquiry_appointment_requests r where r.inquiry_id=new.inquiry_id and r.link_test) then raise exception 'Synthetic test request cannot be finalized' using errcode='22023';end if;
 if not exists(select 1 from private.inquiry_appointment_link_config c where c.enabled and c.test_inquiry_id is null)
 and not exists(select 1 from private.website_inquiry_appointment_requests r where r.submission_source='customer_link' and not r.link_test and r.hold_until>clock_timestamp() and r.hold_released_at is null
 and not exists(select 1 from private.website_inquiry_appointments a where a.inquiry_id=r.inquiry_id)) then return new;end if;
 if not private.inquiry_link_slot_available((new.starts_at at time zone 'Asia/Seoul')::date,(new.starts_at at time zone 'Asia/Seoul')::time,new.method,new.inquiry_id)
 then raise exception 'Appointment unavailable' using errcode='22023';end if;
 return new;
end $$;

create or replace function private.claim_inquiry_sms_dispatch(p_link_allowed boolean)
returns table(inquiry_id uuid, phone text, receipt_text text, is_test boolean)
language plpgsql security definer set search_path='' as $$
declare
  c private.inquiry_sms_config%rowtype;
  q record;
  v_now timestamptz;
  v_phone text;
  v_test boolean;
begin
  -- Serialize claim decisions across concurrent workers, not network requests.
  perform pg_advisory_xact_lock(hashtext('daham-inquiry-sms-claim-v1'));
  v_now := clock_timestamp();
  select * into c from private.inquiry_sms_config where singleton;
  -- Operator-controlled single test ID only while regular service is off.
  v_test := not c.enabled and c.test_inquiry_id is not null;
  if (not v_test and (not c.enabled or v_now<c.starts_at)) or c.receipt_text is null then return; end if;
  update private.inquiry_sms_outbox o set status='expired',completed_at=v_now
    where o.status='pending' and (not v_test or o.inquiry_id=c.test_inquiry_id)
      and (o.received_at<v_now-interval '30 minutes' or (not v_test and o.received_at<c.starts_at));
  -- A worker that disappeared after claim may have sent: never reclaim.
  update private.inquiry_sms_outbox o set status='uncertain',completed_at=v_now
    where o.status='sending' and o.claimed_at<v_now-interval '5 minutes';
  if (select count(*) from private.inquiry_sms_outbox o
      where o.claimed_at>=date_trunc('day',v_now at time zone 'Asia/Seoul') at time zone 'Asia/Seoul')>=20 then return; end if;
  for q in
    select o.inquiry_id,i.phone,i.source_channel,i.privacy_consent,o.requested_by,o.request_text,o.attach_card
      from private.inquiry_sms_outbox o join public.website_inquiries i on i.id=o.inquiry_id
      where o.status='pending' and (not v_test or o.inquiry_id=c.test_inquiry_id)
        and (not o.include_schedule_link or p_link_allowed is true) order by o.received_at,o.inquiry_id limit 100
      for update of o
  loop
    v_phone:=private.inquiry_sms_number(q.phone);
    if v_phone is null or q.source_channel<>'website' or q.privacy_consent is not true
       or (not v_test and c.dispatch_mode='reader' and (q.requested_by is null or q.request_text is null or not private.inquiry_sms_sender_valid(q.requested_by)))
       or (q.attach_card and not c.mms_enabled)
       or (not v_test and exists (
          select 1 from private.inquiry_sms_outbox p join public.website_inquiries old on old.id=p.inquiry_id
          where p.claimed_at>=v_now-interval '24 hours'
            and private.inquiry_sms_number(old.phone)=v_phone
       )) then
      update private.inquiry_sms_outbox o set status='suppressed',completed_at=v_now where o.inquiry_id=q.inquiry_id;
      continue;
    end if;
    update private.inquiry_sms_outbox o set status='sending',claimed_at=v_now where o.inquiry_id=q.inquiry_id;
    return query select q.inquiry_id,v_phone,coalesce(q.request_text,c.receipt_text),v_test;
    return;
  end loop;
end;
$$;

create or replace function private.inquiry_schedule_link_eligible(p_profile uuid,p_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from private.inquiry_appointment_link_config c where c.singleton and c.enabled and c.test_inquiry_id is null)
 and private.inquiry_appointment_writer_valid(p_profile) and private.inquiry_sms_sender_valid(p_profile)
 and exists(select 1 from public.website_inquiries i where i.id=p_id and i.source_channel='website'
   and i.privacy_consent and i.created_at<=now() and i.created_at>=now()-interval '30 minutes' and private.inquiry_sms_number(i.phone) is not null)
 and not exists(select 1 from private.website_inquiry_appointment_requests r where r.inquiry_id=p_id)
 and not exists(select 1 from private.website_inquiry_appointments a where a.inquiry_id=p_id)
 and not exists(select 1 from private.inquiry_appointment_link_tokens t where t.inquiry_id=p_id)
$$;

create or replace function public.claim_inquiry_sms_relay_v3(p_hash text,p_mode text,p_schedule_token_hash text)
returns table(inquiry_id uuid,phone text,receipt_text text,is_test boolean,claim_id uuid,attach_card boolean,link_issued boolean)
language plpgsql security definer set search_path='' as $$
declare j record; job record; c private.inquiry_sms_config%rowtype; lc private.inquiry_appointment_link_config%rowtype; v_now timestamptz; ticket uuid;
begin
 if p_mode is null or p_mode not in ('live','test') or p_schedule_token_hash is null or p_schedule_token_hash !~ '^[0-9a-f]{64}$' then
  raise exception 'Invalid link claim' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(hashtext('daham-website-inquiry-appointment-v1'));
 perform pg_advisory_xact_lock(hashtext('daham-inquiry-sms-claim-v1'));
 select * into c from private.inquiry_sms_config where singleton for share;
 if p_hash is null or c.relay_token_sha256 is null or p_hash<>c.relay_token_sha256 then
  raise exception 'Relay unauthorized' using errcode='42501'; end if;
 select * into lc from private.inquiry_appointment_link_config where singleton for share;
 if p_mode='test' then
  if c.enabled or c.test_inquiry_id is null or lc.enabled or lc.test_inquiry_id is distinct from c.test_inquiry_id
   or not exists(select 1 from private.inquiry_sms_outbox o where o.inquiry_id=c.test_inquiry_id and o.include_schedule_link and o.status='pending') then return;end if;
 elsif not c.enabled or c.test_inquiry_id is not null then return;end if;
 select * into j from private.claim_inquiry_sms_dispatch(true);
 if j.inquiry_id is null then return; end if;
 ticket:=gen_random_uuid();
 update private.inquiry_sms_outbox o set relay_claim_id=ticket where o.inquiry_id=j.inquiry_id;
 select o.include_schedule_link,o.requested_by,o.attach_card into job from private.inquiry_sms_outbox o
 where o.inquiry_id=j.inquiry_id and o.relay_claim_id=ticket for update;
 if j.is_test is distinct from (p_mode='test') or (j.is_test and j.inquiry_id is distinct from lc.test_inquiry_id) then
  perform private.finish_inquiry_sms(j.inquiry_id,'failed',null);return;end if;
 if not job.include_schedule_link then
  return query select j.inquiry_id,j.phone,j.receipt_text,j.is_test,ticket,job.attach_card,false;
  return;
 end if;
 perform 1 from private.website_inquiry_readers r where r.profile_id=job.requested_by for share;
 perform 1 from private.website_inquiry_sms_senders s where s.profile_id=job.requested_by for share;
 perform 1 from private.website_inquiry_appointment_writers w where w.profile_id=job.requested_by for share;
 perform 1 from private.inquiry_appointment_link_config cfg where cfg.singleton for share;
 perform 1 from public.website_inquiries i where i.id=j.inquiry_id for share;
 if (not j.is_test and not private.inquiry_schedule_link_eligible(job.requested_by,j.inquiry_id))
  or (j.is_test and not (
    not c.enabled and not lc.enabled and lc.test_inquiry_id=j.inquiry_id and c.test_inquiry_id=j.inquiry_id
    and private.inquiry_appointment_writer_valid(job.requested_by) and private.inquiry_sms_sender_valid(job.requested_by)
    and exists(select 1 from public.website_inquiries i where i.id=j.inquiry_id and i.source_channel='website' and i.privacy_consent and i.created_at<=now() and i.created_at>=now()-interval '30 minutes' and private.inquiry_sms_number(i.phone) is not null)
    and not exists(select 1 from private.website_inquiry_appointment_requests r where r.inquiry_id=j.inquiry_id)
    and not exists(select 1 from private.website_inquiry_appointments a where a.inquiry_id=j.inquiry_id)
    and not exists(select 1 from private.inquiry_appointment_link_tokens t where t.inquiry_id=j.inquiry_id)
  ))
  or octet_length(j.receipt_text)>1916
  or exists(select 1 from private.inquiry_appointment_link_tokens t where t.token_hash=p_schedule_token_hash)
 then
  perform private.finish_inquiry_sms(j.inquiry_id,'failed',null);
  return;
 end if;
 v_now:=clock_timestamp();
 insert into private.inquiry_appointment_link_tokens(token_hash,inquiry_id,issuer_id,claim_id,issued_at,expires_at,is_test)
 values(p_schedule_token_hash,j.inquiry_id,job.requested_by,ticket,v_now,v_now+interval '72 hours',j.is_test);
 return query select j.inquiry_id,j.phone,j.receipt_text,j.is_test,ticket,job.attach_card,true;
end $$;
-- Mark operator test entries clearly in staff view; they never reserve a real slot.
create function private.list_inquiry_appointment_link_holds_v2(p_limit integer)
returns table(request_id uuid,inquiry_id uuid,hold_until timestamptz,hold_released_at timestamptz,is_test boolean)
language plpgsql security definer set search_path='' as $$
begin
 if not private.is_active_staff() then raise exception 'ERP staff permission denied' using errcode='42501';end if;
 if p_limit is null or p_limit not between 1 and 100 then raise exception 'Invalid range' using errcode='22023';end if;
 return query select r.request_id,r.inquiry_id,r.hold_until,r.hold_released_at,q.link_test
 from private.list_inquiry_appointment_link_holds(p_limit) r join private.website_inquiry_appointment_requests q on q.id=r.request_id;
end $$;
revoke all on function private.list_inquiry_appointment_link_holds_v2(integer) from public,anon,authenticated,service_role;
grant execute on function private.list_inquiry_appointment_link_holds_v2(integer) to authenticated;
create function public.list_inquiry_appointment_link_holds_v2(p_limit integer default 100)
returns table(request_id uuid,inquiry_id uuid,hold_until timestamptz,hold_released_at timestamptz,is_test boolean)
language sql security invoker set search_path='' as $$ select * from private.list_inquiry_appointment_link_holds_v2(p_limit) $$;
revoke all on function public.list_inquiry_appointment_link_holds_v2(integer) from public,anon,authenticated,service_role;
grant execute on function public.list_inquiry_appointment_link_holds_v2(integer) to authenticated;
commit;
