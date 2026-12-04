# Deployment change validation record

Baseline: uploaded Soundwave archive, commit `496154af8ea70c38189cfe4d867e88fed87369ad` (Nov 20 snapshot). No live GitHub or Google Cloud access was used.

## Changes

- New root production Dockerfile packages the frontend, existing backend, SQL migrations and explicit bootstrap script. Runs as the non-root `node` user.
- New optional frontend handler serves the Vite build and known React routes. API/auth/account routes retain backend behavior; missing assets return 404; traversal and symlink escape are rejected. The local developer server remains unchanged unless `FRONTEND_DIST` is set.
- Added a PostgreSQL advisory lock to migration runner, without modifying existing SQL migration files. Configured a bounded production database pool.
- New one-time bootstrap inserts the shared catalog only into an empty catalog, and creates a standard automation account without overwriting existing data. Normal releases never seed.
- CI builds a combined release image, performs isolated container+PostgreSQL HTTP smoke checks, and uploads the exact tested image on main pushes only. Existing CI jobs retained.
- CD checks successful main push provenance and freshness, downloads tested image, publishes its digest, runs migrations, optionally bootstraps, deploys a candidate, verifies it, promotes it, verifies public URL, attempts traffic rollback if public checks fail, and publishes release evidence.
- Uses a read-only private Cloud Storage mount so the existing streaming code and authorization logic are preserved. No Firebase migration or changes to the existing feature scope.

## Checks actually executed in authoring environment

| Check | Result |
|---|---|
| `node --test server/test/production-frontend.test.js` | PASS, 2 tests; includes route, asset, API fallback, traversal and symlink checks |
| Node `--check` on changed/new JS and MJS files | PASS |
| YAML parse of all three GitHub workflows | PASS (syntax only; not GitHub semantic validation) |
| Server npm install offline | BLOCKED: required npm packages are not cached (`xtend`); no dependency installation or full test run verified |
| Docker image build / isolated PostgreSQL smoke | NOT RUN: Docker and PostgreSQL tools unavailable in authoring environment |
| PowerShell execution | NOT RUN: pwsh unavailable in authoring environment |
| Cloud provisioning, WIF, Cloud SQL migrations, Cloud Storage FUSE and deployment | NOT RUN: no cloud project/credentials or live deployment access |

## Important limitations and review points

- This is a proposed capstone release path, not an assertion of production readiness. First live deployment may expose platform/IAM/volume differences and must pass the supplied checks. Google Cloud costs apply.
- The current app has no registration, persistent login after refresh, admin upload, or complete recovery flow. This change does not implement those features. The production audio mount is deliberately read-only. Verify audio licensing and metadata before deployment.
- The runtime and migration job share one PostgreSQL role for initial setup; split database privileges for a more hardened deployment. The GitHub deployer has Cloud Run developer/invoker roles scoped to a dedicated project. Pin third-party GitHub Actions and base image digests if required by team policy. Add rate limiting, monitoring, retention, and security review before opening to broad public use.
- CI local smoke manually supplies Secure media cookie over loopback HTTP to verify the server contract; real HTTPS/browser behavior and audio playback need live testing. Live HTTP smoke does not replace manual browser playback testing.
- Existing seed uses fixture metadata, including an unverified duration. The smoke depends on track 3005 and its licensed fixture; preserve these for automated tests or update the smoke contract consistently.
- Traffic rollback is best-effort, not a schema rollback. A failed candidate may leave successful additive migrations in place. If cancellation or network/IAM failure occurs during traffic change, inspect Cloud Run traffic and restore the previous verified revision manually. Use backward-compatible schema evolution and backups.
- GitHub reruns must rerun all CI jobs because artifact names include run attempt. A stale CI result is rejected rather than deploying an older commit. Protect default branch and workflows. A separate demo account is recommended so the smoke account cannot be renamed or altered accidentally.
- Setup guide creates a fresh cloud database; it does not transfer any existing local user data. For data migration, plan and verify a separate export/import and backup.
