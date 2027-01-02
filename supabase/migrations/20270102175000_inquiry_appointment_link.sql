-- Customer link is a self-reported pending preference, never trusted evidence.
begin;
create table private.inquiry_appointment_link_config(
 singleton boolean primary key default true check(singleton),enabled boolean not null default false
);
insert into private.inquiry_appointment_link_config default values;
create table private.inquiry_appointment_link_tokens(
 token_hash text primary key check(token_hash ~ '^[0-9a-f]{64}$'),
 inquiry_id uuid not null unique references public.website_inquiries(id) on delete cascade,
 issuer_id uuid not null references private.website_inquiry_appointment_writers(profile_id),
 claim_id uuid not null unique,
 issued_at timestamptz not null,expires_at timestamptz not null,
 revoked_at timestamptz,consumed_at timestamptz,
 request_id uuid references private.website_inquiry_appointment_requests(id) on delete cascade,
 submission_hash text check(submission_hash is null or submission_hash ~ '^[0-9a-f]{64}$'),
 check(expires_at>issued_at and expires_at<=issued_at+interval '72 hours'),
 check((consumed_at is null and request_id is null and submission_hash is null) or
       (consumed_at is not null and request_id is not null and submission_hash is not null))
);
alter table private.website_inquiry_appointment_requests
 add column submission_source text not null default 'writer_transcription' check(submission_source in ('writer_transcription','customer_link')),
 add column hold_until timestamptz,
 add column hold_released_at timestamptz,
 add column hold_released_by uuid references public.profiles(id),
 add constraint inquiry_request_hold_valid check(
  (submission_source='writer_transcription' and hold_until is null and hold_released_at is null and hold_released_by is null)
  or (submission_source='customer_link' and hold_until is not null and hold_until=submitted_at+interval '24 hours'
     and requested_date is not null and requested_time is not null and method is not null
     and (hold_released_at is null)=(hold_released_by is null)));
create index inquiry_customer_link_active_holds on private.website_inquiry_appointment_requests(requested_date,requested_time,hold_until)
 where submission_source='customer_link' and hold_released_at is null;
create table private.inquiry_appointment_link_rate_buckets(
 bucket text primary key check(bucket ~ '^[0-9a-f]{64}$'),
 window_end timestamptz not null,hits integer not null check(hits>0)
);
create index inquiry_link_rate_expiry on private.inquiry_appointment_link_rate_buckets(window_end);
alter table private.inquiry_appointment_link_config enable row level security;
alter table private.inquiry_appointment_link_tokens enable row level security;
alter table private.inquiry_appointment_link_rate_buckets enable row level security;
revoke all on private.inquiry_appointment_link_config,private.inquiry_appointment_link_tokens,private.inquiry_appointment_link_rate_buckets
 from public,anon,authenticated,service_role;

create function public.rate_limit_inquiry_appointment_link(p_bucket text,p_limit integer,p_window_seconds integer)
returns boolean language plpgsql security definer set search_path='' as $$
declare n integer; t timestamptz:=clock_timestamp();
begin
 if p_bucket is null or p_bucket !~ '^[0-9a-f]{64}$' or p_limit is null or p_limit not between 1 and 500
 or p_window_seconds is null or p_window_seconds not between 1 and 3600 then return false;end if;
 insert into private.inquiry_appointment_link_rate_buckets(bucket,window_end,hits)
 values(p_bucket,t+make_interval(secs=>p_window_seconds),1)
 on conflict(bucket) do update set hits=case when private.inquiry_appointment_link_rate_buckets.window_end<=t then 1 else least(private.inquiry_appointment_link_rate_buckets.hits+1,501) end,
 window_end=case when private.inquiry_appointment_link_rate_buckets.window_end<=t then t+make_interval(secs=>p_window_seconds) else private.inquiry_appointment_link_rate_buckets.window_end end
 returning hits into n;
 -- Bound expired bucket retention without a separate live schedule.
 delete from private.inquiry_appointment_link_rate_buckets b where b.window_end<t-interval '1 hour';
 return n<=p_limit;
end $$;

-- Conservative spacing: an unknown appointment is treated like site (2h).
create function private.inquiry_link_conflicts(p_candidate timestamp,p_method text,p_existing timestamp,p_existing_method text)
returns boolean language sql immutable set search_path='' as $$
 select abs(extract(epoch from (p_candidate-p_existing))) <
  case when p_method='office' and p_existing_method='office' then 3600 else 7200 end
