// Storage. On Vercel: Upstash Redis over its REST API (Vercel → Storage → Upstash fills in the two env vars).
// On localhost with no database set: a JSON file in .data/, so everything can be tried without signing up.
import { readFile, writeFile, mkdir } from 'node:fs/promises';

const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
export const usingRedis = Boolean(URL_ && TOKEN);

async function redis(cmd) {
  const r = await fetch(URL_, {
    method: 'POST',
    headers: { Authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
    body: JSON.stringify(cmd),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(`Database error: ${j.error || r.status}`);
  return j.result;
}

const DIR = new URL('../.data/', import.meta.url);
const FILE = new URL('db.json', DIR);
let mem = null;
async function local() {
  if (process.env.VERCEL) throw new Error('No database is connected. In Vercel, add Upstash Redis under Storage and redeploy.');
  if (!mem) { try { mem = JSON.parse(await readFile(FILE, 'utf8')); } catch { mem = {}; } }
  return mem;
}
async function persist() { await mkdir(DIR, { recursive: true }); await writeFile(FILE, JSON.stringify(mem, null, 1)); }

export async function get(key) {
  if (usingRedis) { const v = await redis(['GET', key]); return v == null ? null : JSON.parse(v); }
  const m = await local(); return m[key] ?? null;
}
export async function set(key, value) {
  if (usingRedis) return redis(['SET', key, JSON.stringify(value)]);
  const m = await local(); m[key] = value; await persist();
}
export async function del(key) {
  if (usingRedis) return redis(['DEL', key]);
  const m = await local(); delete m[key]; await persist();
}
// A counter that expires: login attempts per IP.
export async function hit(key, seconds) {
  if (usingRedis) {
    const n = await redis(['INCR', key]);
    if (n === 1) await redis(['EXPIRE', key, String(seconds)]);
    return n;
  }
  const m = await local(); const now = Date.now();
  const e = m[key] && m[key].until > now ? m[key] : { n: 0, until: now + seconds * 1000 };
  e.n++; m[key] = e; await persist(); return e.n;
}
export async function next(key) {
  if (usingRedis) return redis(['INCR', key]);
  const m = await local(); m[key] = (m[key] || 0) + 1; await persist(); return m[key];
}
