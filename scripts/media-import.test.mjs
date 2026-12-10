import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import os from 'node:os';
import { validateManifest, verifiedFiles, readManifest } from './media-manifest.mjs';
import { uploadFile } from './upload-media.mjs';

const bytes = Buffer.from('fixture audio');
const entry = { path: 'mediaFiles/Song 1.mp3', sha256: createHash('sha256').update(bytes).digest('hex') };
const manifest = tracks => ({ version: 1, tracks });

test('manifest rejects traversal, other folders, non-MP3s, bad hashes and duplicate paths', () => {
  for (const name of ['../song.mp3', 'mediaFiles/../song.mp3', 'mediaFiles/sub/song.mp3', 'other/song.mp3', 'mediaFiles/song.wav', 'mediaFiles/x\n.mp3']) {
    assert.throws(() => validateManifest(manifest([{ ...entry, path: name }])));
  }
  assert.throws(() => validateManifest(manifest([{ ...entry, sha256: 'bad' }])));
  assert.throws(() => validateManifest(manifest([entry, { ...entry, path: entry.path.toUpperCase() }])));
  assert.throws(() => validateManifest(manifest([])));
  assert.throws(() => validateManifest({ version: 2, tracks: [entry] }));
  assert.deepEqual(validateManifest(manifest([entry])), [entry]);
});

test('verifies source hashes and ignores files outside the reviewed batch', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'soundwave-manifest-test-'));
  try {
    await mkdir(path.join(root, 'mediaFiles'));
    await writeFile(path.join(root, entry.path), bytes);
    await writeFile(path.join(root, 'mediaFiles/unreviewed.mp3'), 'unreviewed');
    const checked = await verifiedFiles(root, [entry]);
    assert.equal(checked.length, 1);
    assert.deepEqual(checked[0].bytes, bytes);
    await writeFile(path.join(root, entry.path), 'changed');
    await assert.rejects(verifiedFiles(root, [entry]), /SHA-256 mismatch/);
    await assert.rejects(verifiedFiles(root, [{ ...entry, path: 'mediaFiles/missing.mp3' }]), /ENOENT/);
  } finally {
    assert.equal(path.dirname(root), path.resolve(os.tmpdir()));
    assert.ok(path.basename(root).startsWith('soundwave-manifest-test-'));
    await rm(root, { recursive: true, force: true });
  }
});

test('upload uses atomic create-only precondition and exact manifest bytes', async () => {
  const result = await uploadFile({ bucket: 'test-bucket', file: { ...entry, bytes }, token: 'test-token', request: async (url, options) => {
    assert.equal(url.origin, 'https://storage.googleapis.com');
    assert.equal(url.searchParams.get('ifGenerationMatch'), '0');
    assert.equal(url.searchParams.get('name'), entry.path);
    assert.equal(options.method, 'POST');
    assert.deepEqual(options.body, bytes);
    return new Response('{}', { status: 200 });
  } });
  assert.equal(result, 'uploaded');
});

test('existing objects are retained for hash verification by the import job', async () => {
  assert.equal(await uploadFile({ bucket: 'test-bucket', file: entry, token: 'test-token', request: async () => new Response('', { status: 412 }) }), 'exists');
});

test('permission and server failures stop uploads without exposing the token', async () => {
  for (const status of [401, 403, 429, 500]) {
    await assert.rejects(uploadFile({ bucket: 'test-bucket', file: entry, token: 'secret-token', request: async () => new Response('private error body', { status }) }), error => {
      assert.match(error.message, new RegExp(`HTTP ${status}`));
      assert.ok(!error.message.includes('secret-token'));
      assert.ok(!error.message.includes('private error body'));
      return true;
    });
  }
});

test('committed manifest has valid paths and hashes', async () => {
  assert.ok((await readManifest()).length > 0);
});

 
// SCRUM-225: additional abuse cases for the reviewed media-import path.

test('manifest rejects a batch exceeding 20 tracks', () => {
  const tracks = Array.from({ length: 21 }, (_, i) => ({
    ...entry,
    path: `mediaFiles/Song ${i}.mp3`
  }));

  assert.equal(
    validateManifest(manifest(tracks.slice(0, 20))).length,
    20
  );

  assert.throws(
    () => validateManifest(manifest(tracks)),
    /1.20 tracks/
  );
});

test('preflight rejects empty, oversized and directory inputs', async (t) => {
  const { truncate } = await import('node:fs/promises');

  const root = await mkdtemp(
    path.join(os.tmpdir(), 'soundwave-upload-abuse-')
  );

  t.after(() => rm(root, {
    recursive: true,
    force: true
  }));

  await mkdir(path.join(root, 'mediaFiles'));
  const source = path.join(root, entry.path);

  // Empty file.
  await writeFile(source, '');

  await assert.rejects(
    verifiedFiles(root, [entry]),
    /Invalid MP3 file size/
  );

  // One byte above the 64 MiB limit.
  await truncate(source, 64 * 1024 * 1024 + 1);

  await assert.rejects(
    verifiedFiles(root, [entry]),
    /Invalid MP3 file size/
  );

  // Directory disguised as an MP3 file.
  await rm(source);
  await mkdir(source);

  await assert.rejects(
    verifiedFiles(root, [entry]),
    /Invalid MP3 file size/
  );
});

test('preflight rejects a symlink escaping the media root', async (t) => {
  const { symlink } = await import('node:fs/promises');

  const parent = await mkdtemp(
    path.join(os.tmpdir(), 'soundwave-upload-link-')
  );

  t.after(() => rm(parent, {
    recursive: true,
    force: true
  }));

  const root = path.join(parent, 'repo');

  await mkdir(path.join(root, 'mediaFiles'), {
    recursive: true
  });

  const outside = path.join(parent, 'outside.mp3');

  await writeFile(outside, bytes);

  try {
    await symlink(
      outside,
      path.join(root, entry.path),
      'file'
    );
  } catch (error) {
    if (
      process.platform === 'win32' &&
      ['EPERM', 'EACCES'].includes(error.code)
    ) {
      t.skip(
        'Windows requires permission to create symbolic links'
      );
      return;
    }

    throw error;
  }

  await assert.rejects(
    verifiedFiles(root, [entry]),
    /Media escaped its root/
  );
});

test('a corrupt second track rejects the entire preflight batch', async (t) => {
  const root = await mkdtemp(
    path.join(os.tmpdir(), 'soundwave-upload-batch-')
  );

  t.after(() => rm(root, {
    recursive: true,
    force: true
  }));

  await mkdir(path.join(root, 'mediaFiles'));

  const second = {
    ...entry,
    path: 'mediaFiles/Song 2.mp3'
  };

  await writeFile(path.join(root, entry.path), bytes);

  await writeFile(
    path.join(root, second.path),
    'corrupt bytes'
  );

  await assert.rejects(
    verifiedFiles(root, [entry, second]),
    /SHA-256 mismatch/
  );
});

test('upload rejects bad requests and oversized payload responses without retry', async () => {
  for (const status of [400, 413]) {
    let calls = 0;

    await assert.rejects(
      uploadFile({
        bucket: 'test-bucket',
        file: { ...entry, bytes },
        token: 'fake-token',

        request: async () => {
          calls++;

          return new Response(
            'private error body',
            { status }
          );
        }
      }),

      error => {
        assert.match(
          error.message,
          new RegExp(`HTTP ${status}`)
        );

        assert.ok(
          !error.message.includes('fake-token')
        );

        assert.ok(
          !error.message.includes('private error body')
        );

        return true;
      }
    );

    assert.equal(calls, 1);
  }
});
