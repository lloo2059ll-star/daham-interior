-- In-memory synthetic database only.
create role anon;
create role authenticated;
create role service_role;
create schema private;
grant usage on schema public to anon, authenticated, service_role;
grant usage on schema private to authenticated;
create table public.website_inquiries (
  id uuid primary key, phone text not null, source_channel text not null,
  privacy_consent boolean not null, created_at timestamptz not null default now()
);
alter table public.website_inquiries enable row level security;
grant insert on public.website_inquiries to anon;
create policy website_insert on public.website_inquiries for insert to anon with check(privacy_consent);
