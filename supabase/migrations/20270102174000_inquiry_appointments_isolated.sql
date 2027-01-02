-- New durable appointments, independent of legacy whole-array ERP sync writes.
-- No grants, confirmations or appointments are seeded by this migration.
begin;
create table private.website_inquiry_appointment_writers(
 profile_id uuid primary key references private.website_inquiry_readers(profile_id) on delete cascade,
 enabled boolean not null default true,
 granted_at timestamptz not null default now()
);
-- Only a trusted owner/operator (or future independently authenticated inbound
-- reply adapter) can record evidence; a reader cannot insert its own evidence.
create table private.website_inquiry_appointment_confirmations(
 id uuid primary key default gen_random_uuid(),
 inquiry_id uuid not null references public.website_inquiries(id) on delete cascade,
 reader_id uuid not null references private.website_inquiry_appointment_writers(profile_id),
 reply_event_hash text not null unique check(reply_event_hash ~ '^[0-9a-f]{64}$'),
 confirmed_at timestamptz not null,
 starts_at timestamptz not null,
 method text not null check(method in ('site','office')),
 confirmed_address text check(confirmed_address is null or char_length(btrim(confirmed_address)) between 1 and 300),
 confirmed_address_detail text check(confirmed_address_detail is null or char_length(btrim(confirmed_address_detail)) between 1 and 200),
 revoked_at timestamptz,
 recorded_at timestamptz not null default now(),
 check((confirmed_address is null)=(confirmed_address_detail is null)),
 check(method='site' or confirmed_address is null),
 check(isfinite(confirmed_at) and isfinite(starts_at) and confirmed_at<starts_at),
 check((starts_at at time zone 'Asia/Seoul')::time >= time '14:00'
   and extract(second from starts_at at time zone 'Asia/Seoul')=0)
);
create table private.website_inquiry_appointments(
 id uuid primary key default gen_random_uuid(),
 inquiry_id uuid not null unique references public.website_inquiries(id) on delete cascade,
 confirmation_id uuid not null unique references private.website_inquiry_appointment_confirmations(id) on delete cascade,
 reader_id uuid not null references private.website_inquiry_appointment_writers(profile_id),
 starts_at timestamptz not null unique,
 method text not null check(method in ('site','office')),
 site_address text,
 site_address_detail text,
 registered_at timestamptz not null default clock_timestamp(),
 check((method='office' and site_address is null and site_address_detail is null)
   or (method='site' and site_address is not null and site_address_detail is not null
       and site_address ~ '[^[:space:]]' and site_address_detail ~ '[^[:space:]]')),
 check(isfinite(starts_at) and (starts_at at time zone 'Asia/Seoul')::time >= time '14:00'
   and extract(second from starts_at at time zone 'Asia/Seoul')=0)
);
alter table private.website_inquiry_appointment_writers enable row level security;
alter table private.website_inquiry_appointment_confirmations enable row level security;
alter table private.website_inquiry_appointments enable row level security;
revoke all on private.website_inquiry_appointment_writers,private.website_inquiry_appointment_confirmations,private.website_inquiry_appointments from public,anon,authenticated,service_role;

create function private.inquiry_appointment_writer_valid(p_actor uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from private.website_inquiry_appointment_writers w
 join private.website_inquiry_readers r on r.profile_id=w.profile_id and r.enabled
 join public.profiles p on p.id=w.profile_id and not p.is_active and p.role='staff'
 join auth.users u on u.id=p.id and u.email_confirmed_at is not null
 where w.profile_id=p_actor and w.enabled and not exists(
 select 1 from public.company_memberships m where m.profile_id=p.id and m.status='active'))
$$;
revoke all on function private.inquiry_appointment_writer_valid(uuid) from public,anon,authenticated,service_role;

create function private.inquiry_site_address_valid(p_address text,p_detail text,p_original boolean)
returns boolean language sql immutable set search_path='' as $$
 select coalesce(p_address ~ '[0-9]' and p_detail ~ '[^[:space:]]'
 and lower(btrim(p_detail)) not in ('미정','모름','unknown','-','없음')
 and (not p_original or lower(btrim(p_detail))<>'해당 없음'),false)
$$;
revoke all on function private.inquiry_site_address_valid(text,text,boolean) from public,anon,authenticated,service_role;

