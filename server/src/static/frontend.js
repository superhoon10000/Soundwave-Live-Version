import path from 'node:path';
import { readFile, realpath, stat } from 'node:fs/promises';

const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.json': 'application/json' };
const spa = /^\/(?:search|library|login|profile|artists(?:\/[^/]+)?|albums(?:\/[^/]+)?|catalog-debug)?\/?$/;
const inside = (root, file) => {
  const relative = path.relative(root, file);
  return relative !== '' && relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
};

// Only the explicitly configured Vite build is public. Never serve backend files.
export function createFrontendHandler(directory) {
  if (!path.isAbsolute(directory)) throw new TypeError('FRONTEND_DIST must be absolute');
  return async (req, res) => {
    if (!['GET', 'HEAD'].includes(req.method)) return false;
    let pathname;
    try { pathname = decodeURIComponent(req.url.split('?')[0]); } catch { return false; }
    if (!pathname.startsWith('/') || pathname.includes('\\') || pathname.includes('\0') || pathname.split('/').some(part => part.startsWith('.'))) return false;
    if (/^\/(api|auth|account|health|ready|build-info)(\/|$)/.test(pathname)) return false;
    const relative = spa.test(pathname) ? 'index.html' : pathname.slice(1);
    const candidate = path.resolve(directory, relative);
    if (!inside(directory, candidate)) return false;
    try {
      const root = await realpath(directory);
      const file = await realpath(candidate);
      if (!inside(root, file) || !(await stat(file)).isFile()) return false;
      const type = types[path.extname(file).toLowerCase()];
      if (!type) return false;
      const body = await readFile(file);
      res.writeHead(200, { 'Content-Type': type, 'Content-Length': body.length, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' });
      res.end(req.method === 'HEAD' ? undefined : body);
      return true;
    } catch (error) {
      if (['ENOENT', 'ENOTDIR'].includes(error.code)) return false;
      res.writeHead(500, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ error: 'frontend_unavailable' }));
      return true;
    }
  };
}
