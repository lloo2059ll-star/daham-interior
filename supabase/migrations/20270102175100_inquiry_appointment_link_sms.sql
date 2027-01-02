-- Link opt-in is separate from ordinary SMS. Old brokers skip link jobs rather
-- than sending without the approved capability. No production flags enabled.
begin;
alter table private.inquiry_sms_outbox add column include_schedule_link boolean not null default false;

create function private.claim_inquiry_sms_dispatch(p_link_allowed boolean)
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
        and (not o.include_schedule_link or (not v_test and p_link_allowed is true)) order by o.received_at,o.inquiry_id limit 100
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


revoke all on function private.claim_inquiry_sms_dispatch(boolean) from public,anon,authenticated,service_role;
-- Preserve the exact old signature/ACL; even trusted old relays cannot claim
-- link jobs without the v3 hash issuance in the same transaction.
create or replace function private.claim_inquiry_sms()
returns table(inquiry_id uuid,phone text,receipt_text text,is_test boolean)
language sql security definer set search_path='' as $$
 select * from private.claim_inquiry_sms_dispatch(false)
$$;

create function private.inquiry_schedule_link_eligible(p_profile uuid,p_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from private.inquiry_appointment_link_config c where c.singleton and c.enabled)
 and private.inquiry_appointment_writer_valid(p_profile) and private.inquiry_sms_sender_valid(p_profile)
 and exists(select 1 from public.website_inquiries i where i.id=p_id and i.source_channel='website'
   and i.privacy_consent and i.created_at<=now() and i.created_at>=now()-interval '30 minutes' and private.inquiry_sms_number(i.phone) is not null)
 and not exists(select 1 from private.website_inquiry_appointment_requests r where r.inquiry_id=p_id)
 and not exists(select 1 from private.website_inquiry_appointments a where a.inquiry_id=p_id)
 and not exists(select 1 from private.inquiry_appointment_link_tokens t where t.inquiry_id=p_id)
$$;
revoke all on function private.inquiry_schedule_link_eligible(uuid,uuid) from public,anon,authenticated,service_role;

create function private.request_website_inquiry_sms_v3(p_id uuid,p_text text,p_attach_card boolean,p_include_schedule_link boolean)
returns text language plpgsql security definer set search_path='' as $$
declare actor uuid:=(select auth.uid()); existing record; result text;
begin
 if p_include_schedule_link is null then raise exception 'Link option required' using errcode='22023'; end if;
 -- Unchanged normal send path.
 if not p_include_schedule_link then return private.request_website_inquiry_sms(p_id,p_text,p_attach_card); end if;
 if p_text is null or octet_length(btrim(p_text)) not between 1 and 1916 then
  raise exception 'Appointment link reserves 84 UTF-8 bytes' using errcode='22023';
 end if;
 perform pg_advisory_xact_lock(hashtext('daham-website-inquiry-appointment-v1'));
 perform pg_advisory_xact_lock(hashtext('daham-inquiry-sms-claim-v1'));
 perform 1 from private.website_inquiry_readers r where r.profile_id=actor for share;
 perform 1 from private.website_inquiry_sms_senders s where s.profile_id=actor for share;
 perform 1 from private.website_inquiry_appointment_writers w where w.profile_id=actor for share;
 perform 1 from private.inquiry_appointment_link_config lc where lc.singleton for share;
 perform 1 from public.website_inquiries i where i.id=p_id for share;
 if not private.inquiry_appointment_writer_valid(actor) or not private.inquiry_sms_sender_valid(actor) then
  raise exception 'Appointment link permission denied' using errcode='42501'; end if;
 select o.status,o.include_schedule_link,o.requested_by into existing from private.inquiry_sms_outbox o where o.inquiry_id=p_id;
 if existing.status is not null then
  if existing.include_schedule_link and existing.requested_by=actor then return existing.status; end if;
  raise exception 'Inquiry message already queued without requested link' using errcode='22023';
 end if;
 if not private.inquiry_schedule_link_eligible(actor,p_id) then
  raise exception 'Appointment link unavailable' using errcode='42501'; end if;
 -- Existing validation, URL ban, dispatch window and daily cap all apply.
 result:=private.request_website_inquiry_sms(p_id,p_text,p_attach_card);
 update private.inquiry_sms_outbox o set include_schedule_link=true
 where o.inquiry_id=p_id and o.status='pending' and o.requested_by=actor;
 if not found then raise exception 'Appointment link not queued' using errcode='42501'; end if;
 return result;