$$;
-- Old calendar records have date ranges and optional start time (no reliable
-- end time). Untimed/multi-day events block the entire covered day.
create function private.inquiry_link_legacy_conflicts(p_candidate timestamp,p_method text,p_start text,p_end text,p_time text,p_existing_method text)
returns boolean language plpgsql immutable set search_path='' as $$
declare d date; e date; t time;
begin
 if nullif(p_start,'') is null then
  return nullif(p_end,'') is not null or nullif(p_time,'') is not null;
 end if;
 if p_start !~ '^\d{4}-\d{2}-\d{2}$' or (nullif(p_end,'') is not null and p_end !~ '^\d{4}-\d{2}-\d{2}$') then return true;end if;
 d:=p_start::date;e:=coalesce(nullif(p_end,'')::date,d);
 if e<d then return true;end if;
 if d<>e or nullif(p_time,'') is null then return p_candidate::date between d and e;end if;
 if p_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?$' then return true;end if;
 t:=p_time::time;
 return private.inquiry_link_conflicts(p_candidate,p_method,d+t,p_existing_method);
exception when others then return true;
end $$;

create function private.inquiry_link_slot_available(p_date date,p_time time,p_method text,p_ignore_inquiry uuid default null)
returns boolean language plpgsql security definer set search_path='' as $$
declare candidate timestamp; cr jsonb; gr jsonb; r jsonb; reserved jsonb; k text; m text; consultation jsonb;
begin
 if p_date is null or p_time is null or p_method is null or p_method not in ('site','office') or not isfinite(p_date) then return false;end if;
 candidate:=p_date+p_time;
 if exists(select 1 from private.website_inquiry_appointments a
 where a.inquiry_id is distinct from p_ignore_inquiry
 and private.inquiry_link_conflicts(candidate,p_method,a.starts_at at time zone 'Asia/Seoul',a.method)) then return false;end if;
 if exists(select 1 from private.website_inquiry_appointment_requests r
 where r.submission_source='customer_link' and r.hold_until>clock_timestamp() and r.hold_released_at is null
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
revoke all on function private.inquiry_link_conflicts(timestamp,text,timestamp,text),private.inquiry_link_legacy_conflicts(timestamp,text,text,text,text,text),private.inquiry_link_slot_available(date,time,text,uuid) from public,anon,authenticated,service_role;

-- Service-role calls only. Token possession is not identity proof. No public
-- data access and no returned inquiry id or existing calendar record.
create function private.inquiry_link_valid(p_hash text,p_allow_consumed boolean default false)
returns boolean language sql security definer set search_path='' as $$
 select exists(select 1 from private.inquiry_appointment_link_tokens t
 join public.website_inquiries i on i.id=t.inquiry_id and i.privacy_consent and i.source_channel='website'
 join private.inquiry_appointment_link_config c on c.singleton and c.enabled
 where t.token_hash=p_hash and t.revoked_at is null and t.expires_at>clock_timestamp()
 and (t.consumed_at is null or p_allow_consumed)
 and (p_allow_consumed or (not exists(select 1 from private.website_inquiry_appointment_requests r where r.inquiry_id=t.inquiry_id)
 and not exists(select 1 from private.website_inquiry_appointments a where a.inquiry_id=t.inquiry_id)))
 and private.inquiry_appointment_writer_valid(t.issuer_id))
$$;
create function public.inspect_inquiry_appointment_link(p_hash text)
returns jsonb language sql security definer set search_path='' as $$
 select jsonb_build_object('usable',private.inquiry_link_valid(p_hash,false))
$$;
create function public.available_inquiry_appointment_link(p_hash text,p_date date,p_method text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare slots jsonb; original boolean; t record;
begin
 if not private.inquiry_link_valid(p_hash,false) or p_date is null or not isfinite(p_date)
 or p_date<(clock_timestamp() at time zone 'Asia/Seoul')::date
 or p_date>(clock_timestamp() at time zone 'Asia/Seoul')::date+90 or p_method is null or p_method not in ('site','office') then return '{"usable":false}'::jsonb;end if;
 select i.id,private.inquiry_site_address_valid(i.address,i.address_detail,true) as original into t
 from private.inquiry_appointment_link_tokens tok join public.website_inquiries i on i.id=tok.inquiry_id where tok.token_hash=p_hash;
 if exists(select 1 from private.website_inquiry_appointment_requests r where r.inquiry_id=t.id)
 or exists(select 1 from private.website_inquiry_appointments a where a.inquiry_id=t.id) then return '{"usable":false}'::jsonb;end if;
 select coalesce(jsonb_agg(to_char(make_time(h,0,0),'HH24:MI') order by h),'[]'::jsonb) into slots
 from generate_series(14,19) h where ((p_date+make_time(h,0,0)) at time zone 'Asia/Seoul')>clock_timestamp()
 and private.inquiry_link_slot_available(p_date,make_time(h,0,0),p_method,null);
 return jsonb_build_object('usable',true,'slots',slots,'onsite_address_needed',p_method='site' and not t.original);
end $$;

create function public.submit_inquiry_appointment_link(p_hash text,p_date date,p_time time,p_method text,p_address text,p_detail text,p_attested boolean)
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
 insert into private.website_inquiry_appointment_requests(inquiry_id,reader_id,requested_date,requested_time,method,site_address,site_address_detail,address_source,customer_reply_attested,submission_source,submitted_at,hold_until)
 values(i.id,tok.issuer_id,p_date,p_time,p_method,addr,detail,source,true,'customer_link',t,t+interval '24 hours') returning id into rid;
 update private.inquiry_appointment_link_tokens set consumed_at=t,request_id=rid,submission_hash=digest where token_hash=p_hash;
 return '{"accepted":true}'::jsonb;
exception when unique_violation then return '{"accepted":false}'::jsonb;
end $$;
-- Recheck all new confirmed appointment inserts, including existing trusted
-- evidence RPC. This guard excludes its own inquiry's soft hold, not others.
create function private.guard_inquiry_appointment_link_conflict()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 perform pg_advisory_xact_lock(hashtext('daham-website-inquiry-appointment-v1'));
 if not private.inquiry_link_slot_available((new.starts_at at time zone 'Asia/Seoul')::date,(new.starts_at at time zone 'Asia/Seoul')::time,new.method,new.inquiry_id)
 then raise exception 'Appointment unavailable' using errcode='22023';end if;
 return new;
end $$;
create trigger inquiry_appointment_link_conflict_guard before insert on private.website_inquiry_appointments for each row execute function private.guard_inquiry_appointment_link_conflict();

-- Staff list only hold metadata for existing staff panel; never deletes request.
create function private.list_inquiry_appointment_link_holds(p_limit integer)
returns table(request_id uuid,inquiry_id uuid,hold_until timestamptz,hold_released_at timestamptz)
language plpgsql security definer set search_path='' as $$
begin
 if not private.is_active_staff() then raise exception 'ERP staff permission denied' using errcode='42501';end if;
 if p_limit is null or p_limit not between 1 and 100 then raise exception 'Invalid range' using errcode='22023';end if;
 return query select r.id,r.inquiry_id,r.hold_until,r.hold_released_at
 from private.website_inquiry_appointment_requests r join public.website_inquiries i on i.id=r.inquiry_id and i.privacy_consent
 where r.submission_source='customer_link' and not exists(select 1 from private.website_inquiry_appointments a where a.inquiry_id=r.inquiry_id)
 order by r.submitted_at desc,r.id limit p_limit;
end $$;
create function private.release_inquiry_appointment_link_hold(p_request_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if not private.is_active_staff() then raise exception 'ERP staff permission denied' using errcode='42501';end if;
 perform pg_advisory_xact_lock(hashtext('daham-website-inquiry-appointment-v1'));
 update private.website_inquiry_appointment_requests set hold_released_at=clock_timestamp(),hold_released_by=(select auth.uid())
 where id=p_request_id and submission_source='customer_link' and hold_released_at is null and hold_until>clock_timestamp()
 and not exists(select 1 from private.website_inquiry_appointments a where a.inquiry_id=website_inquiry_appointment_requests.inquiry_id);
 return found;
end $$;
revoke all on function private.inquiry_link_valid(text,boolean),private.guard_inquiry_appointment_link_conflict(),private.list_inquiry_appointment_link_holds(integer),private.release_inquiry_appointment_link_hold(uuid) from public,anon,authenticated,service_role;
grant execute on function private.list_inquiry_appointment_link_holds(integer),private.release_inquiry_appointment_link_hold(uuid) to authenticated;
create function public.list_inquiry_appointment_link_holds(p_limit integer default 100)
returns table(request_id uuid,inquiry_id uuid,hold_until timestamptz,hold_released_at timestamptz)
language sql security invoker set search_path='' as $$ select * from private.list_inquiry_appointment_link_holds(p_limit) $$;
create function public.release_inquiry_appointment_link_hold(p_request_id uuid)
returns boolean language sql security invoker set search_path='' as $$ select private.release_inquiry_appointment_link_hold(p_request_id) $$;
revoke all on function public.list_inquiry_appointment_link_holds(integer),public.release_inquiry_appointment_link_hold(uuid) from public,anon,authenticated,service_role;
grant execute on function public.list_inquiry_appointment_link_holds(integer),public.release_inquiry_appointment_link_hold(uuid) to authenticated;
revoke all on function public.rate_limit_inquiry_appointment_link(text,integer,integer),public.inspect_inquiry_appointment_link(text),public.available_inquiry_appointment_link(text,date,text),public.submit_inquiry_appointment_link(text,date,time,text,text,text,boolean) from public,anon,authenticated,service_role;
grant execute on function public.rate_limit_inquiry_appointment_link(text,integer,integer),public.inspect_inquiry_appointment_link(text),public.available_inquiry_appointment_link(text,date,text),public.submit_inquiry_appointment_link(text,date,time,text,text,text,boolean) to service_role;
commit;
