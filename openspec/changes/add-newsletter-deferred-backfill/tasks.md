## 1. Request Policy And Collection

- [x] 1.1 Persist server-owned request id, source, notice version, retention snapshot, absolute expiry and initial-delivery evidence without backfilling legacy eligibility
- [x] 1.2 Separate collection and email controls so valid deferred requests persist without credentials, jobs, quota or provider calls
- [x] 1.3 Cover 30–365 day policy, repeated request, first-acceptance shortening, unsubscribe re-request and expiry cleanup boundaries

## 2. Durable Delivery And Recovery

- [x] 2.1 Persist subscriber mutations and required service-email jobs atomically with stable idempotency keys
- [x] 2.2 Implement the single leased dispatcher with UTC day/month quota, provider pacing, timeout and immediate-work priority
- [x] 2.3 Implement bounded retry, Retry-After, configuration pause, UNKNOWN preservation and reviewed closure using the original key and payload
- [x] 2.4 Coordinate email shutdown, in-flight delivery, subscriber mutation and retention without extending request deadlines

## 3. Readiness, Preview And Batch Control

- [x] 3.1 Add ADMIN-only configure/send permissions, local budget settings and fixed-recipient tests bound to the current configuration fingerprint
- [x] 3.2 Add server-owned preview snapshots with six aggregate categories, 24-hour eligibility, UTC budget and minimum-quota-day estimates
- [x] 3.3 Add idempotent batch start, pause, resume and cancel with start-time eligibility rechecks and aggregate-only progress
- [x] 3.4 Reuse the delivery dispatcher for batch jobs, enforce the backfill day limit and keep online service mail ahead of backfill
- [x] 3.5 Remove preview recipient references after start and preserve only aggregate progress after subscriber and job retention

## 4. Administration And Verification

- [x] 4.1 Add no-store, same-origin admin APIs and UI for readiness, preview, progress, control and per-job safe review
- [x] 4.2 Verify database races for concurrent start, reader re-request, overlapping Cron, two remaining slots, control/cleanup locks and pre-HTTP expiry
- [x] 4.3 Verify the controlled end-to-end flow from deferred collection through test, preview, batch delivery, explicit confirmation and unsubscribe
- [x] 4.4 Verify the no-email environment, provider failures, retry limits, RBAC, privacy-safe responses and maintenance isolation

## 5. Documentation And Release Preparation

- [x] 5.1 Update ADR, API and lifecycle Runbook with the delivered persistence, readiness, preview, batch, retry and retention contracts
- [x] 5.2 Update the setup wizard and contract tests for monitored test mail, runtime secrets and preparation-only output
- [x] 5.3 Record immutable image, Compose, encrypted backup/restore, legacy migration, scheduler and forward-fix cutover checks
- [x] 5.4 Mark historical production observations and external DNS, restore, real-email and production activation checks as unverified until authorized execution
