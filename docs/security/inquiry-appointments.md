# Pickle isolated confirmed consultation/measurement registration (draft)

## Current ERP model and why this is separated
The existing inquiry importer creates a consultation with deterministic
`web_<uuid without dashes>`, linked by websiteInquiryId. ERP consult.html
stores the entire consultation array in `sync_data.daham_consult_v1` and
writes snapshots from browser-local storage. Calendar sync similarly writes
the whole `daham_schedule_general_v1` array. consult-schedule-link.js derives
events via consultation status and scheduleReservations. Existing browser
sessions can overwrite a direct SQL JSON update, so this migration does not
write either legacy array or grant access to them.

Instead, the private normalized appointment table is the durable record.
The authenticated staff ERP routes 상담/실측 and 일정관리 show a separate
read-only panel of these appointments (KST, method, site, original consultation
link). It is not a native calendar grid event nor does it automatically advance
the consultation stage or mark a measurement completed. Staff must check this
panel before making a conflicting native calendar booking. An existing native
appointment or exact slot conflict is checked at registration, but concurrent
or stale legacy browser writes cannot be globally prevented without refactoring
all schedule writers. Do not claim full calendar availability guarantees.

## Customer confirmation prerequisite
This repository has outbound SMS/MMS only; no verified inbound customer reply
webhook or trusted reply integration was found. The Pickle reader must NOT
manufacture confirmation from an inquiry note, unverified message or its own
checkbox. Until an independently authenticated inbound integration is built,
an owner/operator with secure DB administration access must independently
verify the actual customer reply (existing inquiry, confirmed date/time and
site vs office) before recording structured evidence. Do not paste actual
phone numbers, reply text or customer identifiers into chat or the repository.
No real evidence/account/data is created in this draft.

The migration creates an empty allowlist for appointment writers separate from
the existing reader and SMS grants. After explicit owner authorization, grant
only the exact verified existing reader UUID (inactive staff profile, no active
membership):
```sql
insert into private.website_inquiry_appointment_writers(profile_id)
values ('<exact verified Pickle Auth UUID>'::uuid);
```
Record independently verified customer confirmation using owner administration,
not reader credentials. Hash the stable trusted-source reply event identifier
(with sender/source namespace), no reply body or phone. Confirm KST timestamp and
actual method; never invent a time or assume agreement:
```sql
insert into private.website_inquiry_appointment_confirmations
(inquiry_id,reader_id,reply_event_hash,confirmed_at,starts_at,method)
values ('<exact inquiry UUID>', '<exact granted reader UUID>',
        '<64 lowercase hex SHA-256 of trusted reply event reference>',
        '<actual verified reply timestamp with timezone>',
        '<customer-confirmed appointment timestamptz, +09:00>',
        '<site or office>');
```
For a site visit, the original inquiry can be reused only if it includes a
meaningful address containing a street/lot number and a meaningful detailed
address. A neighborhood alone is not enough. If missing/ambiguous, verify the
actual customer-confirmed full road/lot address and unit/floor/detail, then
record the evidence with both `confirmed_address` and
`confirmed_address_detail` supplied. Use '해당 없음' for detail only when
customer explicitly confirms a standalone property with no separate unit.
The explicit verified address overrides original data. Office consultations
do not require or store a site address; no reader RPC returns either address.
Only active ERP staff can view the confirmed site address in the collapsed
queue item. The reader sees '현장 실측 주소 확인 대기' until sufficient data exists.

The independent read-only presence RPC
`get_website_inquiry_address_presence(uuid[])` (migration
`20270102174100_inquiry_address_presence.sql`) returns only inquiry ID and
`address_detail_provided`, using the same original-address predicate. It is
authorized by the existing reader grant, independent of appointment-writer
permission. The portal shows 상세주소 제공됨/없음, or 확인 필요 if the flag
cannot be loaded. The first SMS should request address only if the flag is
false and the customer opts for a site visit. Do not infer missing from a
failed RPC. Existing SMS/MMS dispatch is unchanged.

The reader portal displays only its own eligible confirmed reply evidence.
One click registers the exact server-bound confirmation; no free-form date,
time, method, notes, phone, arbitrary ERP edits or global calendar access.
Only future, consented, linked website inquiries with KST time >=14:00
and minute precision are eligible. Wrong inquiry/evidence, revoked writer,
no consent, missing/ambiguous legacy link, existing reservation or occupied
exact slot fail closed. Repeated identical successful registration returns
the same ID. One appointment per inquiry, one per exact start time.
Older superseded confirmations cannot be registered. Evidence remains
owner-controlled; revoke any superseded confirmation via revoked_at before
recording a later customer-confirmed response.

## Pickle-reported pending requests (not verified confirmation)

Migration `20270102174200_inquiry_appointment_requests.sql` adds bounded
entry power without requiring owner DB action for every reply transcription.
The same exact writer allowlist can submit one immutable request per
consented inquiry using `submit_website_inquiry_appointment_request`. Only
structured customer-reported date, KST time (14:00 onward; whole minutes),
method, and optional verified-as-reported site address/detail are accepted.
Date, time and method can individually be missing; at least one must be
known. Explicit customer-reply attestation is required and stored, but is
**not independent evidence**. Do not invent or infer missing values.
For on-site inquiries, the original meaningful detailed address may be reused,
or enter only an explicitly customer-reported full road/lot address and
detail. If unavailable, leave both blank; the request remains pending.
Office requests do not store site addresses. Pickle cannot retrieve actual
address values from this RPC, only the status and address-present flag.

The staff panels display these as **피클 등록 / 고객 회신 기반 요청 · 확정 전**
(separate from verified confirmed appointments and native calendar). Date/time/
method missing are explicitly labeled 미정. Duplicate identical submissions
return the same request ID; changed retries are rejected and require staff
review. Pending entries never reserve a calendar slot, advance ERP status,
create independent evidence, or finalize a consultation. The prior
owner/trusted evidence confirmation path remains unchanged; when registration
is independently confirmed, its request is hidden from the pending staff view
but retained as an audit record. This is the authorized limited writing
workflow while no trusted inbound reply connector is available. No owner
DB action is required per pending entry after the isolated writer grant is
approved and provisioned. Do not present a pending record as a booked event.

## Operational limitations and rollback
No actual live data, customer replies, credentials or provider requests used
in tests. Before deployment, verify actual schema/policies and the exact
account in staging; run isolated synthetic tests. Confirm new reader actions
and staff panels work in an actual browser without granting any other ERP
permissions. Full end-to-end automation requires a trusted inbound reply
source and audited matching logic, not implemented here. Avoid double-booking
until native calendar is fully synchronized with this queue.

Emergency stop: set writer enabled=false for the exact account (or all
writers); revoke the public/private registration and status function EXECUTE
grants from authenticated if required. This does not affect SMS, reader query,
existing ERP, or recorded appointment history. Do not delete or reset an
appointment casually to permit a retry. Cancellation/rescheduling requires a
separate owner-controlled workflow; the reader has no update/delete access.
Keep registered appointment records and disable/review stale confirmations.
