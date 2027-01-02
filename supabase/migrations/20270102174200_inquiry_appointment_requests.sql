-- Pickle can transcribe a customer's reported appointment preferences.
-- This is NOT verified customer evidence and never creates a confirmed event.
begin;
create table private.website_inquiry_appointment_requests(
 id uuid primary key default gen_random_uuid(),
 inquiry_id uuid not null unique references public.website_inquiries(id) on delete cascade,
 reader_id uuid not null references private.website_inquiry_appointment_writers(profile_id),
 requested_date date,
 requested_time time without time zone,
 method text check(method in ('site','office')),
 site_address text check(site_address is null or char_length(btrim(site_address)) between 1 and 300),
 site_address_detail text check(site_address_detail is null or char_length(btrim(site_address_detail)) between 1 and 200),
 address_source text check(address_source in ('original','reported')),
 customer_reply_attested boolean not null check(customer_reply_attested),
 submitted_at timestamptz not null default clock_timestamp(),
 check(requested_date is null or isfinite(requested_date)),
 check(requested_time is null or (requested_time>=time '14:00' and requested_time<time '24:00' and extract(second from requested_time)=0)),
 check(requested_date is not null or requested_time is not null or method is not null),
 check((site_address is null and site_address_detail is null and address_source is null)
   or (method='site' and site_address is not null and site_address_detail is not null and address_source is not null))
);
alter table private.website_inquiry_appointment_requests enable row level security;
revoke all on private.website_inquiry_appointment_requests from public,anon,authenticated,service_role;

create function private.submit_website_inquiry_appointment_request(
 p_inquiry_id uuid,p_requested_date date,p_requested_time time without time zone,p_method text,
 p_site_address text,p_site_address_detail text,p_customer_reply_attested boolean)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=(select auth.uid()); i record; prior private.website_inquiry_appointment_requests%rowtype;
 addr text:=nullif(btrim(p_site_address),''); detail text:=nullif(btrim(p_site_address_detail),'');
 source text; record_id uuid; day_now date:=(clock_timestamp() at time zone 'Asia/Seoul')::date;
begin
 if not private.inquiry_appointment_writer_valid(actor) then raise exception 'Appointment permission denied' using errcode='42501'; end if;
 if p_customer_reply_attested is distinct from true then raise exception 'Customer reply attestation required' using errcode='22023'; end if;
 if (p_method is not null and p_method not in ('site','office'))
 or (p_requested_date is null and p_requested_time is null and p_method is null)
 or (p_requested_date is not null and (not isfinite(p_requested_date) or p_requested_date<day_now))
 or (p_requested_time is not null and (p_requested_time<time '14:00' or p_requested_time>=time '24:00' or extract(second from p_requested_time)<>0))
 or (p_requested_date is not null and p_requested_time is not null and (p_requested_date+p_requested_time) at time zone 'Asia/Seoul'<=clock_timestamp())
 then raise exception 'Invalid appointment preference' using errcode='22023'; end if;
 if (addr is null)<>(detail is null) or ((addr is not null or detail is not null) and p_method is distinct from 'site')
 or (addr is not null and (char_length(addr)>300 or char_length(detail)>200 or not private.inquiry_site_address_valid(addr,detail,false)))
 then raise exception 'Invalid reported site address' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(hashtext('daham-website-inquiry-appointment-v1'));
 perform 1 from private.website_inquiry_appointment_writers w where w.profile_id=actor for share;
 perform 1 from private.website_inquiry_readers r where r.profile_id=actor for share;
 if not found or not private.inquiry_appointment_writer_valid(actor) then raise exception 'Appointment permission denied' using errcode='42501'; end if;
 select x.id,x.privacy_consent,x.source_channel,x.address,x.address_detail into i
 from public.website_inquiries x where x.id=p_inquiry_id for share;
 if i.id is null or i.privacy_consent is not true or i.source_channel not in ('website','naver_blog') then raise exception 'Appointment not eligible' using errcode='42501'; end if;
 select * into prior from private.website_inquiry_appointment_requests r where r.inquiry_id=i.id;
 if prior.id is not null then
  -- Exact replay is safe; a different reply cannot replace the immutable entry.
  if prior.reader_id=actor and prior.requested_date is not distinct from p_requested_date
   and prior.requested_time is not distinct from p_requested_time and prior.method is not distinct from p_method
   and ((addr is null and prior.address_source is distinct from 'reported')
    or (prior.address_source='reported' and prior.site_address=addr and prior.site_address_detail=detail))
  then return prior.id; end if;
  raise exception 'Appointment request already recorded' using errcode='22023';
 end if;
 if exists(select 1 from private.website_inquiry_appointments a where a.inquiry_id=i.id) then raise exception 'Appointment already confirmed' using errcode='22023'; end if;
 -- Original existing address data is never returned to reader. An incomplete
 -- site-visit request remains pending with missing-address status.
 if p_method='site' then
  if addr is not null then source:='reported';
  elsif private.inquiry_site_address_valid(i.address,i.address_detail,true) then
   addr:=btrim(i.address);detail:=btrim(i.address_detail);source:='original';
  end if;
 end if;
 insert into private.website_inquiry_appointment_requests(inquiry_id,reader_id,requested_date,requested_time,method,site_address,site_address_detail,address_source,customer_reply_attested)
 values(i.id,actor,p_requested_date,p_requested_time,p_method,addr,detail,source,true) returning id into record_id;
 return record_id;
