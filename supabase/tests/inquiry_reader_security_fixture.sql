-- Synthetic disposable database fixture based on relevant RLS definitions
-- audited 2027-01-03. DO NOT run against hosted databases.
CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE SCHEMA auth;
CREATE SCHEMA private;
GRANT USAGE ON SCHEMA auth, public TO anon, authenticated;
GRANT USAGE ON SCHEMA private TO authenticated;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
CREATE TABLE auth.users (id uuid PRIMARY KEY, email_confirmed_at timestamptz);
CREATE TYPE public.user_role AS ENUM ('staff','owner','admin');
CREATE TABLE public.profiles (id uuid PRIMARY KEY, role public.user_role NOT NULL, is_active boolean NOT NULL);
CREATE TABLE public.company_memberships (profile_id uuid REFERENCES public.profiles(id), company_id uuid NOT NULL, status text NOT NULL);
CREATE TABLE public.website_inquiries (
 id uuid PRIMARY KEY, created_at timestamptz NOT NULL, source_channel text NOT NULL,
 site_name text NOT NULL, area text NOT NULL, budget text NOT NULL,
 move_date date, message text NOT NULL, privacy_consent boolean NOT NULL,
 name text NOT NULL,phone text NOT NULL,email text NOT NULL,address text NOT NULL,address_detail text NOT NULL
);
CREATE TABLE public.sync_data (key text PRIMARY KEY, value text NOT NULL);
CREATE TABLE public.website_portfolio (id uuid PRIMARY KEY, title text NOT NULL);
CREATE FUNCTION private.is_active_staff() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.is_active)
$$;
CREATE FUNCTION private.active_company_id(p_profile_id uuid) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT m.company_id FROM public.company_memberships m WHERE m.profile_id=p_profile_id AND m.status='active' LIMIT 1
$$;
CREATE FUNCTION private.is_owner() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS(SELECT 1 FROM public.profiles WHERE id=auth.uid() AND role='owner' AND is_active)
$$;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.company_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.website_inquiries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sync_data ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.website_portfolio ENABLE ROW LEVEL SECURITY;
GRANT SELECT,UPDATE ON public.profiles TO authenticated;
GRANT SELECT,UPDATE,DELETE ON public.website_inquiries TO authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.sync_data,public.website_portfolio,public.company_memberships TO authenticated;
CREATE POLICY own_profile ON public.profiles FOR SELECT TO authenticated USING(id=auth.uid() OR private.is_owner());
CREATE POLICY profile_update ON public.profiles FOR UPDATE TO authenticated USING(private.is_owner()) WITH CHECK(private.is_owner());
CREATE POLICY inquiry_read ON public.website_inquiries FOR SELECT TO authenticated USING(private.is_active_staff());
CREATE POLICY inquiry_update ON public.website_inquiries FOR UPDATE TO authenticated USING(private.is_active_staff()) WITH CHECK(private.is_active_staff());
CREATE POLICY inquiry_delete ON public.website_inquiries FOR DELETE TO authenticated USING(private.is_active_staff());
CREATE POLICY sync_staff ON public.sync_data FOR ALL TO authenticated USING(private.is_active_staff()) WITH CHECK(private.is_active_staff());
CREATE POLICY portfolio_staff ON public.website_portfolio FOR ALL TO authenticated USING(private.is_active_staff()) WITH CHECK(private.is_active_staff());
INSERT INTO public.profiles VALUES
 ('00000000-0000-4000-8000-000000000011','staff',false),
 ('00000000-0000-4000-8000-000000000012','staff',false),
 ('00000000-0000-4000-8000-000000000013','staff',true),
 ('00000000-0000-4000-8000-000000000014','admin',true),
 ('00000000-0000-4000-8000-000000000015','owner',true),
 ('00000000-0000-4000-8000-000000000016','staff',false),
 ('00000000-0000-4000-8000-000000000017','staff',false);
INSERT INTO auth.users VALUES
 ('00000000-0000-4000-8000-000000000011','2027-01-02'),
 ('00000000-0000-4000-8000-000000000012','2027-01-02'),
 ('00000000-0000-4000-8000-000000000013','2027-01-02'),
 ('00000000-0000-4000-8000-000000000014','2027-01-02'),
 ('00000000-0000-4000-8000-000000000015','2027-01-02'),
 ('00000000-0000-4000-8000-000000000016',null),
 ('00000000-0000-4000-8000-000000000017','2027-01-02');
INSERT INTO public.company_memberships VALUES ('00000000-0000-4000-8000-000000000017','00000000-0000-4000-8000-000000000001','active');
INSERT INTO public.website_inquiries VALUES
 ('00000000-0000-4000-8000-000000000021','2027-01-02','website','Synthetic site','34','test budget',null,'Synthetic inquiry',true,'SYNTHETIC NAME','SYNTHETIC PHONE','synthetic@example.invalid','SYNTHETIC ADDRESS','SYNTHETIC ADDRESS DETAIL'),
 ('00000000-0000-4000-8000-000000000022','2027-01-01','website','No consent','34','test budget',null,'Do not disclose',false,'SYNTHETIC NAME','SYNTHETIC PHONE','synthetic@example.invalid','SYNTHETIC ADDRESS','SYNTHETIC ADDRESS DETAIL');
INSERT INTO public.sync_data VALUES ('test','SYNTHETIC ERP secret');
INSERT INTO public.website_portfolio VALUES ('00000000-0000-4000-8000-000000000023','SYNTHETIC unpublished');
