# Website inquiry SMS (operator runbook — disabled by default)

Transactional receipt for new consented homepage inquiries. Existing ERP
notifications and Pickle's read-only permissions are unchanged. No backfill.
The VPS calls an HTTPS Supabase Edge broker to claim at most one eligible job
per request; the response contains only inquiry ID, normalized recipient,
fixed text, test flag, and a one-time claim ID. The VPS has **no Supabase
service-role key**, no inbound application listener, and no ERP query access.
Only the broker uses service-role credentials. SOLAPI traffic originates
from the registered fixed domestic IPv4 on the iwinv VPS.

## Prerequisites and deployment (operator only)

1. Verify the exact Supabase project/branch and owner-approved receipt text,
   recipient, registered sender, pricing and provider processing. Verify the
   VPS's actual outbound IPv4 against the approved SOLAPI IP allowlist.
   Use a dedicated SMS-only credential, never an ERP or general provider key.
   Do not put any secret in shell history, logs, chat, commits, or screenshots.
2. Run the local synthetic tests:
   `node --test tests/inquiry-sms.test.js`.
   Run the isolated PGlite fixture using
   `PGLITE_MODULE=/path/to/@electric-sql/pglite/dist/index.js node supabase/tests/run_inquiry_sms_security.mjs`.
   Apply the reviewed migration only after owner approval. No cron is created.
   Deploy `send-inquiry-sms` with JWT verification off because the broker
   authenticates using its dedicated relay token. Set Edge
   `INQUIRY_SMS_ENABLED=false` initially. The Edge needs only its default
   project URL/service-role key; no SOLAPI credentials or raw relay token.
3. Generate a unique 32-byte cryptographic random token encoded as exactly
   64 lowercase hexadecimal characters (e.g. password manager or secure
   local generation). Store the raw value only in protected local worker
   configuration and owner's secret manager. Compute SHA-256 of the ASCII
   token (not its decoded hex bytes) and store only the lowercase hex
   digest in `private.inquiry_sms_config.relay_token_sha256`, via the
   owner's secure database administration path. The hash is not the token.
   The database checks the digest in the service-role-only claim/finish
   RPC, and per-job finish requires the opaque claim ticket. Do not reuse
   the general ERP push secret. Rotate both digest and worker token if
   compromised. Do not rotate while a claim is in flight.
4. On the verified VPS install Node.js 22+ and create a dedicated
   unprivileged system user/group `daham-sms` (no login). Copy
   `scripts/inquiry-sms-relay/{worker.mjs,provider.mjs}` into
   `/opt/daham-inquiry-sms/` (root-owned, not writable by worker).
   Install the supplied service and timer files into `/etc/systemd/system/`.
   Use a root-owned 0600 file `/etc/daham-inquiry-sms/relay.env` (systemd
   reads it before switching user). Populate via a secure local editor:
   ```ini
   INQUIRY_SMS_ENABLED=false
   RELAY_URL=https://PROJECT_REF.supabase.co/functions/v1/send-inquiry-sms
   RELAY_TOKEN=<64 lower-case hex characters>
   RELAY_MODE=test
   SOLAPI_API_KEY=<dedicated SMS key>
   SOLAPI_API_SECRET=<dedicated SMS secret>
   SOLAPI_SENDER_NUMBER=<registered sender digits, 010########>
   ```
   Replace PROJECT_REF with the verified project. Confirm system time is
   synchronized and outbound HTTPS is permitted to the project and SOLAPI.
   Do not open any application inbound port; secure administrative SSH
   separately. Use normal TLS verification. The worker never logs tokens,
   phones, text or raw provider responses. The service has no auto-restart.
   Run `sudo systemctl daemon-reload`. **Do not enable/start the timer yet.**
   Confirm `systemctl is-enabled daham-inquiry-sms.timer` is disabled.
   Confirm the service with worker disabled exits cleanly without I/O.
5. Verify disabled broker returns 503 and unformatted/missing token returns
   401; a wrong well-formed token returns 401 when the broker is enabled.
   Test only with synthetic data in an isolated environment before
   authorizing the one real owner-number test. Do not expose raw phone or
   token in operator output.

## Single authorized owner-number test

