# SCRUM-354 / AY-R4 - Catalog error logging remediation

## Scope and proposed logging policy

AY-R4 reports raw exceptions in console logs during simulated catalog failures, not a confirmed external disclosure. The HTTP error responses were already sanitized. The source archive supplied for this work identifies baseline `14fac0fa1ba41b88bca63f9ffc70f7092481e583` (archive comment). This is the inherited baseline, not a new commit SHA.

Proposed policy for this change: emit one fixed, operation-specific error message at error severity in every environment for the catalog, library, search, and shared request-authorization failure paths. Do not log raw exception objects, messages, stacks, causes, SQL diagnostics, request data, credentials, identifiers, tokens, or filesystem paths on these paths. No production debug bypass is introduced. Authorized developers can identify the failed operation from its label, reproduce with synthetic fixtures, and inspect the exception in an isolated debugger with approved access. Do not enable raw error logging on a shared deployment. Team approval of this policy and confirmation of actual access remain required.

## Source and execution path

- `server/src/server.js` wires the PostgreSQL repository, catalog service and handler into `createApp` in `server/src/app.js`.
- `server/src/data/catalog.repository.js` / `favorites.repository.js` query PostgreSQL; `server/src/catalog/catalog.service.js` maps results; failures propagate to `server/src/catalog/catalog.handler.js`. Eleven catch sites previously logged the raw exception, including the track, artist and album list/detail routes and library reads/mutations/configuration failures.
- `server/src/search/search.handler.js` had the same issue on catalog discovery. `server/src/auth/request-authorization.js` had the same issue on the shared revocation-aware gate used by protected library requests. Both now emit a fixed message; HTTP behavior remains unchanged.
- This is not a whole-application logging audit. Raw exception logging in unrelated playback, media, logout and maintenance paths remains outside this change and should be tracked separately if the team requires application-wide coverage.

## Log destinations and access verification

| Destination | Repository evidence | What an authorized team member must verify |
| --- | --- | --- |
| Local Node stderr | `console.error` writes to stderr | Who can access terminal output, redirected files and shared development machines; retention/deletion rules. |
| Docker/Compose | `docs/self-host-setup.md` documents `docker compose logs server` | Approved Docker host/daemon users, log driver, file access and rotation. |
| GitHub Actions | `.github/workflows/ci.yml` Server Tests captures stdout/stderr in `artifacts/ci/server-console.txt`, prints it to the job log, and uploads derived reports with 30-day retention | Actual new repository visibility, workflow log access and retention, artifact access and any additional forwarding. Report retention is not necessarily job-log retention. |
| Cloud Run | `docs/cloud-deployment-guide.md` documents `gcloud run services logs read` | Actual project IAM/log viewer permissions, log routing, sinks, buckets, retention and any public exposure. No live cloud access was provided. |

Record the approved audience and retention for the selected deployment in Jira. Use authorized accounts only. Do not attach raw configuration, access tokens, personal data or unredacted production logs. The archive establishes destinations and commands, not actual access permissions. No confirmed credential exposure or external access is claimed.

## Automated regression and dry-run

From the repository root, with Node.js 20 or newer:

```sh
node server/manual-checks/scrum354-catalog-logging.check.mjs
node --test server/test/catalog-error-logging.test.js
```

The dry-run starts a loopback HTTP server using the actual repository/service/handler chain and a synthetic database double, injects a fault, then restores the fixture. It does not use the complete application entry point or a real database. The test file exercises 15 scenarios via real HTTP requests to the isolated handlers, checks all logging arguments, preserves 500/503 responses and fail-closed authorization, and confirms read-only queries and the public track/media-reference contract. The existing Server Tests CI job discovers the new `.test.js` file via `npm test` automatically; no workflow change is necessary.

To reproduce the BEFORE demonstration, copy only the new manual-check script into `server/manual-checks/` in a separate untouched baseline checkout. Run the same command there. Never revert or alter the shared release branch for a demo. All diagnostic markers are synthetic.

### Executed local evidence

Execution: December 5, 2026 PST (December 6, 2026 03:00 UTC), Node.js v22.16.0. Baseline from supplied ZIP; patched working tree not committed. Actual output excerpts:

**Before**

```text
SCRUM-354 isolated catalog dry-run (synthetic fixture only)
1. Inject a repository failure. Observe application stderr:
Catalog request failed: Error: SYNTHETIC diagnostic
    at /synthetic/private/catalog.js:42:1
HTTP 500: {"error":"catalog_unavailable"}
2. Restore the fixture. Observe successful catalog response:
HTTP 200: [{"id":3001,"title":"Fixture Track One","durationMs":180000,"album":{"id":2001,"title":"Fixture Album Alpha"},"artist":{"id":1001,"name":"Fixture Artist One"}}]
PASS: sanitized HTTP error and unchanged catalog contract; compare stderr visually or run automated logging tests.
```

**After**

```text
SCRUM-354 isolated catalog dry-run (synthetic fixture only)
1. Inject a repository failure. Observe application stderr:
Catalog track list request failed
HTTP 500: {"error":"catalog_unavailable"}
2. Restore the fixture. Observe successful catalog response:
HTTP 200: [{"id":3001,"title":"Fixture Track One","durationMs":180000,"album":{"id":2001,"title":"Fixture Album Alpha"},"artist":{"id":1001,"name":"Fixture Artist One"}}]
PASS: sanitized HTTP error and unchanged catalog contract; compare stderr visually or run automated logging tests.
```

The new regression suite was run before applying the fix (1 pass / 14 fail, all 14 due to unsanitized logging arguments) and again after (15 pass / 0 fail). The existing related tests and the new suite were run together: 74 pass / 0 fail. Reproduce that run from `server/`:

```sh
node --test test/catalog-error-logging.test.js test/catalog-media-contract.test.js test/catalog-repository.test.js test/catalog-albums.repository.test.js test/catalog-albums.service.test.js test/catalog-artists.repository.test.js test/catalog-artists.service.test.js test/catalog-favorites.repository.test.js test/catalog-favorites.service.test.js test/favorites.repository.test.js test/search.repository.test.js test/search.service.test.js test/authorization.test.js
```

Full server `npm test` was attempted: 128 passing and 26 failed test-file loads due to missing dependencies (`argon2`, `jsonwebtoken`, `music-metadata`). `npm ci` could not retrieve dependencies in the execution environment. No full-suite, GitHub Actions or release-candidate pass is claimed. On an internet-connected development machine, run `npm ci` and `npm test` in `server/`, then allow the complete new-repository CI workflow to run on the PR.

### Closure checklist (owner to complete)

- [x] Identify source and reproduce in an isolated environment.
- [x] Implement scoped technical remediation and regression tests; verify sanitized HTTP/log output and selected catalog/media contract checks in isolation.
- [ ] Confirm actual log access, retention and approved diagnostic policy with team/authorized administrator.
- [ ] Re-run full suite with dependencies; verify actual application/release candidate and record exact new commit SHA.
- [ ] Obtain peer review, passing GitHub Actions checks, merged technical PR in the inherited project's new repository and final Jira disposition.
- [ ] Record personal dry-run screenshots or video (before/after terminal output, regression test summary, and optionally normal catalog browser behavior); attach dated evidence and identify the demonstrated revision. This document contains executed text output, not screenshots or video.

Proposed disposition: remediation implemented in working tree; verification/approval and Jira closure pending. Do not mark AY-R4 closed solely because the isolated tests pass.