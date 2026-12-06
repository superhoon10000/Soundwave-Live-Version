import { createHash } from 'node:crypto';
import { readFile, realpath, stat } from 'node:fs/promises';
import path from 'node:path';

export function validateManifest(value) {
  if (value?.version !== 1 || !Array.isArray(value.tracks) ||
      value.tracks.length < 1 || value.tracks.length > 20) {
    throw new Error('Expected a version 1 manifest with 1–20 tracks');
  }
  const seen = new Set();
  for (const track of value.tracks) {
    if (typeof track?.path !== 'string' ||
        !/^mediaFiles\/[A-Za-z0-9][A-Za-z0-9 _().-]*\.mp3$/i.test(track.path) ||
        !/^[a-f0-9]{64}$/.test(track.sha256 || '') || seen.has(track.path.toLowerCase())) {
      throw new Error('Manifest contains an invalid or duplicate track');
    }
    seen.add(track.path.toLowerCase());
  }
  return value.tracks;
}

export async function readManifest() {
  return validateManifest(JSON.parse(await readFile(new URL('../database/media-import.json', import.meta.url), 'utf8')));
}

// Check all source bytes before uploads or database writes begin.
export async function verifiedFiles(root, tracks) {
  const canonical = await realpath(root);
  const result = [];
  for (const track of tracks) {
    const source = await realpath(path.join(canonical, track.path));
    const relative = path.relative(canonical, source);
    if (relative.startsWith('..') || path.isAbsolute(relative)) throw new Error('Media escaped its root');
    const info = await stat(source);
    if (!info.isFile() || info.size < 1 || info.size > 64 * 1024 * 1024) {
      throw new Error(`Invalid MP3 file size: ${track.path}`);
    }
    const bytes = await readFile(source);
    if (createHash('sha256').update(bytes).digest('hex') !== track.sha256) {
      throw new Error(`SHA-256 mismatch: ${track.path}; existing cloud files will not be overwritten`);
    }
    result.push({ ...track, bytes });
  }
  return result;
}
