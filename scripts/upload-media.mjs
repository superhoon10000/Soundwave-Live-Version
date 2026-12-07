import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readManifest, verifiedFiles } from './media-manifest.mjs';

export async function uploadFile({ bucket, file, token, request = fetch }) {
  const url = new URL(`https://storage.googleapis.com/upload/storage/v1/b/${encodeURIComponent(bucket)}/o`);
  url.searchParams.set('uploadType', 'media');
  url.searchParams.set('name', file.path);
  // Atomic create only: never replace an existing object, even on a retry.
  url.searchParams.set('ifGenerationMatch', '0');
  const response = await request(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'audio/mpeg' },
    body: file.bytes,
    signal: AbortSignal.timeout(120000)
  });
  if (response.status === 412) return 'exists'; // Import job must still verify its hash.
  if (!response.ok) throw new Error(`Upload failed for ${file.path}: HTTP ${response.status}`);
  await response.arrayBuffer();
  return 'uploaded';
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const files = await verifiedFiles(fileURLToPath(new URL('../', import.meta.url)), await readManifest());
    if (process.argv.includes('--check')) {
      console.log(`Validated ${files.length} MP3 files and SHA-256 hashes`);
    } else {
      const bucket = process.env.MEDIA_BUCKET;
      if (!bucket || !/^[a-z0-9][a-z0-9._-]+$/.test(bucket)) throw new Error('Invalid MEDIA_BUCKET');
      const token = execFileSync('gcloud', ['auth', 'print-access-token'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
      if (!token) throw new Error('Cloud authentication returned no token');
      for (const file of files) console.log(`${await uploadFile({ bucket, file, token })}: ${file.path}`);
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
