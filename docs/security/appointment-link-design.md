# DAHAM customer consultation reply link — proposed design only

Reviewed source at main e238ae979460180e11e61463a628230b877500b4. No
implementation, database change, deployment, or message sending performed.

## Recommendation

Use one first-party, capability-based reply form, included only in a
Pickle-approved initial MMS/LMS. It removes the need to read personal iPhone
messages or buy inbound SMS infrastructure. It records the customer's
self-reported preferred appointment in the existing pending ERP requests
queue. It does NOT make a confirmed booking, prove the recipient's identity,
or guarantee calendar availability.

## Existing integration boundaries

- CNAME is daham-interior.com. Existing hosted site has no customer-auth portal.
- `request_website_inquiry_sms` currently validates <=2,000 UTF-8 bytes, requires
  the DAHAM/inquiry acknowledgement wording, rejects arbitrary URLs, and
  stores request_text in private SMS outbox. Preserve that restriction.
- Edge broker `handleRelay` invokes service-role-only
  `claim_inquiry_sms_relay_v2`, returns one eligible claimed job, relay worker
  sends via fixed-IP SOLAPI. Provider uses SMS <=90 bytes, LMS otherwise, MMS
  with fixed approved business card, all <=2,000 bytes, no uncertain retry.
- Existing appointment requests migration 20270102174200 creates immutable
  one-per-inquiry pending requests attributed to exact writer. Existing
  customer-confirmed appointment system is separate and requires trusted
  evidence. Keep both intact; legacy ERP JSON arrays must not be updated.
- Existing original detailed-address presence predicate can be reused privately.

## Token issuance and message construction

1. Add `include_schedule_link boolean default false` to private SMS outbox
   and disabled-by-default config flag. Add narrowly scoped versioned request
   RPC with explicit link option. Preserve old RPC and behavior. Require
   both existing SMS-sender permission AND exact appointment-writer permission,
   consented new homepage inquiry, current ordinary 30-minute sending window,
   valid registered recipient, and no existing queued/confirmed/pending
   appointment. The link option must be an explicit choice on the Pickle UI;
   no silent automatic sends; keep existing per-day cap and one receipt.
   Operator can disable the feature without affecting ordinary SMS.
2. Keep the base text free of all URLs, as now. Reserve exact byte overhead
   for one LF plus fixed ASCII prefix
   `https://daham-interior.com/appointment/#` and a 43-character
   base64url token (40+43+1 = 84 bytes; compute exact TextEncoder
   result instead of hardcoding). Queue rejects text if final byte length
   exceeds 2,000. Preview displays placeholder '[개별 상담 일정 링크]'.
   Link can cause SMS to become LMS; approved fixed-card attachment remains MMS.
   Link copied as plain URL, no URL shortener, no tracking.
3. Generate raw token at actual authorized relay claim, NOT at queue time,
   using Edge crypto.getRandomValues(32 bytes) -> unpadded base64url
   (43 chars). SHA-256 the canonical ASCII token; call a versioned
   service-role-only claim function with digest. In the same database
   transaction as the job claim, verify include_link, issuer still authorized,
   consent, inquiry eligibility, no pending or confirmed appointment, then
   insert private token row with digest, inquiry ID, issuer ID, SMS claim ID,
   issued_at, expires_at, consumed/revoked fields. Unique digest, unique active
   token per inquiry; one token maximum for ordinary first receipt. If link
   was requested but cannot be issued, fail closed with no provider send,
   preserve observable terminal state; do not quietly send without it.
4. The DB returns only regular job data and a link-issued flag (never the
   digest as a credential). Edge appends the fixed URL + raw token in memory
   to the selected job only, returns to the authenticated fixed-IP relay,
   and immediately discards local reference. The relay sends the exact
   assembled receipt and never logs URL/body/token. Do NOT store the raw
   URL in request_text, database, repo, analytics, browser storage, or
   diagnostic logs. Provider/message recipient necessarily receives the raw
   link and may retain it under provider policies. No solution can promise
   provider-side hash-only storage; internal DB stores only digest.
5. Expiry proposed 72 hours from actual claim, not queue. Explicit owner
   revocation, consent withdrawal, writer/reader revoke, definitive
   provider failure, or appointment already registered deny the token.
   Uncertain provider result may have delivered: never retransmit, keep
   token expiring normally unless operator revokes. Any re-issue or resend
   is a separately authorized workflow, not automatic.

## Public customer page and endpoint

