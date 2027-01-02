-- Explicitly selected distinct owner-number tests may repeat; normal live duplicate suppression and per-ID non-retry stay unchanged.
begin;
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
    select o.inquiry_id,i.phone,i.source_channel,i.privacy_consent
      from private.inquiry_sms_outbox o join public.website_inquiries i on i.id=o.inquiry_id
      where o.status='pending' and (not v_test or o.inquiry_id=c.test_inquiry_id) order by o.received_at,o.inquiry_id limit 100
      for update of o
  loop
    v_phone:=private.inquiry_sms_number(q.phone);
    if v_phone is null or q.source_channel<>'website' or q.privacy_consent is not true
       or (not v_test and exists (
          select 1 from private.inquiry_sms_outbox p join public.website_inquiries old on old.id=p.inquiry_id
          where p.claimed_at>=v_now-interval '24 hours'
            and private.inquiry_sms_number(old.phone)=v_phone
       )) then
      update private.inquiry_sms_outbox o set status='suppressed',completed_at=v_now where o.inquiry_id=q.inquiry_id;
      continue;
    end if;
    update private.inquiry_sms_outbox o set status='sending',claimed_at=v_now where o.inquiry_id=q.inquiry_id;
    return query select q.inquiry_id,v_phone,c.receipt_text,v_test;
    return;
  end loop;
end;
$$;
commit;