Normal sending must stay off in the database (`enabled=false`). Operator
explicitly selects the owner-approved synthetic inquiry ID and verifies
the source, consent and canonical phone exactly match registered sender.
The owner-approved message must fit 90 UTF-8 bytes. Using a transaction
through the owner's administration path, set `receipt_text`,
`test_inquiry_id` to that exact UUID, then insert only that UUID in
`private.inquiry_sms_outbox` with a fresh receipt timestamp. Do not reset
a prior claim or reuse an old customer inquiry. The worker stays in
`RELAY_MODE=test`; the broker refuses any regular claim and the worker
independently refuses any phone other than the registered sender.
Only after the owner authorizes the actual send, set Edge and worker
enabled=true and start the **service once manually**, not the timer.
Inspect provider intake and actual delivery to the owner. A mode/phone
mismatch stops without sending (claim becomes uncertain); do not retry
automatically. After the test, disable both switches and clear
`test_inquiry_id`; preserve the terminal outbox state for audit.

## Regular operation (separate explicit approval required)

After test confirmation and approval, set `test_inquiry_id=null`,
`receipt_text` to the approved immutable receipt and `starts_at` to
the later of 2027-01-04 00:00 KST or approved launch time. Set worker
`RELAY_MODE=live`, then enable database, Edge and worker switches. Only
then `sudo systemctl enable --now daham-inquiry-sms.timer`. This timer
runs every five minutes, without catch-up runs for downtime. Check the
timer and the operator's private outbox status to confirm it operates.
At most three jobs per service invocation; 20 claims per Korean day,
duplicate recipients suppressed for 24h, and pending jobs expire after
30 minutes. `accepted` means provider intake, not actual delivery.
A network ambiguity, failed finalization or abandoned claim is never
retried automatically. Manually inspect SOLAPI delivery reports for
`uncertain` or expired records; do not reset outbox states to pending.
The 30-minute goal is not guaranteed during a backlog or outage.

## Emergency stop

Disable DB and clear test ID, set Edge and VPS worker enabled flags to
false, and `sudo systemctl disable --now daham-inquiry-sms.timer`.
Stop the service if needed; a request already in flight may still send.
Revoke relay digest (set null) and provider key if compromised. Preserve
outbox terminal/sending state; no automatic resend. Before any approved
restart move starts_at to the new launch time so stale pending traffic
does not send. Existing website inquiry/ERP behavior is unchanged.

## Reader-operated SMS/LMS
The owner may grant a single isolated reader account an additional row in `private.website_inquiry_sms_senders`. Other readers and ordinary employees cannot request sends. Set the config to `dispatch_mode='reader'`; this disables automatic enqueue on every insert. The reader UI submits only the inquiry ID and a transactional message (brand and inquiry text, up to 2,000 UTF-8 bytes); the database binds the sender account, enforces consent, website channel, 30-minute and launch windows, one row per inquiry, and a daily cap. It never exposes the recipient's number. Revoking the grant also suppresses queued unclaimed jobs. The worker uses SMS at <=90 UTF-8 bytes and LMS above 90, with automatic type detection disabled. Provider acceptance is not a delivery receipt.

Enable only after owner authority, provider scopes, UI and worker have been verified: explicitly deploy `index.reader.ts` as the `send-inquiry-sms` entrypoint, which rejects test claims; it is additionally stoppable by `INQUIRY_SMS_ENABLED=false`. Set the database reader mode and launch time (no earlier than 2027-01-04 00:00 KST), then enable the verified service in live mode and timer. No customer sends without a reader's explicit per-inquiry request. To stop, disable DB and worker/timer immediately, and redeploy disabled `index.ts` if needed.

## Fixed business card MMS
With owner approval only, upload the exact business-card JPEG as MMS to SOLAPI. Remove temporary file read/change scopes afterwards, retaining only SMS/LMS/MMS send. Store the returned file ID only in root-owned relay.env as `SOLAPI_BUSINESS_CARD_IMAGE_ID`. The reader may select a boolean attachment flag, not an arbitrary image or phone. `mms_enabled` must be explicitly true after verified worker/ID/provider scopes. Broker v2 returns only the boolean; worker fails closed on missing card ID and chooses MMS only for this fixed image. The frontend defaults to the approved card when available. Standard provider pricing as published: SMS 18 KRW, LMS 45 KRW, MMS 110 KRW per message (account rates may vary). No additional actual tests without owner approval. A prior SMS accepted for an inquiry remains terminal; separate approval is needed for a distinct test.
