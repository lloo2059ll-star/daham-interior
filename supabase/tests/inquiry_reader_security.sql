-- Run only after the migration, in a synthetic disposable staging database.
-- Fixture: inquiry_reader_security_fixture.sql. No production data access.
BEGIN;
INSERT INTO private.website_inquiry_readers(profile_id) VALUES ('00000000-0000-4000-8000-000000000011');
DO $$
BEGIN
  -- Even privileged accidental attempts cannot turn the isolated account into staff.
  BEGIN
    UPDATE public.profiles SET is_active=true WHERE id='00000000-0000-4000-8000-000000000011';
    RAISE EXCEPTION 'reader activation unexpectedly allowed';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    INSERT INTO public.company_memberships VALUES ('00000000-0000-4000-8000-000000000011','00000000-0000-4000-8000-000000000001','active');
    RAISE EXCEPTION 'reader membership unexpectedly allowed';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    INSERT INTO private.website_inquiry_readers(profile_id) VALUES ('00000000-0000-4000-8000-000000000013');
    RAISE EXCEPTION 'active staff was added to isolated reader allowlist';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    INSERT INTO private.website_inquiry_readers(profile_id) VALUES ('00000000-0000-4000-8000-000000000016');
    RAISE EXCEPTION 'unverified account granted inquiry access';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    INSERT INTO private.website_inquiry_readers(profile_id) VALUES ('00000000-0000-4000-8000-000000000017');
    RAISE EXCEPTION 'active company membership did not block reader grant';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000011',true);
DO $$
DECLARE affected integer;
BEGIN
  IF (SELECT count(*) FROM public.read_website_inquiries(100,0))<>1 THEN RAISE EXCEPTION 'reader inquiry query failed'; END IF;
  IF (SELECT site_name FROM public.read_website_inquiries(100,0)) <> 'Synthetic site' THEN RAISE EXCEPTION 'unexpected reader row'; END IF;
  IF (SELECT to_jsonb(r) FROM public.read_website_inquiries(100,0) r) ?| ARRAY['name','phone','email','address','address_detail'] THEN
    RAISE EXCEPTION 'reader exposes direct contact details'; END IF;
  IF private.is_active_staff() THEN RAISE EXCEPTION 'reader became staff'; END IF;
  IF private.active_company_id(auth.uid()) IS NOT NULL THEN RAISE EXCEPTION 'reader has active company'; END IF;
  IF EXISTS(SELECT 1 FROM public.website_inquiries) THEN RAISE EXCEPTION 'direct raw inquiries exposed'; END IF;
  IF EXISTS(SELECT 1 FROM public.sync_data) THEN RAISE EXCEPTION 'unrelated ERP data exposed'; END IF;
  IF EXISTS(SELECT 1 FROM public.website_portfolio) THEN RAISE EXCEPTION 'unpublished portfolio exposed'; END IF;
  UPDATE public.website_inquiries SET message='tampered';
  GET DIAGNOSTICS affected=ROW_COUNT;
  IF affected<>0 THEN RAISE EXCEPTION 'reader updated inquiries'; END IF;
  DELETE FROM public.website_inquiries;
  GET DIAGNOSTICS affected=ROW_COUNT;
  IF affected<>0 THEN RAISE EXCEPTION 'reader deleted inquiries'; END IF;
  BEGIN
    INSERT INTO public.website_inquiries VALUES ('00000000-0000-4000-8000-000000000099',now(),'website','','','',null,'',true,'','','','','');
    RAISE EXCEPTION 'reader inserted inquiries';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    SELECT count(*) INTO affected FROM private.website_inquiry_readers;
    RAISE EXCEPTION 'reader can inspect private grants';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.read_website_inquiries(101,0);
    RAISE EXCEPTION 'invalid limits allowed';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
END $$;

SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000012',true);
DO $$ BEGIN
  BEGIN
    PERFORM public.read_website_inquiries(100,0);
    RAISE EXCEPTION 'normal unapproved login reads inquiry';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000013',true);
DO $$
DECLARE affected integer;
BEGIN
  IF NOT private.is_active_staff() THEN RAISE EXCEPTION 'ordinary staff lost access'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.sync_data) THEN RAISE EXCEPTION 'ordinary staff lost unrelated ERP access'; END IF;
  UPDATE public.website_inquiries SET message=message;
  GET DIAGNOSTICS affected=ROW_COUNT;
  IF affected<>2 THEN RAISE EXCEPTION 'ordinary staff lost inquiry update access'; END IF;
END $$;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000014',true);
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.website_inquiries) THEN RAISE EXCEPTION 'administrator lost inquiry access'; END IF;
END $$;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000015',true);
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.website_inquiries) THEN RAISE EXCEPTION 'owner lost inquiry access'; END IF;
END $$;

RESET ROLE;
UPDATE private.website_inquiry_readers SET enabled=false WHERE profile_id='00000000-0000-4000-8000-000000000011';
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000011',true);
DO $$ BEGIN
  BEGIN
    PERFORM public.read_website_inquiries(100,0);
    RAISE EXCEPTION 'revoked reader still has RPC access';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
SET LOCAL ROLE anon;
DO $$ BEGIN
  BEGIN
    PERFORM public.read_website_inquiries(100,0);
    RAISE EXCEPTION 'anonymous reader granted access';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
ROLLBACK;
