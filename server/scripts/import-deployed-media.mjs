// Explicit batch job. Never runs during server startup or normal deployment.
import pg from 'pg';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { readManifest, verifiedFiles } from '../../scripts/media-manifest.mjs';
import { importMp3Directory } from '../../database/lib/media-importer.js';
import { readMetadata } from '../src/media/metadata.js';

const database = new pg.Client();
let temporaryRoot;
try {
  if (!process.env.MEDIA_ROOT) throw new Error('MEDIA_ROOT is required');
  const files = await verifiedFiles(process.env.MEDIA_ROOT, await readManifest());
  // Isolate the manifest batch; unrelated bucket files must never be imported.
  temporaryRoot = await mkdtemp(path.join(os.tmpdir(), 'soundwave-media-import-'));
  await mkdir(path.join(temporaryRoot, 'mediaFiles'));
  for (const file of files) {
    await writeFile(path.join(temporaryRoot, file.path), file.bytes);
    const metadata = await readMetadata(path.join(temporaryRoot, file.path));
    if (!Number.isFinite(metadata.duration) || metadata.duration <= 0) throw new Error(`Invalid MP3: ${file.path}`);
  }
  await database.connect();
  // Serializes manual cloud import jobs. Existing local CLI remains unchanged.
  await database.query('SELECT pg_advisory_lock(49106, 2)');
  const summary = await importMp3Directory({
    sourceDir: path.join(temporaryRoot, 'mediaFiles'), mediaRoot: temporaryRoot,
    database, metadataReader: readMetadata
  });
  for (const result of summary.results) console.log(JSON.stringify(result));
  if (summary.failed) throw new Error(`${summary.failed} tracks failed; rerun safely after fixing the cause`);
  // Require exactly one catalog entry per manifest path, including on reruns.
  for (const file of files) {
    const { rows } = await database.query('SELECT id, title FROM tracks WHERE media_path = $1', [file.path]);
    if (rows.length !== 1) throw new Error(`Expected one catalog track for ${file.path}; found ${rows.length}`);
    console.log(`Verified track ${rows[0].id}: ${rows[0].title}`);
  }
  console.log(`Import complete: ${summary.imported} added, ${summary.skipped} existing`);
} catch (error) {
  console.error(`Media import failed: ${error.message}`);
  process.exitCode = 1;
} finally {
  await database.end(); // Releases the session lock even after failure.
  if (temporaryRoot) {
    if (path.dirname(temporaryRoot) !== path.resolve(os.tmpdir()) || !path.basename(temporaryRoot).startsWith('soundwave-media-import-')) {
      throw new Error('Refusing cleanup outside the generated temporary directory');
    }
    await rm(temporaryRoot, { recursive: true, force: true });
  }
}