end $$;

create function private.get_website_inquiry_appointment_requests(p_ids uuid[])
returns table(inquiry_id uuid,request_id uuid,requested_date date,requested_time time without time zone,method text,address_detail_provided boolean,state text)
language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=(select auth.uid());
begin
 if not private.inquiry_appointment_writer_valid(actor) then raise exception 'Appointment permission denied' using errcode='42501'; end if;
 if p_ids is null or cardinality(p_ids)>100 then raise exception 'Invalid range' using errcode='22023'; end if;
 return query select i.id,r.id,r.requested_date,r.requested_time,r.method,r.site_address is not null,
 case when a.id is not null then 'confirmed' when r.id is not null then 'pending' else 'not_recorded' end::text
 from public.website_inquiries i
 left join private.website_inquiry_appointment_requests r on r.inquiry_id=i.id and r.reader_id=actor
 left join private.website_inquiry_appointments a on a.inquiry_id=i.id
 where i.id=any(p_ids) and i.privacy_consent and i.source_channel in ('website','naver_blog');
end $$;

create function private.list_website_inquiry_appointment_requests(p_limit integer)
returns table(request_id uuid,inquiry_id uuid,consultation_id text,site_name text,requested_date date,requested_time time without time zone,method text,site_address text,site_address_detail text,submitted_at timestamptz)
language plpgsql stable security definer set search_path='' as $$
begin
 if not private.is_active_staff() then raise exception 'ERP staff permission denied' using errcode='42501'; end if;
 if p_limit is null or p_limit not between 1 and 100 then raise exception 'Invalid range' using errcode='22023'; end if;
 return query select r.id,r.inquiry_id,'web_'||replace(r.inquiry_id::text,'-',''),i.site_name,r.requested_date,r.requested_time,r.method,r.site_address,r.site_address_detail,r.submitted_at
 from private.website_inquiry_appointment_requests r join public.website_inquiries i on i.id=r.inquiry_id and i.privacy_consent
 where not exists(select 1 from private.website_inquiry_appointments a where a.inquiry_id=r.inquiry_id)
 order by r.submitted_at desc,r.id limit p_limit;
end $$;
revoke all on function private.submit_website_inquiry_appointment_request(uuid,date,time without time zone,text,text,text,boolean),private.get_website_inquiry_appointment_requests(uuid[]),private.list_website_inquiry_appointment_requests(integer) from public,anon,authenticated,service_role;
grant execute on function private.submit_website_inquiry_appointment_request(uuid,date,time without time zone,text,text,text,boolean),private.get_website_inquiry_appointment_requests(uuid[]),private.list_website_inquiry_appointment_requests(integer) to authenticated;
create function public.submit_website_inquiry_appointment_request(p_inquiry_id uuid,p_requested_date date,p_requested_time time without time zone,p_method text,p_site_address text,p_site_address_detail text,p_customer_reply_attested boolean)
returns uuid language sql security invoker set search_path='' as $$
 select private.submit_website_inquiry_appointment_request(p_inquiry_id,p_requested_date,p_requested_time,p_method,p_site_address,p_site_address_detail,p_customer_reply_attested)
$$;
create function public.get_website_inquiry_appointment_requests(p_ids uuid[])
returns table(inquiry_id uuid,request_id uuid,requested_date date,requested_time time without time zone,method text,address_detail_provided boolean,state text)
language sql stable security invoker set search_path='' as $$ select * from private.get_website_inquiry_appointment_requests(p_ids) $$;
create function public.list_website_inquiry_appointment_requests(p_limit integer default 100)
returns table(request_id uuid,inquiry_id uuid,consultation_id text,site_name text,requested_date date,requested_time time without time zone,method text,site_address text,site_address_detail text,submitted_at timestamptz)
language sql stable security invoker set search_path='' as $$ select * from private.list_website_inquiry_appointment_requests(p_limit) $$;
revoke all on function public.submit_website_inquiry_appointment_request(uuid,date,time without time zone,text,text,text,boolean),public.get_website_inquiry_appointment_requests(uuid[]),public.list_website_inquiry_appointment_requests(integer) from public,anon,authenticated,service_role;
grant execute on function public.submit_website_inquiry_appointment_request(uuid,date,time without time zone,text,text,text,boolean),public.get_website_inquiry_appointment_requests(uuid[]),public.list_website_inquiry_appointment_requests(integer) to authenticated;
commit;