Static /appointment/index.html + self-hosted JS/CSS, no app login, analytics,
tracking, third-party script, service-worker registration, map or external
assets. noindex/nofollow, no-referrer, strict CSP (self and only exact Edge
project origin for connect), no open redirect; all text rendered textContent.
The link token is in the fragment, never GET query/path, so ordinary URL
previews/origin HTTP access logs receive only generic static page. JS reads
strict token format and removes fragment with history.replaceState immediately;
keep only in current page memory, no local/session storage. Reload may
require opening original SMS again. Avoid console/raw exception logging.
Test actual iPhone and Android link handlers preserve fragments; a preview
must never consume token. If fragment missing, generic invalid page.

Dedicated public Edge function, no broad browser RPC/DB access or privileged
key. JWT verification off only on this exact endpoint; capability is the
authorization. Exact allowed Origin CORS (only DAHAM HTTPS origin),
POST JSON, strict size limit (e.g. 2 KiB UTF-8), allowlisted actions/keys,
no credentials in URL. Reject malformed tokens early. Edge hashes token
in memory; calls two dedicated service-role-only RPCs:

- inspect_token(digest): verifies digest exists, active, unexpired, consent,
  issuer grant still valid; returns only {usable:true, onsite_address_needed:
  boolean}. No inquiry ID, recipient name, phone, original address, site name,
  budget, schedule, calendar, or existing request. Invalid/expired/revoked/
  consumed absent/ineligible all return the same generic unavailable response.
  Inspection never consumes and never changes appointments.
- submit_token(digest,date,time,method,address?,detail?,attested): server
  validates token and form in a single transaction with row locks, and writes
  one pending request. No arbitrary inquiry UUID supplied by browser; resolve
  from token only. Return only generic accepted/unavailable/validation result,
  no ID, PII, or DB error.

Page copy: '상담 희망 일정을 알려주세요. 제출 후 담당자가 확인하여 최종
일정을 안내드립니다. 아직 예약이 확정된 것은 아닙니다.' Date required
(real calendar date >= today and datetime in future, proposed configurable
90-day horizon); time required exact HH:mm, whole-minute, 14:00–23:59 KST
(office-hour upper limit only if owner specifies). Site/office required.
No calendar availability data or suggested free slots. Use actual KST not
browser device timezone. Office does not ask/store site address. Site asks
full road/lot address + unit/floor/detail only if original meaningful detail
missing; existing address remains server-only and never prefilled. If new
address needed, require complete meaningful fields with existing max
lengths (300/200 chars); standalone/no unit only when customer explicitly
indicates no separate detail. Server recomputes original presence at submit
so UI cannot bypass or send unnecessary data. User explicitly confirms
submitted preferences (not booked schedule), and appropriate short notice
explains address collection/use for consultation; existing inquiry consent
must still be true. No phone/name/email inputs, no arbitrary note field.

## Pending database write and concurrency

Extend private website_inquiry_appointment_requests with explicit source
`writer_transcription` (existing default) vs `customer_link` and immutable
token association. Existing writer-transcription RPC/attestation unchanged.
For self-service use an explicit customer-submit attestation and source flag;
do not pretend Pickle personally verified a reply, do not write to
website_inquiry_appointment_confirmations. Add a dedicated private helper
for validated pending insert using token issuer attribution and actual
inquiry ID, granted only to service-role RPC (no anon/public grants).

Use transaction/advisory lock shared with pending writer, token row FOR
UPDATE and inquiry FOR SHARE. Verify exact consent, eligibility, token
expiry/revoke, issuer active permissions, no pending or finalized request.
Atomically insert pending record (unique inquiry), set token consumed_at and
request ID. If failure before commit neither is consumed. Do not silently
overwrite existing writer-transcribed request; generic unavailable + owner
review. Concurrent double submits: first wins; same canonical input replay
can return generic '접수되었습니다' (no previous data) for short grace
(e.g. 10 min); different replay returns generic unavailable. Use canonical
digest of normalized submitted fields inside the private token or compare
to stored request (including original-address reuse semantics), no extra
contact fields. After grace return generic unavailable. Unique inquiry
and digest constraints enforce race safety. Never expose a broad calendar
endpoint; exact slot collision is not checked here because pending is not
a reservation. Existing trusted evidence workflow later separately confirms
a genuine appointment; do not infer customer identity solely from token.
Staff ERP panels label source '고객 링크 요청 · 확정 전' distinctly from
Pickle transcription. Mis-delivered/forwarded links can submit a preference
but cannot read customer records; team still verifies before booking.

## Abuse and privacy controls

