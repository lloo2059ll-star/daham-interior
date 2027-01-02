-- Server-only confirmation receipts, disabled until an owner configures and approves
-- a registered sender and receipt. No changes to existing reader/RLS/alerts.
begin;
create table private.inquiry_sms_config (
  singleton boolean primary key default true check(singleton),
  enabled boolean not null default false,
  starts_at timestamptz not null default '2027-01-04T00:00:00+09:00',
  receipt_text text check (receipt_text is null or octet_length(receipt_text) between 1 and 90),
  check (not enabled or receipt_text is not null)
);
insert into private.inquiry_sms_config default values;

create table private.inquiry_sms_outbox (
  inquiry_id uuid primary key references public.website_inquiries(id) on delete cascade,
  received_at timestamptz not null default clock_timestamp(),
  status text not null default 'pending' check(status in ('pending','sending','accepted','failed','uncertain','suppressed','expired')),
  claimed_at timestamptz,
  completed_at timestamptz,
  provider_message_id text check(provider_message_id is null or provider_message_id ~ '^[A-Za-z0-9_-]{1,100}$')
);
create index inquiry_sms_pending on private.inquiry_sms_outbox(status,received_at);
create index inquiry_sms_claimed on private.inquiry_sms_outbox(claimed_at) where claimed_at is not null;
alter table private.inquiry_sms_config enable row level security;
alter table private.inquiry_sms_outbox enable row level security;
revoke all on table private.inquiry_sms_config, private.inquiry_sms_outbox from public, anon, authenticated, service_role;
grant usage on schema private to service_role;

create function private.inquiry_sms_number(p_phone text)
returns text language sql immutable set search_path='' as $$
  select case when trim(p_phone) ~ '^010[ -]?[0-9]{4}[ -]?[0-9]{4}$'
    then regexp_replace(trim(p_phone),'[ -]','','g') else null end;
$$;
revoke all on function private.inquiry_sms_number(text) from public, anon, authenticated, service_role;

create function private.queue_inquiry_sms() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.source_channel='website' and new.privacy_consent=true and exists (
    select 1 from private.inquiry_sms_config c where c.enabled
      and clock_timestamp()>=c.starts_at
  ) then
    insert into private.inquiry_sms_outbox(inquiry_id) values(new.id) on conflict do nothing;
  end if;
  return new;
exception when others then
  -- SMS failures must never prevent the existing public inquiry and ERP notification.
  raise warning 'Website inquiry SMS enqueue failed (SQLSTATE %)', SQLSTATE;
  return new;
end;
$$;
revoke all on function private.queue_inquiry_sms() from public, anon, authenticated, service_role;
create trigger website_inquiry_sms_queue after insert on public.website_inquiries
for each row execute function private.queue_inquiry_sms();

create function private.claim_inquiry_sms()
returns table(inquiry_id uuid, phone text, receipt_text text)
language plpgsql security definer set search_path='' as $$
declare
  c private.inquiry_sms_config%rowtype;
  q record;
  v_now timestamptz;
  v_phone text;
begin
  -- Serialize claim decisions across concurrent workers, not network requests.
  perform pg_advisory_xact_lock(hashtext('daham-inquiry-sms-claim-v1'));
  v_now := clock_timestamp();
  select * into c from private.inquiry_sms_config where singleton;
  if not c.enabled or v_now<c.starts_at or c.receipt_text is null then return; end if;
  update private.inquiry_sms_outbox o set status='expired',completed_at=v_now
    where o.status='pending' and (o.received_at<v_now-interval '30 minutes' or o.received_at<c.starts_at);
  -- A worker that disappeared after claim may have sent: never reclaim.
  update private.inquiry_sms_outbox o set status='uncertain',completed_at=v_now
    where o.status='sending' and o.claimed_at<v_now-interval '5 minutes';
  if (select count(*) from private.inquiry_sms_outbox o
      where o.claimed_at>=date_trunc('day',v_now at time zone 'Asia/Seoul') at time zone 'Asia/Seoul')>=20 then return; end if;
  for q in
    select o.inquiry_id,i.phone,i.source_channel,i.privacy_consent
      from private.inquiry_sms_outbox o join public.website_inquiries i on i.id=o.inquiry_id
      where o.status='pending' order by o.received_at,o.inquiry_id limit 100
      for update of o
  loop
    v_phone:=private.inquiry_sms_number(q.phone);
    if v_phone is null or q.source_channel<>'website' or q.privacy_consent is not true
       or exists (
          select 1 from private.inquiry_sms_outbox p join public.website_inquiries old on old.id=p.inquiry_id
          where p.claimed_at>=v_now-interval '24 hours'
            and private.inquiry_sms_number(old.phone)=v_phone
       ) then
      update private.inquiry_sms_outbox o set status='suppressed',completed_at=v_now where o.inquiry_id=q.inquiry_id;
      continue;
    end if;
    update private.inquiry_sms_outbox o set status='sending',claimed_at=v_now where o.inquiry_id=q.inquiry_id;
    return query select q.inquiry_id,v_phone,c.receipt_text;
    return;
  end loop;
end;
$$;
revoke all on function private.claim_inquiry_sms() from public, anon, authenticated, service_role;
grant execute on function private.claim_inquiry_sms() to service_role;

create function private.finish_inquiry_sms(p_id uuid,p_status text,p_message_id text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  if p_status not in ('accepted','failed','uncertain') or p_status is null
    or (p_status='accepted' and (p_message_id is null or p_message_id !~ '^[A-Za-z0-9_-]{1,100}$'))
    or (p_status<>'accepted' and p_message_id is not null) then
    raise exception 'Invalid SMS result' using errcode='22023';
  end if;
  update private.inquiry_sms_outbox set status=p_status,completed_at=clock_timestamp(),provider_message_id=p_message_id
    where inquiry_id=p_id and status='sending';
  return found;
end;
$$;
revoke all on function private.finish_inquiry_sms(uuid,text,text) from public, anon, authenticated, service_role;
grant execute on function private.finish_inquiry_sms(uuid,text,text) to service_role;

create function public.claim_inquiry_sms()
returns table(inquiry_id uuid, phone text, receipt_text text)
language sql security invoker set search_path='' as $$ select * from private.claim_inquiry_sms() $$;
create function public.finish_inquiry_sms(p_id uuid,p_status text,p_message_id text)
returns boolean language sql security invoker set search_path='' as $$ select private.finish_inquiry_sms(p_id,p_status,p_message_id) $$;
revoke all on function public.claim_inquiry_sms(),public.finish_inquiry_sms(uuid,text,text) from public, anon, authenticated;
grant execute on function public.claim_inquiry_sms(),public.finish_inquiry_sms(uuid,text,text) to service_role;
commit;
