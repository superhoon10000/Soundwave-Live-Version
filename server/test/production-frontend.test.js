import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtemp, mkdir, writeFile, symlink, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createFrontendHandler } from '../src/static/frontend.js';

test('production frontend serves SPA and assets without intercepting API or leaking files', async t => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'soundwave-frontend-'));
  const root = path.join(temp,'dist');
  await mkdir(path.join(root,'assets'), {recursive:true});
  await writeFile(path.join(root,'index.html'), '<html>Soundwave</html>');
  await writeFile(path.join(root,'assets','app.js'), 'export default 1;');
  await writeFile(path.join(root,'release.json'), '{"commitSha":"abc"}');
  await writeFile(path.join(temp,'private.json'), '{"secret":"test"}');
  await writeFile(path.join(root,'.env'), 'secret');
  try { await symlink(path.join(temp,'private.json'),path.join(root,'leak.json')); } catch (error) {
    if (process.platform !== 'win32' || !['EPERM','EACCES'].includes(error.code)) throw error;
    t.diagnostic('Windows symlink creation unavailable; CI on Linux verifies symlink rejection.');
  }
  const handler = createFrontendHandler(root);
  const server = http.createServer(async (req,res) => {
    if (!await handler(req,res)) { res.writeHead(404,{'Content-Type':'application/json'}); res.end('{"error":"not_found"}'); }
  });
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  t.after(async () => { await new Promise(resolve => server.close(resolve)); await rm(temp,{recursive:true,force:true}); });
  const base = `http://127.0.0.1:${server.address().port}`;
  for (const route of ['/','/search','/albums/42','/profile?foo=bar']) {
    const response = await fetch(base+route);
    assert.equal(response.status,200);
    assert.match(response.headers.get('content-type'),/text\/html/);
    assert.equal(await response.text(),'<html>Soundwave</html>');
  }
  const asset = await fetch(base+'/assets/app.js');
  assert.equal(asset.status,200);
  assert.match(asset.headers.get('content-type'),/javascript/);
  assert.equal(await asset.text(),'export default 1;');
  const head = await fetch(base+'/assets/app.js',{method:'HEAD'});
  assert.equal(head.status,200);
  assert.equal(await head.text(),'');
  assert.equal((await fetch(base+'/release.json')).status,200);
  for (const route of ['/api/missing','/auth/missing','/account/missing','/health/missing','/assets/missing.js','/unknown','/.env','/leak.json','/%2e%2e%2fprivate.json','/assets%5capp.js']) {
    const response = await fetch(base+route);
    assert.equal(response.status,404,route);
    assert.equal(await response.text(),'{"error":"not_found"}');
  }
  assert.equal((await fetch(base+'/search',{method:'POST'})).status,404);
});

test('frontend directory must be absolute', () => assert.throws(() => createFrontendHandler('dist'), /absolute/));