256-bit entropy makes guessing infeasible. Rate limit public Edge before DB
(using trusted platform request IP only, never caller-supplied headers; e.g.
20 inspections/min + 5 submits/min per IP, token digest 5 submits/min and
global ceiling, tune after synthetic load; don't lock a legitimate token on
invalid guesses). Short-lived private HMAC-IP bucket identifiers, no raw IP
or token logging; if platform cannot reliably provide authenticated IP/rate
limit, use verified ingress controls before production. Apply request-byte,
timeout and concurrency limits; do not rely on CORS as authorization.
Generic error messages, no distinguishable missing/revoked/expired status,
no customer enumeration. Mask secrets from all logs including Edge/relay
request body logging, verify hosting proxies do not log POST bodies. Public
page no referrer, no analytics, token not in GET. Explicit feature switches
default off in DB/Edge and reader UI until deployment verified. Periodic
private cleanup removes expired unused token digests and rate buckets
(e.g. 7 days expired for audit, 24 hours rate-limit buckets; owner retention
policy required). Consumed/revoked token metadata retained only limited audit
period (e.g. 30 days), delete digest safely without deleting pending request.
Never retain raw tokens. Consent withdrawal denies immediately; existing
customer data retention policy governs address and pending record, no new
long-term data copies outside ERP. Provider-side retention separate.

## Test and staged enablement

- Unit: token length/entropy source and SHA-256 canonical encoding, fixed
  URL only, byte counting exact <=2,000 plus LMS/MMS mode, no arbitrary URLs,
  raw token never persisted/logged, claim no link when not opted in, rejected
  claim/uncertain delivery never resent. Existing SMS/MMS tests unmodified
  except versioned integration.
- SQL synthetic: reader only + sender/writer both and revoked, anon direct
  functions denied, consent false/old inquiry, cross-inquiry impossible,
  token hash-only and unique issuance, expired/revoked/invalid, inspect
  idempotent/no PII, office no address, site missing address blocks, original
  reused privately, date/time validation KST and before14, invalid date,
  concurrent submit and same/different replay, one pending request, existing
  request conflict, no confirmed event/evidence/native sync_data change,
  privacy withdrawal and issuer revoke, cleanup. Existing staff/pickle/SMS
  permissions regression.
- Edge tests mocked service-role RPC, CORS, method/body limits, malformed
  token and generic unavailable errors, rate limit, no secret logs, exact
  response shape. Public page tests device TZ, contact field non-disclosure,
  conditional address fields, keyboard/mobile, fragment cleanup, no analytics,
  preview GET no side effect, duplicate submit disable, error retry with
  same form, no stored token. Browser iOS/Android link behavior and exact
  production first-party HTTPS path must be verified using synthetic link.
- Stage migrations and page/Edge first with flags disabled, run synthetic
  DB/relay tests. No production SMS test unless separately owner-authorized
  own-number test (one only), confirm actual link delivery, form submission
  and ERP pending display; then owner decides activation. No auto send.
  Rollback: disable link issuance, revoke active tokens, disable public
  endpoint; ordinary SMS/MMS and existing pending/confirmed records remain.

## Decisions needed before implementation
Approval of first-party link approach; 72-hour expiry, exact 14:00–23:59
range (no assumed closing hour), proposed 90-day date horizon, whether
customer can amend a request (recommended no silent overwrite; staff review),
and rollout/owner-number test. Need verified current deployment service-role
configuration and hosted rate-limit/logging behavior. Existing provider can
send the URL as normal text under byte limit, but actual URL delivery/link
preservation must be tested. No paid inbound SMS or iPhone access is needed.

## Approved owner refinements (#361–362) and implementation notes

- Final public choices: mandatory consultation method (site/office), date
  today/future within 90 days KST, **hourly 14:00–19:00** only. No free memo.
  This supersedes earlier draft's 23:59 upper bound. Public availability
  returns only six candidate strings filtered for availability; no raw
  calendar rows or meeting/customer information.
- Check normalized confirmed appointments, legacy consultation schedules and
  reservation maps, and GENERAL schedule JSON. Known office/office needs at
  least 1h between start times; either site or unknown appointment needs 2h.
  Unknown timed general event is treated as site; untimed or multi-day
  blocks whole covered day. Malformed schedule fails closed. Existing
  cancellation statuses are excluded. Exact spacing boundary is allowed.
- Self-service request creates a **24-hour soft hold**, not a calendar booking.
  One request per inquiry, customer-link source, immutable preference audit.
  Active staff can release hold in ERP panel without deleting request;
  expired/released holds no longer block. Final confirmed appointment insert
  trigger rechecks the same conflict rule under shared advisory lock,
  excluding that inquiry's own hold. Legacy whole-array browser clients do
  not acquire this lock: concurrent/stale legacy writes may still introduce
  a conflict. Staff must recheck current calendar when confirming; do not
  promise guaranteed native calendar serialization.
