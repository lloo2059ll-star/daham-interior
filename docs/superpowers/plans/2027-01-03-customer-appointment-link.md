# Customer appointment link Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** A single authorized first-MMS link submits a customer-selected pending consultation hold without exposing ERP records or creating a confirmed booking.

**Architecture:** Hash-only token issuance in authenticated SMS broker claim; a public Edge endpoint accesses three service-role-only SQL capabilities. A private transaction validates slots against durable confirmed appointments, live customer link holds and legacy calendar snapshots; confirmed workflow rechecks conflict before final registration.

**Tech Stack:** PostgreSQL/Supabase RPC, Deno Edge, static HTML/JS, existing Node relay, PGlite and Node test.

**Spec:** docs/security/appointment-link-design.md (approved design plus owner schedule refinements).

## Global Constraints

- Opt-in exact active isolated writer AND SMS sender, new consented homepage inquiry; no automatic/live sends, no production changes.
- Hourly KST 14:00–19:00, today/future; site/office mandatory; site address missing only asks customer, no existing PII on page.
- 72h link, 24h soft hold, 2h spacing when either site/unknown, 1h office/office; general untimed/multi-day blocks entire covered day.
- Staff release soft hold without deleting audit; no native calendar write or guaranteed concurrency with old clients.
- Generic errors, hash-only persistence, no browser storage/referrer/analytics, no raw calendar data, no token log.

## Review Focus

- Two simultaneous customer submissions for same slot serialize; retry exact payload idempotent.
- Legacy all-day/malformed schedule fails closed; finalized appointment recheck shares lock.
- Existing consent/issuer revoked between inspect and submit invalidates token.
- Wrong address/method or time outside exact hourly range rejected server-side.
- Token text length includes exactly 84 bytes; no stored raw URL.

### Task 1: SQL contract
- [x] Write failing PGlite tests for token inspect, slots, submission conflict/idempotence/release and invalid states.
- [x] Implement migration 20270102175000 and run synthetic test.
- [x] Confirm owner/staff release RPC and confirmed-registration trigger guard use same lock.
### Task 2: Public UI and Edge (parallel)
- [x] Add mocked Edge/UI tests first, then static page + service-role-only endpoint, rate limits and fragment scrub.
- [x] Verify correct result shapes and no PII/calendar data returned.
### Task 3: SMS issuance (parallel)
- [x] Add failing broker/reader tests, then versioned opt-in queue/claim contract, token generated in Edge claim only.
- [x] Verify original SMS/MMS unchanged, no raw token in SQL/outbox and correct byte cap.
### Task 4: Staff hold visualization and verification
- [x] Add tests for distinct source/hold/release staff UI.
- [x] Run focused and full tests; document legacy concurrency limits, disabled rollout.
