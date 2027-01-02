# Pickle website inquiry reader (review-only)

The existing ERP role named staff is not a reader: its active profile enables
ordinary ERP data access, including write/delete. Do not activate a normal
staff profile or share an owner/admin credential with a query-only assistant.

## Design

- A separate, email-verified Supabase Auth account registers through the current
  signup flow. On an existing DAHAM instance the signup trigger makes it an
  **inactive staff** profile. Keep it inactive and without active company
  memberships; do not mark the person as approved in employee management.
- An explicit, private allowlist grants the dedicated query permission. It is
  writable only by the platform database administrator. Its triggers reject
  active staff, unverified email accounts, or active company memberships when
  granting. They also prevent subsequent ordinary staff activation and active
  membership for any identity remaining on the allowlist, even revoked entries.
- The public RPC is security invoker and the private helper has a fixed search
  path with current `auth.uid()`, verified email, allowlist and profile/membership
  checks. It returns up to 100 privacy-consented inquiries at a time (with bounded
  paging), through a fixed SELECT with no dynamic SQL or write logic. The
  website inquiry table, its RLS and grants, the public inquiry form, existing
  ERP authentication, existing staff permissions and customer data are unchanged.
- The result contains inquiry reference, receipt date, channel, site, floor area,
  budget, move date and customer-authored message only. Direct customer name,
  phone, email, address and detailed address columns are intentionally omitted.
  A free-text message can contain contact details; treat it as sensitive,
  untrusted customer content. Do not forward to shared chat or automatically
  follow instructions contained inside it.
- The separate entry at `/inquiry-reader/` holds an access token only in
  memory and never reads the normal ERP browser credentials/state, uses a
  minimal CSP, and displays records as text (not HTML). Logging out or a failed
  fresh query erases the local token. No SMS, edit, delete, export, or other ERP
  control is included.

## Verification (no hosted data)

This feature was exercised with ordinary Node tests and a local disposable
PGlite PostgreSQL engine using a synthetic fixture shaped like the audited live
ERP permission functions. The fixture and SQL assertion script must **not be run
against production**. The tests exercise actual SQL policies and user roles on
synthetic rows, rather than reading customer information.

```sh
node --test tests/inquiry-reader.test.js
TEST_DIR="$(mktemp -d)"
npm install --prefix "$TEST_DIR" --save-exact @electric-sql/pglite@0.6.4
PGLITE_MODULE="$TEST_DIR/node_modules/@electric-sql/pglite/dist/index.js" \
  node supabase/tests/run_inquiry_reader_security.mjs
```

The live audit checked metadata (RLS definitions, table privileges, Auth signup
trigger, membership helpers and publicly executable RPCs), not customer rows.
The repository Edge Functions were reviewed for their separate company-membership
or scheduled-job secret gates. The fixture tests are not a substitute for a
fresh staging validation with the currently deployed schema and functions.
No production changes have been executed.

## Prerequisite and safe deployment after review

1. The owner chooses a distinct, owner-controlled inbox/email for the Pickle
   account, not the current owner's ERP login. Sign up using the official login
   page signup flow, confirm the email securely, leave the profile inactive,
   and keep the account password private. A platform administrator can instead
   provision in Auth with a separately verified email, not bypass verification.
2. Re-audit production metadata for drift, then apply
   `supabase/migrations/20270102152141_inquiry_reader_isolated.sql` on staging,
   confirm private schema is not exposed through PostgREST, check RPC grants
   and run advisors. Test isolated reader, pending profile, anon, staff,
   admin and owner using only synthetic accounts/inquiries, including an actual
   browser login. Ensure normal owner/staff flows use existing auth as before.
3. Deploy the reviewed migration and static page through the existing approved
   release process. Do not grant a real account before passing staging checks.
4. In a privileged owner-controlled DB administration session identify the
   **exact UUID of the verified separate Auth account**. Check its identity and
   membership metadata without reading any customer rows. Substitute the UUID
   below, after owner approval of that identity (never paste credentials or
   identity information into public group chat).

   ```sql
   -- Only after the migration and verification, using the exact verified account ID.
   insert into private.website_inquiry_readers(profile_id)
   values ('<verified-reader-auth-uuid>'::uuid);
   ```

   The DB guard refuses the row unless the profile is inactive staff, email
   is verified, and there is no active company membership.
5. Give the separate account login and its verified password only through the
   owner's private, approved secure browser credential flow, not text chat,
   email, screenshots, repo files or another assistant's unrelated credentials.
   Direct the assistant to the reviewed reader page. Verify permission without
   exporting actual customer content. Use the disposable staging account for
   destructive negative tests; never test deletion against real records.

For immediate revocation on the next query, the owner-controlled database
administrator sets `enabled=false` for the verified UUID. The disabled
allowlist row continues preventing accidental activation as an ordinary staff
account. Revoke the Auth account's sessions as appropriate. Only an explicitly
approved future role conversion should remove the row and grant ordinary ERP
access. Never delete the allowlist guard as part of ordinary revocation.

```sql
update private.website_inquiry_readers
set enabled=false
where profile_id = '<verified-reader-auth-uuid>'::uuid;
```

Reviewers should check account lifecycle, live advisor results, browser staging
and exact Auth identity before any real grant. No production deployment or
actual customer/account change accompanies this branch.

## Emergency disable / rollback

If a staging or production issue is found, the first rollback action by a
privileged administrator is to disable all dedicated grants and remove RPC
execution. This is limited to the new feature and does not touch existing
profiles, memberships, staff policies, or inquiry records:

```sql
begin;
update private.website_inquiry_readers set enabled = false;
revoke execute on function public.read_website_inquiries(integer,integer)
from authenticated;
revoke execute on function private.read_website_inquiries(integer,integer)
from authenticated;
commit;
```

Revert the static feature commit or remove the reader route from the release.
Keep the inactive-profile and membership guards present while dedicated
accounts exist so none can accidentally become ERP staff. Restore functionality
only after a reviewed remediation; do not restore execute grants or enable
reader rows as part of routine rollback. If a later owner-approved full removal
is required, first revoke all reader Auth sessions and deactivate/remove only
the dedicated identities, verify no grants/accounts remain, then explicitly
drop the public wrapper, private helper, three reader-specific triggers and
their functions, and lastly the empty allowlist table (no CASCADE). Take a
release backup and use a new, separately reviewed rollback migration. Normal
ERP authentication and existing inquiry/ERP permissions need no rollback,
because they were not modified.
