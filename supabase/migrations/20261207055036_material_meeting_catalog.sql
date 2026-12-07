create table public.material_meeting_catalog (
  revision text not null,
  part integer not null check (part >= 0),
  payload text not null,
  primary key (revision, part)
);
alter table public.material_meeting_catalog enable row level security;
revoke all on public.material_meeting_catalog from public, anon, authenticated;
grant select on public.material_meeting_catalog to authenticated;
create policy "Active staff can read the material meeting catalog"
on public.material_meeting_catalog for select to authenticated using ((select private.is_active_staff()));