create function private.get_website_inquiry_appointment_status(p_ids uuid[])
returns table(inquiry_id uuid,confirmation_id uuid,starts_at timestamptz,method text,state text)
language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=(select auth.uid());
begin
 if not private.inquiry_appointment_writer_valid(actor) then raise exception 'Appointment permission denied' using errcode='42501'; end if;
 if p_ids is null or cardinality(p_ids)>100 then raise exception 'Invalid range' using errcode='22023'; end if;
 return query
 select i.id,case when a.id is not null then null::uuid else c.id end,
 coalesce(a.starts_at,c.starts_at),coalesce(a.method,c.method),
 case when a.id is not null then 'registered'
 when c.id is not null and c.method='site' and not
  (case when c.confirmed_address is not null then private.inquiry_site_address_valid(c.confirmed_address,c.confirmed_address_detail,false)
   else private.inquiry_site_address_valid(i.address,i.address_detail,true) end)
 then 'awaiting_address'
 when c.id is not null then 'confirmed' else 'awaiting_confirmation' end::text
 from public.website_inquiries i
 left join private.website_inquiry_appointments a on a.inquiry_id=i.id and a.reader_id=actor
 left join lateral (
 select e.id,e.starts_at,e.method,e.confirmed_address,e.confirmed_address_detail from private.website_inquiry_appointment_confirmations e
 where e.inquiry_id=i.id and e.reader_id=actor and e.revoked_at is null
 and e.confirmed_at>=i.created_at and e.confirmed_at<=now() and e.starts_at>now()
 order by e.confirmed_at desc,e.id limit 1
 ) c on true
 where i.id=any(p_ids) and i.privacy_consent and i.source_channel in ('website','naver_blog');
end $$;

