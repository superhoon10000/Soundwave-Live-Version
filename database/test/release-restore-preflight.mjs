// Database-only release rehearsal. Never accepts a database URL, external host,
// existing container, or external dump. Requires local Docker and npm ci in database/.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readdir, readFile, writeFile, copyFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import pg from 'pg';
import { createPlaybackEventsRepository } from '../../server/src/data/playback-events.repository.js';

const dbDir = fileURLToPath(new URL('../', import.meta.url));
const root = path.resolve(dbDir, '..');
const runId = randomUUID();
const container = `sw-db-rehearsal-${runId}`;
const out = path.join(root, 'artifacts', 'db-release', runId);
const source = 'soundwave_release_source_test';
const restored = 'soundwave_release_restored_test';
const user = 'soundwave_rehearsal';
const password = `disposable-${runId}`;
const deferred = '20261209_bryan_001_user_avatars.sql';
const fixture = path.join(dbDir, 'test', 'fixtures', 'release-restore-fixture.sql');
const seed = path.join(dbDir, 'seeds', '20260915_ayu_catalog_seed.sql');
const report = { runId, startedAt: new Date().toISOString(), status: 'FAIL', statisticsStatus: 'BLOCKED: no implemented Sprint 6 aggregate query in supplied revision', limitations: ['Synthetic small fixture; no production recovery, media files, roles, or runtime validation.', 'Restore duration measures pg_restore only, excluding container startup and migrations.', 'Baseline is a deliberate subset of current migration files, not a historical production snapshot.'] };
const log = [];
let staging, created = false, port;
const sha = value => createHash('sha256').update(value).digest('hex');
// Never forward inherited PG configuration or cloud credentials to the migration runner.
const safeEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => /^(PATH|SYSTEMROOT|WINDIR|TEMP|TMP|TMPDIR|HOME|USERPROFILE|LANG|LC_ALL)$/i.test(key)));
const envFor = database => ({ ...safeEnv, PGHOST: '127.0.0.1', PGPORT: String(port), PGUSER: user, PGPASSWORD: password, PGDATABASE: database, PGTZ: 'UTC' });
function run(command, args, options = {}) {
  log.push(`${command} ${JSON.stringify(args).replaceAll(password, '[disposable-password]')}`);
  try {
    const output = execFileSync(command, args, { cwd: root, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024, ...options });
    if (output) log.push(output.trim());
    return output ?? '';
  } catch (error) {
    log.push(String(error.stdout ?? ''), String(error.stderr ?? ''), String(error.message));
    throw error;
  }
}
const docker = (...args) => run('docker', args);
const psqlFile = (database, file) => {
  docker('cp', file, `${container}:/tmp/rehearsal.sql`);
  docker('exec', container, 'psql', '-X', '-v', 'ON_ERROR_STOP=1', '-U', user, '-d', database, '-f', '/tmp/rehearsal.sql');
};
function migrate(script, database, expectedApply, expectedSkip) {
  log.push(`Migration target: ${database} (isolated loopback port ${port})`);
  const output = run(process.execPath, [script], { env: envFor(database) });
  const actions = prefix => output.split(/\r?\n/).filter(line => line.startsWith(`${prefix} `)).map(line => line.slice(prefix.length + 1)).sort();
  assert.deepEqual(actions('apply'), [...expectedApply].sort());
  assert.deepEqual(actions('skip'), [...expectedSkip].sort());
  return { applied: actions('apply'), skipped: actions('skip') };
}
async function withDb(database, fn) {
  // Explicit client configuration; never use a developer's .env file.
  const client = new pg.Client({ host: '127.0.0.1', port, user, password, database, ssl: false, options: '-c timezone=UTC -c datestyle=ISO,YMD', connectionTimeoutMillis: 5000 });
  await client.connect();
  try {
    assert.equal((await client.query('SELECT current_database() AS name')).rows[0].name, database);
    return await fn(client);
  } finally { await client.end(); }
}
const ident = value => '"' + value.replaceAll('"', '""') + '"';
async function snapshot(database) {
  log.push(`Snapshot ${database}: all public tables, primary keys, canonical JSONB rows sorted in C collation, SHA-256`);
  return withDb(database, async client => {
    const { rows: tables } = await client.query("SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename COLLATE \"C\"");
    const result = {};
    for (const { tablename } of tables) {
      const relation = `public.${ident(tablename)}`;
      const { rows: keys } = await client.query(`SELECT a.attname FROM pg_index i CROSS JOIN LATERAL unnest(i.indkey) WITH ORDINALITY k(attnum, ord) JOIN pg_attribute a ON a.attrelid=i.indrelid AND a.attnum=k.attnum WHERE i.indrelid=$1::regclass AND i.indisprimary ORDER BY k.ord`, [relation]);
      const pk = keys.map(k => k.attname);
      assert.ok(pk.length, `Missing primary key: ${tablename}`);
      const { rows } = await client.query(`SELECT to_jsonb(t)::text AS row_json, jsonb_build_array(${pk.map(ident).join(',')})::text AS record_id FROM ${relation} t ORDER BY (to_jsonb(t)::text) COLLATE "C"`);
      result[tablename] = { count: rows.length, primaryKey: pk, ids: rows.map(r => r.record_id).sort(), sha256: sha(JSON.stringify(rows.map(r => r.row_json))) };
    }
    return result;
  });
}
async function history(database) {
  log.push(`Query ${database}: createPlaybackEventsRepository.listForPrincipal for synthetic users; diagnostic aggregate by track`);
  return withDb(database, async client => {
    const repo = createPlaybackEventsRepository(client);
    const a = await repo.listForPrincipal('9900601');
    const b = await repo.listForPrincipal('9900602');
    assert.deepEqual(a.map(e => e.id), ['9900703', '9900702', '9900701']);
    assert.deepEqual(b.map(e => e.id), ['9900704']);
    assert.deepEqual(a.map(e => e.trackId), ['3002', '3001', '3001']);
    // Diagnostic aggregate, NOT a claimed application statistics feature.
    const { rows } = await client.query("SELECT track_id::text, count(*)::int AS plays FROM playback_events WHERE user_id=$1 AND event_type='play' GROUP BY track_id ORDER BY count(*) DESC, track_id", ['9900601']);
    assert.deepEqual(rows, [{ track_id: '3001', plays: 2 }, { track_id: '3002', plays: 1 }]);
    return { implementedHistory: { a, b }, diagnosticAggregate: rows };
  });
}
await mkdir(out, { recursive: true });
try {
  const files = (await readdir(path.join(dbDir, 'migrations'))).filter(f => f.endsWith('.sql')).sort();
  assert.ok(files.includes(deferred), 'Review fixture baseline: deferred migration missing');
  // This explicit fixture baseline uses all current migrations except avatars.
  // Future migration files are pending; the preservation assertions fail if
  // a schema change requires an updated fixture/projection.
  const baseline = ['20260915_ayu_001_catalog_core.sql','20260916_ayu_002_auth_users.sql','20260924_edg_001_user_preferences.sql','20260927_cmg_001_catalog_search_support.sql','20261008_cmg_001_revoked_access_tokens.sql','20261011_ayu_003_user_favorites.sql','20261029_mchoi_001_playback_events.sql','trackMediaPath.sql'];
  assert.ok(baseline.every(f => files.includes(f)), 'Baseline migration missing');
  const pending = files.filter(f => !baseline.includes(f));
  report.provenance = { baseline, pending, migrationSha256: Object.fromEntries(await Promise.all(files.map(async f => [f, sha(await readFile(path.join(dbDir, 'migrations', f)))]))), seedSha256: sha(await readFile(seed)), fixtureSha256: sha(await readFile(fixture)) };
  try { report.provenance.commit = run('git', ['rev-parse', 'HEAD']).trim(); } catch { report.provenance.commit = 'unavailable (source archive); file hashes recorded'; }
  // A private ephemeral PostgreSQL instance, never the application's container.
  docker('run', '-d', '--name', container, '--label', `soundwave.rehearsal=${runId}`, '-e', `POSTGRES_USER=${user}`, '-e', `POSTGRES_PASSWORD=${password}`, '-e', `POSTGRES_DB=${source}`, '-p', '127.0.0.1::5432', 'postgres:16');
  created = true;
  for (let i=0; i<60; i++) {
    try { docker('exec', container, 'pg_isready', '-h', '127.0.0.1', '-U', user, '-d', source); break; }
    catch { if (i===59) throw new Error('PostgreSQL readiness timeout'); await sleep(1000); }
  }
  const binding = docker('port', container, '5432/tcp').trim();
  assert.match(binding, /^127\.0\.0\.1:\d+$/);
  port = Number(binding.split(':')[1]);
  report.postgresVersion = await withDb(source, async c => (await c.query('SHOW server_version')).rows[0].server_version);
  // Use the established runner with a temporary migration subset; originals untouched.
  staging = await mkdtemp(path.join(dbDir, '.release-baseline-'));
  await mkdir(path.join(staging, 'migrations'));
  await copyFile(path.join(dbDir, 'migrate.js'), path.join(staging, 'migrate.js'));
  for (const file of baseline) await copyFile(path.join(dbDir, 'migrations', file), path.join(staging, 'migrations', file));
  report.baselineMigration = migrate(path.join(staging, 'migrate.js'), source, baseline, []);
  run(process.execPath, [path.join(dbDir, 'seed.js')], { env: envFor(source) });
  psqlFile(source, fixture);
  report.before = await snapshot(source);
  assert.deepEqual(Object.fromEntries(['artists','albums','tracks','users','favorites','playback_events'].map(k => [k, report.before[k].count])), { artists:3, albums:3, tracks:5, users:2, favorites:3, playback_events:4 });
  assert.deepEqual(report.before.users.ids, ['[9900601]', '[9900602]']);
  const sourceHistory = await history(source);
  docker('exec', container, 'pg_dump', '-U', user, '-d', source, '--format=custom', '--no-owner', '--no-acl', '--file=/tmp/source.dump');
  const dump = path.join(out, 'sanitized-source.dump');
  docker('cp', `${container}:/tmp/source.dump`, dump);
  report.backupSha256 = sha(await readFile(dump));
  docker('exec', container, 'createdb', '-U', user, restored);
  docker('cp', dump, `${container}:/tmp/restore.dump`);
  const start = performance.now();
  docker('exec', container, 'pg_restore', '-U', user, '-d', restored, '--no-owner', '--no-acl', '--exit-on-error', '--single-transaction', '/tmp/restore.dump');
  report.restoreDurationMs = Math.round(performance.now() - start);
  report.afterRestore = await snapshot(restored);
  assert.deepEqual(report.afterRestore, report.before, 'Restored counts, keys or checksums differ');
  assert.deepEqual(await history(restored), sourceHistory);
  report.forwardMigration = migrate(path.join(dbDir, 'migrate.js'), restored, pending, baseline);
  report.afterMigration = await snapshot(restored);
  // This baseline expects additive changes; preserve every original data table exactly.
  for (const [name, value] of Object.entries(report.before)) if (name !== 'schema_migrations') assert.deepEqual(report.afterMigration[name], value, `Migration changed ${name}`);
  assert.equal(report.afterMigration.schema_migrations.count, files.length);
  assert.equal(report.afterMigration.user_avatars.count, 0);
  report.rerun = migrate(path.join(dbDir, 'migrate.js'), restored, [], files);
  assert.deepEqual(await snapshot(restored), report.afterMigration, 'Migration rerun modified data or ledger');
  report.query = await history(restored);
  assert.deepEqual(report.query, sourceHistory);
  report.status = 'PASS: database backup/restore and migration preflight';
} catch (error) {
  report.error = String(error.stack ?? error);
  process.exitCode = 1;
} finally {
  if (staging) await rm(staging, { recursive: true, force: true });
  if (created) {
    try { docker('rm', '-f', '-v', container); }
    catch (error) { report.cleanupError = String(error.message); report.status = 'FAIL: cleanup'; process.exitCode = 1; }
  }
  report.finishedAt = new Date().toISOString();
  await writeFile(path.join(out, 'verification.json'), JSON.stringify(report, null, 2) + '\n');
  await writeFile(path.join(out, 'commands.txt'), log.join('\n') + '\n');
  console.log(report.status, '\n', report.statisticsStatus, '\nEvidence:', out);
  if (report.error) console.error(report.error);
}
