-- Dedicated inquiry readers are NOT active ERP staff. Existing staff/RLS policies
-- remain unchanged. Only an owner-controlled database administrator may assign
-- this separate permission to a verified, inactive staff-profile Auth account.
begin;

create table private.website_inquiry_readers (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  enabled boolean not null default true,
  granted_at timestamptz not null default now()
);
alter table private.website_inquiry_readers enable row level security;
revoke all on table private.website_inquiry_readers from public, anon, authenticated;

-- Serialize isolated grants with staff activation and membership changes on profile row.
create function private.guard_website_inquiry_reader_grant()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  valid_profile boolean;
begin
  select p.is_active = false and p.role = 'staff'
    into valid_profile
    from public.profiles p where p.id = new.profile_id for update;
  if valid_profile is distinct from true or not exists (
    select 1 from auth.users u where u.id=new.profile_id and u.email_confirmed_at is not null
  ) or exists (
    select 1 from public.company_memberships m
    where m.profile_id=new.profile_id and m.status='active'
  ) then
    raise exception '문의 조회 전용 계정은 이메일 인증된 미승인 직원이며 회사 활성 멤버십이 없어야 합니다.' using errcode='42501';
  end if;
  return new;
end;
$$;

create function private.guard_website_inquiry_reader_profile()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (new.is_active or new.role <> 'staff') and exists (
    select 1 from private.website_inquiry_readers r where r.profile_id=new.id
  ) then
    raise exception '문의 조회 전용 계정은 ERP 직원으로 활성화할 수 없습니다.' using errcode='42501';
  end if;
  return new;
end;
$$;

create function private.guard_website_inquiry_reader_membership()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status='active' then
    perform 1 from public.profiles p where p.id=new.profile_id for update;
    if exists (
      select 1 from private.website_inquiry_readers r where r.profile_id=new.profile_id
    ) then
      raise exception '문의 조회 전용 계정은 회사 활성 멤버가 될 수 없습니다.' using errcode='42501';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function private.guard_website_inquiry_reader_grant() from public, anon, authenticated;
revoke all on function private.guard_website_inquiry_reader_profile() from public, anon, authenticated;
revoke all on function private.guard_website_inquiry_reader_membership() from public, anon, authenticated;

create trigger website_inquiry_reader_grant_guard
before insert or update on private.website_inquiry_readers
for each row execute function private.guard_website_inquiry_reader_grant();
create trigger website_inquiry_reader_profile_guard
before update of is_active, role on public.profiles
for each row execute function private.guard_website_inquiry_reader_profile();
create trigger website_inquiry_reader_membership_guard
before insert or update of status, profile_id on public.company_memberships
for each row execute function private.guard_website_inquiry_reader_membership();

-- The private helper needs definer rights to return a column-limited projection
-- from a source table whose normal RLS excludes inactive staff. It validates
-- the Auth user, checks the allowlist, and never mutates data. No new SELECT
-- policy or grant is introduced on website_inquiries itself.
create function private.read_website_inquiries(p_limit integer, p_offset integer)
returns table (
  id uuid, created_at timestamptz, source_channel text, site_name text,
  area text, budget text, move_date date, message text
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (
    select 1
      from private.website_inquiry_readers r
      join public.profiles p on p.id=r.profile_id
      join auth.users u on u.id=p.id and u.email_confirmed_at is not null
     where r.profile_id=(select auth.uid()) and r.enabled
       and p.is_active=false and p.role='staff'
       and not exists (
         select 1 from public.company_memberships m
         where m.profile_id=p.id and m.status='active'
       )
  ) then
    raise exception '견적문의 조회 권한이 없습니다.' using errcode='42501';
  end if;
  if p_limit is null or p_offset is null or p_limit not between 1 and 100 or p_offset not between 0 and 10000 then
    raise exception '잘못된 조회 범위입니다.' using errcode='22023';
  end if;
  return query
    select i.id,i.created_at,i.source_channel,i.site_name,i.area,i.budget,i.move_date,i.message
    from public.website_inquiries i
    where i.privacy_consent=true
    order by i.created_at desc,i.id desc
    limit p_limit offset p_offset;
end;
$$;

revoke all on function private.read_website_inquiries(integer,integer) from public, anon, authenticated;
grant execute on function private.read_website_inquiries(integer,integer) to authenticated;

-- Public RPC is invoker-only; all authorization and data projection occurs
-- in the private helper. Explicit execute ACL prevents anonymous access.
create function public.read_website_inquiries(p_limit integer default 100, p_offset integer default 0)
returns table (
  id uuid, created_at timestamptz, source_channel text, site_name text,
  area text, budget text, move_date date, message text
)
language sql stable security invoker set search_path = '' as $$
  select * from private.read_website_inquiries(p_limit,p_offset);
$$;

revoke all on function public.read_website_inquiries(integer,integer) from public, anon, authenticated;
grant execute on function public.read_website_inquiries(integer,integer) to authenticated;

commit;
