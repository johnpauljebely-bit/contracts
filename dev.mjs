// Localhost server that behaves like Vercel: static files from public/, /api/* to the functions, vercel.json's
// redirect and rewrite, and .env.local loaded. `npm run dev`, then http://localhost:5210
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { readFileSync, existsSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';

const root = new URL('.', import.meta.url).pathname;
for (const f of ['.env.local', '.env']) {
  if (!existsSync(join(root, f))) continue;
  for (const line of readFileSync(join(root, f), 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !(m[1] in process.env) && m[2] !== '') process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
const PORT = Number(process.env.PORT) || 5210;
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.json': 'application/json' };

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const path = decodeURIComponent(url.pathname);
  // Vercel-style response helpers
  res.status = c => { res.statusCode = c; return res; };
  res.json = o => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(o)); };
  try {
    if (path.startsWith('/api/')) {
      const name = path.slice(5).replace(/[^a-z-]/g, '');
      const file = join(root, 'api', name + '.js');
      if (!existsSync(file)) return res.status(404).json({ error: 'Not found' });
      req.query = Object.fromEntries(url.searchParams);
      const chunks = []; for await (const c of req) chunks.push(c);
      const raw = Buffer.concat(chunks).toString();
      try { req.body = raw ? JSON.parse(raw) : {}; } catch { req.body = {}; }
      const mod = await import(file + '?t=' + Date.now());
      return await mod.default(req, res);
    }
    if (path === '/') { res.writeHead(307, { Location: process.env.MAIN_SITE || 'https://byvance.vercel.app' }); return res.end(); }
    let file = normalize(join(root, 'public', path));
    if (!file.startsWith(join(root, 'public'))) return res.status(403).end();
    if (/^\/[A-Za-z0-9_-]+$/.test(path)) { // as vercel.json: contract pages come from api/page.js
      req.query = { slug: path.slice(1) };
      return (await import(join(root, 'api', 'page.js') + '?t=' + Date.now())).default(req, res);
    }
    const s = await stat(file).catch(() => null);
    if (!s || !s.isFile()) { res.statusCode = 404; return res.end('Not found'); }
    res.setHeader('content-type', TYPES[extname(file)] || 'application/octet-stream');
    res.end(await readFile(file));
  } catch (e) {
    console.error(e);
    if (!res.headersSent) res.status(500).json({ error: e.message });
  }
}).listen(PORT, () => console.log(`vce-contracts on http://localhost:${PORT}`));