end $$;

create function private.get_website_inquiry_sms_status_v3(p_ids uuid[])
returns table(inquiry_id uuid,state text,card_available boolean,link_available boolean)
language sql stable security definer set search_path='' as $$
 select s.inquiry_id,s.state,s.card_available,
  s.state='ready' and private.inquiry_schedule_link_eligible((select auth.uid()),s.inquiry_id)
 from private.get_website_inquiry_sms_status_v2(p_ids) s
$$;
revoke all on function private.request_website_inquiry_sms_v3(uuid,text,boolean,boolean),private.get_website_inquiry_sms_status_v3(uuid[]) from public,anon,authenticated,service_role;
grant execute on function private.request_website_inquiry_sms_v3(uuid,text,boolean,boolean),private.get_website_inquiry_sms_status_v3(uuid[]) to authenticated;
create function public.request_website_inquiry_sms_v3(p_id uuid,p_text text,p_attach_card boolean,p_include_schedule_link boolean)
returns text language sql security invoker set search_path='' as $$
 select private.request_website_inquiry_sms_v3(p_id,p_text,p_attach_card,p_include_schedule_link)
$$;
create function public.get_website_inquiry_sms_status_v3(p_ids uuid[])
returns table(inquiry_id uuid,state text,card_available boolean,link_available boolean)
language sql stable security invoker set search_path='' as $$
 select * from private.get_website_inquiry_sms_status_v3(p_ids)
$$;
revoke all on function public.request_website_inquiry_sms_v3(uuid,text,boolean,boolean),public.get_website_inquiry_sms_status_v3(uuid[]) from public,anon,authenticated,service_role;
grant execute on function public.request_website_inquiry_sms_v3(uuid,text,boolean,boolean),public.get_website_inquiry_sms_status_v3(uuid[]) to authenticated;

