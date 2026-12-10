# Sprint 6 database-only release preflight

Owner: Allison Yu (Jira task: CI/CD: Verify release migration preflight and database-only backup/restore).

## Scope and baseline

This rehearsal creates a new disposable PostgreSQL 16 container, with two separate databases on the same isolated server. It does not load `.env`, use production data, start the application, deploy an image, restore a volume, or downgrade a database. No database name, host, external dump or existing container can be supplied to the script. Run with a trusted local Docker engine; the script binds the randomly allocated port to loopback only.

The source is a synthetic schema revision: the eight current migration files excluding `20261209_bryan_001_user_avatars.sql`. This is an intentional fixture baseline, not a claim to reproduce an actual historical commit. A temporary copy of the existing migration runner applies the baseline subset, including `trackMediaPath.sql`. The original migration files and runner remain unchanged. The repository catalog seed and `test/fixtures/release-restore-fixture.sql` supply catalog, two non-login synthetic users, preferences, Favorites and four playback events. No production export is used. The script records the source commit when available, exact migration list and SHA-256 of migration and fixture files.

The current repository has `createPlaybackEventsRepository.listForPrincipal`, but no implemented Sprint 6 aggregate statistics query was found. The rehearsal tests that existing history query and a diagnostic play-count aggregate (expected 2 plays for track 3001 and 1 for track 3002 for user A). The aggregate is only a test oracle; it does not implement or verify an application statistics feature. `statisticsStatus` remains BLOCKED until the actual statistics query is merged and exercised. Do not close this acceptance criterion based on the diagnostic query.

## Execute (PowerShell, repository root)

Prerequisites: Node.js 20 or newer, npm, running local Docker Desktop or Docker Engine, access to the PostgreSQL 16 image. No production credentials or `.env` files are needed.

```powershell
docker info
if ($LASTEXITCODE -ne 0) { throw 'Start local Docker first' }
npm ci --prefix database
if ($LASTEXITCODE -ne 0) { throw 'Database dependency install failed' }
node database/test/release-restore-preflight.mjs
if ($LASTEXITCODE -ne 0) { throw 'Database preflight failed; inspect evidence' }
```

The script creates a randomly named container and removes only that container and its anonymous volumes. Local evidence remains. If interrupted before cleanup, inspect `docker ps -a --filter label=soundwave.rehearsal` and remove only the exact rehearsal container after checking its label. Do not run broad Docker cleanup commands.

## Exact database command sequence

The automated command log records the actual container name, paths and commands, with the random disposable password masked. Equivalent PostgreSQL utility invocations inside that container are:

```powershell
# $Container is the run-specific disposable container name from commands.txt.
$Source = 'soundwave_release_source_test'
$Restored = 'soundwave_release_restored_test'
$User = 'soundwave_rehearsal'
docker exec $Container pg_dump -U $User -d $Source --format=custom --no-owner --no-acl --file=/tmp/source.dump
docker cp "${Container}:/tmp/source.dump" .\sanitized-source.dump
docker exec $Container createdb -U $User $Restored
docker cp .\sanitized-source.dump "${Container}:/tmp/restore.dump"
docker exec $Container pg_restore -U $User -d $Restored --no-owner --no-acl --exit-on-error --single-transaction /tmp/restore.dump
```

These are explanatory equivalents; use the automated script rather than rerunning individual commands against a completed rehearsal. It times the restore operation, asserts matching snapshots, then executes the original `node database/migrate.js` twice with explicit isolated connection variables. The first run must apply only pending migrations; the second must skip every migration. The script verifies all original public data tables remain unchanged after the additive upgrade, checks the new avatar table exists and is empty, and asserts the full migration ledger and table snapshots do not change on rerun. It invokes the actual playback history repository for two synthetic users before/after restore and after migration. The diagnostic query is:

```sql
SELECT track_id::text, count(*)::int AS plays
FROM playback_events
WHERE user_id = 9900601 AND event_type = 'play'
GROUP BY track_id ORDER BY count(*) DESC, track_id;
```

The snapshots dynamically enumerate every public table, select primary key columns, and sort canonical JSONB row representations in C collation. SHA-256 is calculated over that ordered row list. Counts, identifiers and checksums must match exactly across backup/restore. Migration-ledger timestamps may differ across separate rehearsals; compare snapshots within the same run, not archive hashes across runs. This is a small logical-data rehearsal, not a full disaster recovery or performance benchmark. A future migration that intentionally changes existing row shapes/data requires review of the preservation assertions, rather than disabling them.

## Evidence and CI handoff

```powershell
$Run = Get-ChildItem .\artifacts\db-release -Directory | Sort-Object LastWriteTime -Descending | Select-Object -First 1
Get-Content (Join-Path $Run.FullName 'verification.json')
Get-Content (Join-Path $Run.FullName 'commands.txt')
Get-FileHash (Join-Path $Run.FullName 'sanitized-source.dump') -Algorithm SHA256
```

Expected source counts (not execution results): artists 3, albums 3, tracks 5, users 2, favorites 3, playback_events 4; other public tables and migration ledger are also inventoried. `verification.json` records actual counts/IDs/checksums, backup hash, restore duration, apply/skip results, history and diagnostic aggregate, status and limitations. `commands.txt` records utility invocations and verification phases. Generated evidence is under ignored `artifacts/`; the synthetic dump stays local. Do not commit generated dumps or logs.

The existing Soundwave CI Database Tests job includes the preflight as an additional step, followed by an evidence upload (even on failure). The existing historical forward-migration test and production image/CD jobs remain unchanged. The workflow artifact name includes run ID, attempt and commit SHA. CD already requires successful Soundwave CI on main; no separate deployment workflow or production credentials are introduced. Konner can consume the artifact and confirm the statistics limitation independently.

Before marking Jira done: run this against the final reviewed revision, attach actual verification.json and commands.txt, link the CI run and peer-reviewed PR, and replace the statistics BLOCKED result with a successful check of the actual implemented statistics query after that dependency is available. A passing database rehearsal is not by itself a completed Jira ticket. No live results, review or Jira attachments are claimed by the source patch.