- Implemented split migrations:
  `20270102175000_inquiry_appointment_link.sql` (token, pending hold,
  service-role RPC, defensive final-confirmation guard, staff release) and
  `20270102175100_inquiry_appointment_link_sms.sql` (opt-in queue/claim,
  hash-only issuance, compatible ordinary SMS). Both disabled by default.
  Edge public `inquiry-appointment-link` requires JWT verification disabled
  only for that endpoint; broker uses its existing relay authorization.
  Existing deployed reader-mode entrypoint `index.reader.ts` needs the
  new broker code and explicit `INQUIRY_APPOINTMENT_LINK_ENABLED=true` to
  switch to v3; keep disabled until both migrations and page deployed.
  Public Edge uses same flag and exact DAHAM Origin; never place
  service-role credentials in static page. DB config independently gates
  issuance, availability and submit. Old broker skips opted-in link jobs
  rather than send base message silently.
- Public Edge uses a global pre-validation bucket (240/min), token-digest
  bucket (30/min), submit bucket (5/min), hashed namespace bucket IDs,
  bounded JSON body 2KiB, exact method/Origin/action/keys. No IP is stored.
  Global cap can be exhausted by malicious traffic; before production
  verify hosting ingress rate limiting / request-log suppression. No
  raw token, customer address, or contact value should be logged by Edge,
  relay, infrastructure, or diagnostics. Provider message history
  necessarily contains the link. Verify provider privacy/retention.
- Staff release is not token re-issue. Revocation: owner-controlled DB
  admin can set `private.inquiry_appointment_link_tokens.revoked_at` for
  exact inquiry; consent withdrawal and issuer permission revocation
  deny subsequent use. Definitive provider failure revokes automatically;
  uncertain delivery never retried. Cleanup via reviewed owner admin job
  (not automatically scheduled): delete expired unused token rows only
  after audit period; consumed/revoked hash rows can later be deleted
  without deleting immutable request. Keep retention aligned with business
  privacy policy. No raw token is persisted internally.
- Actual browser verification remains outstanding because local Chromium
  wrapper has no executable and Playwright browser cache absent. Mock DOM
  exercises the actual static JS entry with fully synthetic response, as
  do Edge/relay tests. Verify iOS/Android URL fragment, real HTTPS CSP/CORS,
  device KST conversion, production policy and real staff panel in staging
  before enabling. PGlite checks transaction logic sequentially but not
  actual simultaneous hosted PostgreSQL sessions; validate two concurrent
  submit requests in isolated staging. Never use live customer rows or send
  a real test message without separate owner authorization.

## Explicit operator one-time owner-number stage (migration 175200)

Apply `20270102175000`, `20270102175100`, then
`20270102175200_inquiry_appointment_link_stage.sql` in that order. All
default to feature disabled; 175200 adds mutually exclusive private
`test_inquiry_id` and live enabled flag. No test ID or account is seeded.
Test link remains usable only while the exact test ID is configured and
live link enabled=false; real links and opt-in are unavailable during
this stage. Ordinary live SMS remains independent. Test token/request are
explicitly marked; test request is displayed as 운영 테스트, never blocks
real slots and cannot be finalized. The confirmed insert conflict guard
only affects existing registration when live feature enabled or active
real soft holds exist (except synthetic record itself always blocked).

**Owner-approved one-time operator procedure, not automatic:**
1. Snapshot current SMS flags/credentials/timer state without logging any
   secrets. Pause the VPS timer and verify no in-flight job. Deploy Edge
   reader-mode code and public endpoint with explicit
   `INQUIRY_APPOINTMENT_LINK_ENABLED=true` and broker-only test switch
   `INQUIRY_APPOINTMENT_LINK_TEST_ENABLED=true`; keep private live link
   `enabled=false` throughout. The public endpoint serves only the staged
   capability, not real customer links. Verify old ordinary SMS remains
   unchanged and no non-test link available.
