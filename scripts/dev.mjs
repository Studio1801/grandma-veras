// Small local server that behaves like Vercel for this site. Run: node scripts/dev.mjs
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.txt': 'text/plain' };

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  // the same rewrites as vercel.json
  const part = url.pathname === '/owner' ? 'owner' : (/^\/api\/(me|login|device)$/.exec(url.pathname) || [])[1];
  if (part || url.pathname.startsWith('/api/')) {
    const name = part ? 'dash' : url.pathname.slice(5).replace(/[^a-z-]/g, '');
    let raw = '';
    for await (const c of req) raw += c;
    req.rawBody = raw;
    try { req.body = raw ? JSON.parse(raw) : {}; } catch { req.body = {}; }
    req.query = { ...Object.fromEntries(url.searchParams), ...(part ? { part } : {}) };
    res.status = c => { res.statusCode = c; return res; };
    res.send = b => { res.end(b); return res; };
    res.json = o => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(o)); return res; };
    try {
      const mod = await import(pathToFileURL(join(root, 'api', name + '.js')).href);
      return mod.default(req, res);
    } catch (e) { console.error(e); res.statusCode = 404; return res.end('no api'); }
  }
  let p = url.pathname === '/' ? '/index.html' : url.pathname;
  if (!extname(p)) p += '.html';
  try {
    const buf = await readFile(join(root, 'public', p));
    res.setHeader('Content-Type', types[extname(p)] || 'application/octet-stream');
    res.end(buf);
  } catch {
    res.statusCode = 404;
    res.setHeader('Content-Type', types['.html']);
    res.end(await readFile(join(root, 'public', '404.html')));
  }
}).listen(process.env.PORT || 4173, () => console.log('http://localhost:' + (process.env.PORT || 4173)));
