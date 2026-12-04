import assert from 'node:assert/strict';
const base = new URL(process.env.SOUNDWAVE_URL);
assert.ok(base.protocol === 'https:' || (base.protocol === 'http:' && ['localhost','127.0.0.1'].includes(base.hostname)), 'HTTPS required except local CI');
const { EXPECTED_SHA, DEMO_USERNAME, DEMO_PASSWORD } = process.env;
assert.ok(EXPECTED_SHA && DEMO_USERNAME && DEMO_PASSWORD, 'Missing smoke configuration');
async function request(route, status, options = {}) {
  const response = await fetch(new URL(route, base), { ...options, redirect: 'error', signal: AbortSignal.timeout(30000) });
  assert.equal(response.status, status, `${route}: unexpected status`);
  console.log(`PASS ${options.method || 'GET'} ${route} (${status})`);
  return response;
}
await request('/health', 200);
const page = await request('/search', 200);
assert.match(page.headers.get('content-type'), /text\/html/);
const html = await page.text();
const asset = html.match(/src="(\/assets\/[^" ]+\.js)"/);
assert.ok(asset, 'Missing production JavaScript asset');
await request(asset[1], 200);
const release = await (await request('/release.json', 200)).json();
assert.equal(release.commitSha, EXPECTED_SHA, 'Wrong deployed commit');
await request('/api/not-a-real-route', 404);
await request('/auth/me', 401);
await request('/api/tracks/3005/stream', 401);
await request('/api/tracks/3005/media-access', 401, { method: 'POST' });
const catalog = await (await request('/api/search?q=Kontekst&type=all', 200)).json();
assert.ok(catalog.tracks?.some(track => track.id === 3005 && track.title === 'Kontekst'), 'Demo catalog track 3005 unavailable');
const login = await (await request('/auth/login', 200, { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({username: DEMO_USERNAME,password: DEMO_PASSWORD}) })).json();
assert.ok(login.accessToken, 'Login token missing');
const auth = { Authorization: `Bearer ${login.accessToken}` };
try {
  const identity = await (await request('/auth/me', 200, {headers:auth})).json();
  assert.equal(identity.user?.role, 'user', 'Smoke account must be a standard user');
  await request('/api/library/favorites', 200, {headers:auth});
  const ticket = await request('/api/tracks/3005/media-access', 204, {method:'POST',headers:auth});
  const setCookie = ticket.headers.get('set-cookie') || '';
  assert.ok(/^sw_media=/.test(setCookie), "Media cookie missing");
  assert.ok(/;\s*HttpOnly/i.test(setCookie), "Media cookie missing HttpOnly");
  assert.ok(/;\s*Secure/i.test(setCookie), "Media cookie missing Secure");
  const cookie = setCookie.split(';')[0];
  const range = await request('/api/tracks/3005/stream', 206, {headers:{Cookie:cookie,Range:'bytes=0-127'}});
  assert.match(range.headers.get('content-range'), /^bytes 0-127\/\d+$/);
  assert.match(range.headers.get('content-type'), /audio\/mpeg/);
  assert.match(range.headers.get('cache-control'), /no-store/);
  assert.equal((await range.arrayBuffer()).byteLength,128);
  await request('/api/tracks/3005/stream', 416, {headers:{Cookie:cookie,Range:'bytes=999999999999-'}});
  await request('/auth/logout', 204, {method:'POST',headers:auth});
  await request('/auth/me', 401, {headers:auth});
  await request('/api/tracks/3005/stream', 401, {headers:{Cookie:cookie,Range:'bytes=0-127'}});
} catch (error) {
  // Avoid printing HTTP headers or credentials.
  await fetch(new URL('/auth/logout',base), {method:'POST',headers:auth,signal:AbortSignal.timeout(10000)}).catch(()=>{});
  throw error;
}
console.log('Deployment smoke tests passed');