2. Create exactly one owner-authorized clearly marked synthetic website
   inquiry, with the registered SOLAPI sender's own phone number, consent,
   and new creation time. Verify exact synthetic UUID, phone equals
   registered sender using secure operator path (no logs/chat/commits).
   Do not choose or alter any existing genuine customer inquiry. Exact
   granted reader+sender+writer UUID must be verified. In a transaction:
   ```sql
   update private.inquiry_appointment_link_config
     set enabled=false,test_inquiry_id='<synthetic inquiry UUID>'::uuid where singleton;
   update private.inquiry_sms_config
     set enabled=false,test_inquiry_id='<same synthetic inquiry UUID>'::uuid
     where singleton;
   insert into private.inquiry_sms_outbox
     (inquiry_id,received_at,requested_by,request_text,requested_at,attach_card,include_schedule_link)
   values('<same synthetic inquiry UUID>'::uuid,clock_timestamp(),
          '<exact verified reader/sender/writer UUID>'::uuid,
          '<owner-approved URL-free receipt text>',clock_timestamp(),true,true);
   ```
   Confirm SMS config receipt_text and approved MMS card configuration are
   present, both test IDs match, test inquiry is within 30 minutes, and
   outbox has no prior row/token. Fail rather than reset/reissue. The
   normal live 24h deduplication is untouched; existing explicit test
   dispatcher can claim only the exact test ID with both live SMS off
   and test link ID matching. No other real customer job can be claimed
   in test mode. Independently the VPS test worker refuses any recipient
   other than registered sender and any non-test job.
3. Set VPS relay mode `RELAY_MODE=test` and only after verifying actual
   sender and separate owner one-time approval, invoke the service once
   manually (timer stays disabled). The broker requires both Edge test
   switches above; returns only one is_test=true job. Confirm SOLAPI
   accepted (not delivered) and actual receipt separately; do not retry
   uncertain or failed sends. Test token hash stored only, 72h max.
4. Verify received link opens, allowed slots/method, one owner synthetic
   submission appears in ERP marked 운영 테스트 (실제 일정 아님), no actual
   hold or booking. If desired, restore ordinary SMS configuration and
   VPS live mode/timer before customer-link submission: the staged link
   remains isolated so long as private link test ID is retained and
   feature enabled=false. Do not restore ordinary dispatch until test
   worker stopped and mode securely restored; clear SMS test ID first.
5. After successful verification, clear private link test ID, revoke
   test token if still active, and set both test-related Edge switches
   false (keep ordinary SMS enabled according to its pre-test state).
   Restore previously verified ordinary SMS flags/timer; never force live
   link enabled=true as part of test. Preserve synthetic audit row.
   A later explicitly approved live rollout sets link config
   enabled=true with test_inquiry_id=null and only normal Edge link
   switch true; broker test switch remains false. No real customer link
   issuance or actual send was performed in implementation/testing.

### Connector deployment without secret-setting capability (175300)

If deployment API cannot set the feature environment switches, use the
explicitly selected source entrypoints instead of changing their default
behavior. Apply `20270102175300_inquiry_appointment_explicit_stage_entrypoints.sql`
after 175200; it changes no DB flags. For owner-number test only deploy
`send-inquiry-sms/index.appointment-test.ts` as the function's selected
entrypoint (with broker.mjs) and
`inquiry-appointment-link/index.stage.ts` as the public function's selected
entrypoint (with handler.mjs; JWT verification off only for this public
capability endpoint). They use only built-in project URL/service-role
credentials and explicit code mode, no new secrets. The test broker rejects
live claims before RPC and its finish path can only complete the exact
staged test token. Public stage adapter exclusively calls stage-only
service-role RPCs, requiring private link enabled=false and the exact
synthetic test ID on every operation; if private link accidentally becomes
live, stage endpoint denies all customer-link access. Follow the same
 175200 DB test-ID and VPS sender-mode procedure above. Do NOT set live
feature enabled=true during test. Keep DB exact test IDs until test send
finish verified; restore SMS live-only deployment and worker mode before
resuming ordinary dispatch. No normal customer send while test-only
entrypoint is installed. Ordinary `index.reader.ts` / `index.ts` remain
available unchanged. A separately approved later live link rollout may
select `send-inquiry-sms/index.appointment-live.ts` (rejects test claims
and cannot finish staged tokens), plus a separately approved public live
endpoint deployment. Do not deploy the future live file as part of owner
test. Existing private DB flags still govern all eligibility.

### Explicit public LIVE endpoint (175400)
Apply `20270102175400_inquiry_appointment_explicit_live_entrypoint.sql`
after 175300. No config changes. For approved live activation only,
deploy `inquiry-appointment-link/index.live.ts` with `handler.mjs` as
the public function entrypoint (JWT verification disabled for this exact
capability endpoint). It uses live-only RPC wrappers that require
private link enabled=true, test_inquiry_id NULL and token.is_test=false.
The submit wrapper shares the appointment advisory lock and locks the
config row before rechecking; staged tokens are denied even if present.
Keep private real link flag disabled while deploying and verifying both
the explicit public live endpoint and `send-inquiry-sms/index.appointment-live.ts`.
Only operator-approved live rollout separately enables the DB flag; no
environment secret setter is required. Existing stage and env-gated
entrypoints are unchanged. The same public rate limits and response
projection apply.
