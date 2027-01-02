-- Only a boolean attachment selector; approved business card ID resides solely on VPS.
begin;
alter table private.inquiry_sms_config add column mms_enabled boolean not null default false;
update private.inquiry_sms_config set enabled=false,test_inquiry_id=null where singleton;
alter table private.inquiry_sms_outbox add column attach_card boolean not null default false;
create or replace function private.claim_inquiry_sms()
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
      where o.status='pending' and (not v_test or o.inquiry_id=c.test_inquiry_id) order by o.received_at,o.inquiry_id limit 100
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

create function private.request_website_inquiry_sms(p_id uuid,p_text text,p_attach_card boolean)
returns text language plpgsql security definer set search_path='' as $$
declare c private.inquiry_sms_config%rowtype; i record; result text; v_actor uuid; v_now timestamptz; v_text text;
begin
 v_actor:=(select auth.uid()); v_now:=clock_timestamp(); v_text:=btrim(p_text);
 if not private.inquiry_sms_sender_valid(v_actor) then raise exception 'SMS permission denied' using errcode='42501'; end if;
 if v_text is null or octet_length(v_text) not between 1 and 2000 or v_text !~ '다함[ ]?인테리어' or v_text !~ '문의'
    or v_text ~* '(https?://|www\.|\(광고\))' then raise exception 'Only inquiry acknowledgement text is permitted' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(hashtext('daham-inquiry-sms-claim-v1'));
 select * into c from private.inquiry_sms_config where singleton for share;
 if p_attach_card is null or (p_attach_card and not c.mms_enabled) then raise exception 'Business card attachment unavailable' using errcode='42501'; end if;
 select w.id,w.created_at,w.source_channel,w.privacy_consent,w.phone into i from public.website_inquiries w where w.id=p_id;
 if i.id is null or i.source_channel<>'website' or i.privacy_consent is not true or private.inquiry_sms_number(i.phone) is null then raise exception 'Inquiry not eligible' using errcode='42501'; end if;
 select o.status into result from private.inquiry_sms_outbox o where o.inquiry_id=p_id;
 if result is not null then return result; end if;
 if not c.enabled or c.dispatch_mode<>'reader' or c.test_inquiry_id is not null or v_now<c.starts_at
    or i.created_at<c.starts_at or i.created_at<v_now-interval '30 minutes' or i.created_at>v_now then
   raise exception 'Inquiry outside approved dispatch window' using errcode='42501';
 end if;
 if (select count(*) from private.inquiry_sms_outbox o where o.requested_at>=date_trunc('day',v_now at time zone 'Asia/Seoul') at time zone 'Asia/Seoul')>=20 then
   raise exception 'Daily limit reached' using errcode='42501';
 end if;
 insert into private.inquiry_sms_outbox(inquiry_id,received_at,request_text,requested_by,requested_at,attach_card)
 values(i.id,i.created_at,v_text,v_actor,v_now,p_attach_card) on conflict do nothing;
 select o.status into result from private.inquiry_sms_outbox o where o.inquiry_id=p_id;
 return result;
end $$;

create function private.get_website_inquiry_sms_status_v2(p_ids uuid[])
returns table(inquiry_id uuid,state text,card_available boolean)
language sql stable security definer set search_path='' as $$
 select s.inquiry_id,s.state,c.mms_enabled from private.get_website_inquiry_sms_status(p_ids) s cross join private.inquiry_sms_config c where c.singleton
$$;
revoke all on function private.request_website_inquiry_sms(uuid,text,boolean),private.get_website_inquiry_sms_status_v2(uuid[]) from public,anon,authenticated,service_role;
grant execute on function private.request_website_inquiry_sms(uuid,text,boolean),private.get_website_inquiry_sms_status_v2(uuid[]) to authenticated;
create function public.request_website_inquiry_sms(p_id uuid,p_text text,p_attach_card boolean)
returns text language sql security invoker set search_path='' as $$
 select private.request_website_inquiry_sms(p_id,p_text,p_attach_card)
$$;
create function public.get_website_inquiry_sms_status_v2(p_ids uuid[])
returns table(inquiry_id uuid,state text,card_available boolean)
language sql stable security invoker set search_path='' as $$
 select * from private.get_website_inquiry_sms_status_v2(p_ids)
$$;
revoke all on function public.request_website_inquiry_sms(uuid,text,boolean),public.get_website_inquiry_sms_status_v2(uuid[]) from public,anon,authenticated,service_role;
grant execute on function public.request_website_inquiry_sms(uuid,text,boolean),public.get_website_inquiry_sms_status_v2(uuid[]) to authenticated;
create function public.claim_inquiry_sms_relay_v2(p_hash text,p_mode text)
returns table(inquiry_id uuid,phone text,receipt_text text,is_test boolean,claim_id uuid,attach_card boolean)
language plpgsql security definer set search_path='' as $$
declare j record; flag boolean;
begin
 select * into j from public.claim_inquiry_sms_relay(p_hash,p_mode);
 if j.inquiry_id is null then return; end if;
 select o.attach_card into flag from private.inquiry_sms_outbox o where o.inquiry_id=j.inquiry_id and o.relay_claim_id=j.claim_id;
 return query select j.inquiry_id,j.phone,j.receipt_text,j.is_test,j.claim_id,coalesce(flag,false);
end $$;
revoke all on function public.claim_inquiry_sms_relay_v2(text,text) from public,anon,authenticated,service_role;
grant execute on function public.claim_inquiry_sms_relay_v2(text,text) to service_role;
commit;
