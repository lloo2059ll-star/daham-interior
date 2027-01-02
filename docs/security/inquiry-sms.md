# Website inquiry SMS (operator runbook - NOT enabled by this change)

This is a transactional receipt only for newly received homepage inquiries.
Pickle stays a read-only inquiry reader. The current inquiry notification is
unchanged. No customer or provider data is used in the test suite.

## Before production
- Owner registers a SOLAPI business account and confirms the registered sender,
  costs, exact short receipt text and consent to provider processing. References:
  https://solapi.com/guides/pricing and https://solapi.com/guides/senderid.
- Proposed one-SMS text (not yet approved):
  `다함 인테리어 견적문의가 접수됐습니다. 감사합니다.`
- Create a least-privilege API key for SMS sending; never send it in chat,
  persist in this repo, or expose to the browser. Configure Edge Function
  secrets SOLAPI_API_KEY, SOLAPI_API_SECRET, SOLAPI_SENDER_NUMBER,
  INQUIRY_SMS_CRON_SECRET (dedicated random >=32 chars), and
  INQUIRY_SMS_ENABLED=false. Vault must hold the matching cron secret separately.
- Review the migration and apply only after synthetic tests pass.
  Deploy `send-inquiry-sms` with JWT verification off only because the
  function verifies its own dedicated secret and defaults to disabled.
  Do not reuse the general ERP push secret.
- Confirm unauthorized HTTP requests return 401; correct cron secret with
  disabled flag returns enabled:false and no provider request.
- After owner approves an explicitly designated test recipient and text,
  test actual provider delivery in an isolated synthetic/non-production
  workflow; do not create fake live customer inquiries.
- Database activation and Edge flag are independent switches. Set the receipt
  text and starts_at to later of 2027-01-04 00:00 KST or approved launch time,
  without enabling either until owner confirms. The migration does not
  backfill existing inquiry rows.
- Once provider credentials work and owner approves activation, enable the
  database singleton and the Edge flag, then schedule a 5-minute pg_cron
  invocation of the Edge Function with its dedicated secret from Vault.
  Use the same deployment host pattern as existing schedule-reminders migration.
  Example (only after approval; no literal credential):
  ```sql
  select cron.schedule('daham-inquiry-sms','*/5 * * * *', $cron$
    select net.http_post(
      url := 'https://PROJECT_REF.supabase.co/functions/v1/send-inquiry-sms',
      headers := jsonb_build_object(
        'content-type','application/json',
        'x-cron-secret',(select decrypted_secret from vault.decrypted_secrets
                         where name='daham_inquiry_sms_cron_secret')),
      body := '{}'::jsonb,
      timeout_milliseconds := 30000)
    where exists (select 1 from private.inquiry_sms_config where enabled);
  $cron$);
  ```
  Replace PROJECT_REF with the verified project ref. The actual schedule
  is deliberately not created during migration. Check scheduler health and
  enabled state before promising the 30-minute goal.
- Check provider's delivery report: `accepted` means provider intake,
  not recipient delivery. An `uncertain` outcome or expired job requires
  manual review. Never automatically resend uncertain jobs. Existing
  inquiry alerts still run, and Pickle can notify the owner privately.
  A 20-attempt/day safety cap is intentional; additional inquiries
  need manual handling if the cap or 30-minute expiry is hit.

## Emergency stop
Set the DB singleton's enabled=false immediately, then set INQUIRY_SMS_ENABLED
to false, unschedule `daham-inquiry-sms` and revoke the provider key if needed.
An already claimed, in-flight request may finish; never delete or reset its
outbox status to pending. Pending receipts expire, and before re-enabling
move starts_at to the new approved time to avoid previous pending traffic.
Old inquiries and current staff/pickle permission policies are untouched.