create function private.register_website_inquiry_appointment(p_inquiry_id uuid,p_confirmation_id uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=(select auth.uid()); e private.website_inquiry_appointment_confirmations%rowtype;
 i record; appointment_id uuid; consult_rows jsonb; calendar_rows jsonb; consultation jsonb;
 local_day text; local_time text; site_addr text; site_detail text;
begin
 if not private.inquiry_appointment_writer_valid(actor) then raise exception 'Appointment permission denied' using errcode='42501'; end if;
 -- Serialize registration; exact slot uniqueness also protects concurrent calls.
 perform pg_advisory_xact_lock(hashtext('daham-website-inquiry-appointment-v1'));
 perform 1 from private.website_inquiry_appointment_writers w where w.profile_id=actor for share;
 perform 1 from private.website_inquiry_readers r where r.profile_id=actor for share;
 if not found or not private.inquiry_appointment_writer_valid(actor) then raise exception 'Appointment permission denied' using errcode='42501'; end if;
 select x.id,x.created_at,x.privacy_consent,x.source_channel,x.address,x.address_detail into i from public.website_inquiries x where x.id=p_inquiry_id for share;
 if i.id is null or i.privacy_consent is not true or i.source_channel not in ('website','naver_blog') then raise exception 'Appointment not eligible' using errcode='42501'; end if;
 select * into e from private.website_inquiry_appointment_confirmations c
 where c.id=p_confirmation_id and c.inquiry_id=p_inquiry_id and c.reader_id=actor for share;
 if e.id is null or e.revoked_at is not null or e.confirmed_at<i.created_at or e.confirmed_at>clock_timestamp() then raise exception 'Appointment confirmation unavailable' using errcode='42501'; end if;
 select a.id into appointment_id from private.website_inquiry_appointments a
 where a.inquiry_id=i.id and a.confirmation_id=e.id and a.reader_id=actor;
 if appointment_id is not null then return appointment_id; end if;
 if exists(select 1 from private.website_inquiry_appointment_confirmations newer
 where newer.inquiry_id=i.id and newer.reader_id=actor and newer.revoked_at is null
 and newer.confirmed_at<=clock_timestamp() and (newer.confirmed_at,newer.id)>(e.confirmed_at,e.id))
 then raise exception 'Appointment confirmation unavailable' using errcode='42501'; end if;
 if e.method='site' then
  -- Explicit independently verified customer detail takes precedence.
  -- Reuse original fields only when both are meaningful; a generic locality
  -- is not a street address. Ambiguous old input requires operator evidence.
  if e.confirmed_address is not null and e.confirmed_address_detail is not null then
   site_addr:=btrim(e.confirmed_address);site_detail:=btrim(e.confirmed_address_detail);
  elsif private.inquiry_site_address_valid(i.address,i.address_detail,true) then
   site_addr:=btrim(i.address);site_detail:=btrim(i.address_detail);
  end if;
  if not private.inquiry_site_address_valid(site_addr,site_detail,false)
   then raise exception 'Confirmed site address required' using errcode='22023'; end if;
 end if;
 if e.starts_at<=clock_timestamp() or exists(select 1 from private.website_inquiry_appointments a where a.inquiry_id=i.id or a.starts_at=e.starts_at)
 then raise exception 'Appointment unavailable' using errcode='22023'; end if;
 -- Legacy arrays are inspected only for a safe link and conflicts. Nothing is
 -- written to them; browser-local whole-array upserts cannot erase this record.
 begin
  select s.value::jsonb into consult_rows from public.sync_data s where s.key='daham_consult_v1';
  select s.value::jsonb into calendar_rows from public.sync_data s where s.key='daham_schedule_general_v1';
 exception when others then raise exception 'Appointment availability cannot be verified' using errcode='22023'; end;
 if jsonb_typeof(consult_rows) is distinct from 'array' or (calendar_rows is not null and jsonb_typeof(calendar_rows) is distinct from 'array') then
  raise exception 'Appointment availability cannot be verified' using errcode='22023';
 end if;
 if (select count(*) from jsonb_array_elements(consult_rows) r where r->>'websiteInquiryId'=i.id::text)<>1 then
  raise exception 'Appointment availability cannot be verified' using errcode='22023';
 end if;
 select r into consultation from jsonb_array_elements(consult_rows) r where r->>'websiteInquiryId'=i.id::text;
 if consultation->>'id' is distinct from 'web_'||replace(i.id::text,'-','')
  or coalesce(consultation->>'status','') not in ('inquiry','scheduled')
  or nullif(consultation->>'schedDate','') is not null
  or coalesce(consultation->'scheduleReservations','{}'::jsonb) not in ('{}'::jsonb,'[]'::jsonb)
  then raise exception 'Appointment unavailable' using errcode='22023'; end if;
 local_day:=to_char(e.starts_at at time zone 'Asia/Seoul','YYYY-MM-DD');
 local_time:=to_char(e.starts_at at time zone 'Asia/Seoul','HH24:MI');
 if exists(select 1 from jsonb_array_elements(consult_rows) r where r->>'schedDate'=local_day and r->>'schedTime'=local_time)
 or exists(select 1 from jsonb_array_elements(coalesce(calendar_rows,'[]'::jsonb)) r
 where r->>'consultationId'=consultation->>'id'
 or ((r->>'start')=local_day and r->>'startTime'=local_time))
 then raise exception 'Appointment unavailable' using errcode='22023'; end if;
 insert into private.website_inquiry_appointments(inquiry_id,confirmation_id,reader_id,starts_at,method,site_address,site_address_detail)
 values(i.id,e.id,actor,e.starts_at,e.method,site_addr,site_detail) returning id into appointment_id;
 return appointment_id;
end $$;

-- ERP staff see only the registered queue, with a link back to the original
-- consultation. This is not a broad calendar grant to the Pickle account.
create function private.list_website_inquiry_appointments(p_limit integer)
returns table(appointment_id uuid,inquiry_id uuid,consultation_id text,site_name text,starts_at timestamptz,method text,registered_at timestamptz,site_address text,site_address_detail text)
language plpgsql stable security definer set search_path='' as $$
begin
 if not private.is_active_staff() then raise exception 'ERP staff permission denied' using errcode='42501'; end if;
 if p_limit is null or p_limit not between 1 and 100 then raise exception 'Invalid range' using errcode='22023'; end if;
 return query select a.id,a.inquiry_id,'web_'||replace(a.inquiry_id::text,'-',''),i.site_name,a.starts_at,a.method,a.registered_at,a.site_address,a.site_address_detail
 from private.website_inquiry_appointments a join public.website_inquiries i on i.id=a.inquiry_id and i.privacy_consent
 order by (a.starts_at<now()),a.starts_at limit p_limit;
end $$;

revoke all on function private.get_website_inquiry_appointment_status(uuid[]),private.register_website_inquiry_appointment(uuid,uuid),private.list_website_inquiry_appointments(integer) from public,anon,authenticated,service_role;
grant execute on function private.get_website_inquiry_appointment_status(uuid[]),private.register_website_inquiry_appointment(uuid,uuid),private.list_website_inquiry_appointments(integer) to authenticated;
create function public.get_website_inquiry_appointment_status(p_ids uuid[])
returns table(inquiry_id uuid,confirmation_id uuid,starts_at timestamptz,method text,state text)
language sql stable security invoker set search_path='' as $$ select * from private.get_website_inquiry_appointment_status(p_ids) $$;
create function public.register_website_inquiry_appointment(p_inquiry_id uuid,p_confirmation_id uuid)
returns uuid language sql security invoker set search_path='' as $$ select private.register_website_inquiry_appointment(p_inquiry_id,p_confirmation_id) $$;
create function public.list_website_inquiry_appointments(p_limit integer default 100)
returns table(appointment_id uuid,inquiry_id uuid,consultation_id text,site_name text,starts_at timestamptz,method text,registered_at timestamptz,site_address text,site_address_detail text)
language sql stable security invoker set search_path='' as $$ select * from private.list_website_inquiry_appointments(p_limit) $$;
revoke all on function public.get_website_inquiry_appointment_status(uuid[]),public.register_website_inquiry_appointment(uuid,uuid),public.list_website_inquiry_appointments(integer) from public,anon,authenticated,service_role;
grant execute on function public.get_website_inquiry_appointment_status(uuid[]),public.register_website_inquiry_appointment(uuid,uuid),public.list_website_inquiry_appointments(integer) to authenticated;
commit;