-- Only the authorized live relay claim can issue a capability, and only with
-- a digest generated in trusted Edge memory. The raw token and URL never enter SQL.
create function public.claim_inquiry_sms_relay_v3(p_hash text,p_mode text,p_schedule_token_hash text)
returns table(inquiry_id uuid,phone text,receipt_text text,is_test boolean,claim_id uuid,attach_card boolean,link_issued boolean)
language plpgsql security definer set search_path='' as $$
declare j record; job record; c private.inquiry_sms_config%rowtype; v_now timestamptz; ticket uuid;
begin
 if p_mode is distinct from 'live' or p_schedule_token_hash is null or p_schedule_token_hash !~ '^[0-9a-f]{64}$' then
  raise exception 'Invalid link claim' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(hashtext('daham-website-inquiry-appointment-v1'));
 perform pg_advisory_xact_lock(hashtext('daham-inquiry-sms-claim-v1'));
 select * into c from private.inquiry_sms_config where singleton for share;
 if p_hash is null or c.relay_token_sha256 is null or p_hash<>c.relay_token_sha256 then
  raise exception 'Relay unauthorized' using errcode='42501'; end if;
 if not c.enabled or c.test_inquiry_id is not null then return; end if;
 select * into j from private.claim_inquiry_sms_dispatch(true);
 if j.inquiry_id is null then return; end if;
 ticket:=gen_random_uuid();
 update private.inquiry_sms_outbox o set relay_claim_id=ticket where o.inquiry_id=j.inquiry_id;
 select o.include_schedule_link,o.requested_by,o.attach_card into job from private.inquiry_sms_outbox o
 where o.inquiry_id=j.inquiry_id and o.relay_claim_id=ticket for update;
 if not job.include_schedule_link then
  return query select j.inquiry_id,j.phone,j.receipt_text,j.is_test,ticket,job.attach_card,false;
  return;
 end if;
 perform 1 from private.website_inquiry_readers r where r.profile_id=job.requested_by for share;
 perform 1 from private.website_inquiry_sms_senders s where s.profile_id=job.requested_by for share;
 perform 1 from private.website_inquiry_appointment_writers w where w.profile_id=job.requested_by for share;
 perform 1 from private.inquiry_appointment_link_config lc where lc.singleton for share;
 perform 1 from public.website_inquiries i where i.id=j.inquiry_id for share;
 if j.is_test or not private.inquiry_schedule_link_eligible(job.requested_by,j.inquiry_id)
  or octet_length(j.receipt_text)>1916
  or exists(select 1 from private.inquiry_appointment_link_tokens t where t.token_hash=p_schedule_token_hash)
 then
  perform private.finish_inquiry_sms(j.inquiry_id,'failed',null);
  return;
 end if;
 v_now:=clock_timestamp();
 insert into private.inquiry_appointment_link_tokens(token_hash,inquiry_id,issuer_id,claim_id,issued_at,expires_at)
 values(p_schedule_token_hash,j.inquiry_id,job.requested_by,ticket,v_now,v_now+interval '72 hours');
 return query select j.inquiry_id,j.phone,j.receipt_text,j.is_test,ticket,job.attach_card,true;
end $$;
revoke all on function public.claim_inquiry_sms_relay_v3(text,text,text) from public,anon,authenticated,service_role;
grant execute on function public.claim_inquiry_sms_relay_v3(text,text,text) to service_role;

-- Definitive failure revokes the issued token even if the feature switch is
-- disabled between claim and completion. Uncertain results may have delivered.
create or replace function public.finish_inquiry_sms_relay(p_hash text,p_claim_id uuid,p_id uuid,p_status text,p_message_id text)
returns boolean language plpgsql security definer set search_path='' as $$
declare c private.inquiry_sms_config%rowtype; finished boolean;
begin
 perform pg_advisory_xact_lock(hashtext('daham-website-inquiry-appointment-v1'));
 perform pg_advisory_xact_lock(hashtext('daham-inquiry-sms-claim-v1'));
 select * into c from private.inquiry_sms_config where singleton for share;
 if p_hash is null or c.relay_token_sha256 is null or p_hash<>c.relay_token_sha256 then
  raise exception 'Relay unauthorized' using errcode='42501'; end if;
 if p_claim_id is null or not exists(select 1 from private.inquiry_sms_outbox o where o.inquiry_id=p_id
   and o.relay_claim_id=p_claim_id and o.status='sending') then return false; end if;
 finished:=private.finish_inquiry_sms(p_id,p_status,p_message_id);
 if finished and p_status='failed' then
  update private.inquiry_appointment_link_tokens t set revoked_at=clock_timestamp()
  where t.inquiry_id=p_id and t.claim_id=p_claim_id and t.revoked_at is null;
 end if;
 return finished;
end $$;
create function public.finish_inquiry_sms_relay_v3(p_hash text,p_claim_id uuid,p_id uuid,p_status text,p_message_id text)
returns boolean language sql security invoker set search_path='' as $$
 select public.finish_inquiry_sms_relay(p_hash,p_claim_id,p_id,p_status,p_message_id)
$$;
revoke all on function public.finish_inquiry_sms_relay_v3(text,uuid,uuid,text,text) from public,anon,authenticated,service_role;
grant execute on function public.finish_inquiry_sms_relay_v3(text,uuid,uuid,text,text) to service_role;
commit;
