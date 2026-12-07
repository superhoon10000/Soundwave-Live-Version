import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { readManifest } from './media-manifest.mjs';
import { readMetadata } from '../server/src/media/metadata.js';

const base = new URL(process.env.SOUNDWAVE_URL);
assert.ok(base.protocol === 'https:' || (base.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(base.hostname)));
assert.ok(process.env.DEMO_USERNAME && process.env.DEMO_PASSWORD, 'Missing verification account');
async function request(route, status, options = {}) {
  const response = await fetch(new URL(route, base), { ...options, redirect: 'error', signal: AbortSignal.timeout(30000) });
  assert.equal(response.status, status, `${route}: unexpected status`);
  return response;
}
let auth;
try {
  const login = await (await request('/auth/login', 200, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: process.env.DEMO_USERNAME, password: process.env.DEMO_PASSWORD })
  })).json();
  assert.ok(login.accessToken);
  auth = { Authorization: `Bearer ${login.accessToken}` };
  for (const track of await readManifest()) {
    const metadata = await readMetadata(fileURLToPath(new URL(`../${track.path}`, import.meta.url)));
    const params = new URLSearchParams({ q: metadata.title, type: 'track' });
    const search = await (await request(`/api/search?${params}`, 200)).json();
    const found = search.tracks.filter(item => item.title === metadata.title);
    assert.equal(found.length, 1, `Expected one searchable track: ${metadata.title}`);
    const route = `/api/tracks/${found[0].id}`;
    const ticket = await request(`${route}/media-access`, 204, { method: 'POST', headers: auth });
    const cookie = ticket.headers.get('set-cookie')?.split(';')[0];
    assert.ok(cookie?.startsWith('sw_media='), 'Missing browser media cookie');
    const range = await request(`${route}/stream`, 206, { headers: { Cookie: cookie, Range: 'bytes=0-127' } });
    assert.equal((await range.arrayBuffer()).byteLength, 128);
    const audio = await request(`${route}/stream`, 200, { headers: { Cookie: cookie } });
    assert.equal(createHash('sha256').update(Buffer.from(await audio.arrayBuffer())).digest('hex'), track.sha256, `Stream differs from reviewed MP3: ${track.path}`);
    console.log(`PASS search, authorized stream, seek range and SHA-256: ${metadata.title}`);
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  if (auth) await request('/auth/logout', 204, { method: 'POST', headers: auth });
}
