# Website inquiry SMS Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Prepare a disabled, duplicate-safe transactional SMS receipt for new web inquiries.
**Architecture:** Private queue and service-role-only claim/finalize RPCs; Edge worker sends a fixed owner-approved message through SOLAPI. Existing alert remains unchanged.
**Tech Stack:** PostgreSQL, Supabase Edge Functions, Node test runner, PGlite synthetic DB.
**Spec:** docs/superpowers/specs/2027-01-03-website-inquiry-sms-design.md

## Global Constraints
- No live sends or production deployment, no actual customer data used for tests; no contact exposure or permission change to reader.
- Off by default, after 2027-01-04 KST only, only homepage, no backfill, 30-minute expiry and 20/day attempt cap.
- No retry after ambiguous outcome; log only safe codes/provider message id.

## Tasks
- [ ] Add failing synthetic SQL tests for off, eligibility, ACLs, canonical recipient, one claim and repeat protection; implement private outbox and RPCs and run synthetic tests.
- [ ] Add failing Node tests for body, HMAC, provider acceptance vs failure and uncertainty; implement provider module and Edge worker with a server-only configuration gate.
- [ ] Document cron and owner activation steps; run all repository tests, compare baseline failures and review diff. No live requests.
