-- Only a boolean identifying whether a meaningful original detailed address
-- exists; no actual address, phone, or other contact fields leave the database.
begin;
create function private.get_website_inquiry_address_presence(p_ids uuid[])
returns table(inquiry_id uuid,address_detail_provided boolean)
language plpgsql stable security definer set search_path='' as $$
begin
 if not exists(
   select 1 from private.website_inquiry_readers r
   join public.profiles p on p.id=r.profile_id and p.role='staff' and not p.is_active
   join auth.users u on u.id=p.id and u.email_confirmed_at is not null
   where r.profile_id=(select auth.uid()) and r.enabled
   and not exists(select 1 from public.company_memberships m where m.profile_id=p.id and m.status='active')
 ) then raise exception 'Inquiry reader permission denied' using errcode='42501'; end if;
 if p_ids is null or cardinality(p_ids)>100 then raise exception 'Invalid range' using errcode='22023'; end if;
 return query select i.id,coalesce(i.address ~ '[0-9]' and i.address_detail ~ '[^[:space:]]'
   and lower(btrim(i.address_detail)) not in ('미정','모름','unknown','-','없음','해당 없음'),false)
 from public.website_inquiries i where i.id=any(p_ids) and i.privacy_consent;
end $$;
revoke all on function private.get_website_inquiry_address_presence(uuid[]) from public,anon,authenticated,service_role;
grant execute on function private.get_website_inquiry_address_presence(uuid[]) to authenticated;
create function public.get_website_inquiry_address_presence(p_ids uuid[])
returns table(inquiry_id uuid,address_detail_provided boolean)
language sql stable security invoker set search_path='' as $$
 select * from private.get_website_inquiry_address_presence(p_ids)
$$;
revoke all on function public.get_website_inquiry_address_presence(uuid[]) from public,anon,authenticated,service_role;
grant execute on function public.get_website_inquiry_address_presence(uuid[]) to authenticated;
commit;
