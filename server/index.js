// TriageOS gateway (P1): health endpoint + static files. API routes arrive in P4.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const PUBLIC = resolve(process.env.PUBLIC_DIR || join(ROOT, 'public'));
const PORT = Number(process.env.PORT) || 10000;
const VERSION = process.env.npm_package_version || '0.1.0';
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };
const HEADERS = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' };

function send(res, code, body, type = 'application/json') {
  res.writeHead(code, { ...HEADERS, 'Content-Type': type });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

async function serveStatic(pathname, res) {
  let decoded;
  try { decoded = decodeURIComponent(pathname); } catch { return send(res, 400, { code: 'bad_path', message: 'Malformed URL' }); }
  const rel = normalize(decoded.replace(/^[/\\]+/, ''));
  const file = resolve(PUBLIC, rel === '.' ? 'index.html' : rel);
  if (!file.startsWith(PUBLIC + sep)) return send(res, 403, { code: 'forbidden', message: 'Path outside public dir' });
  try {
    return send(res, 200, await readFile(file), TYPES[extname(file)] || 'application/octet-stream');
  } catch {
    // shortcut: single-page fallback; fine until the Vite app adds real routes (P5)
    try { return send(res, 200, await readFile(join(PUBLIC, 'index.html')), TYPES['.html']); }
    catch { return send(res, 404, { code: 'not_found', message: 'No such file' }); }
  }
}

export const server = http.createServer(async (req, res) => {
  const { pathname } = new URL(req.url, 'http://x');
  if (pathname === '/api/health') return send(res, 200, { ok: true, uptime: Math.round(process.uptime()), version: VERSION });
  if (pathname.startsWith('/api/')) return send(res, 404, { code: 'not_found', message: `No route ${req.method} ${pathname}` });
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { code: 'method_not_allowed', message: 'GET only' });
  return serveStatic(pathname, res);
});

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  server.listen(PORT, () => console.log(`gateway: listening on :${PORT}, serving ${PUBLIC}`));
  for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => server.close(() => process.exit(0)));
}
