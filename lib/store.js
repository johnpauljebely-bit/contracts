// Storage. On Vercel, whichever Redis is connected under Storage:
//  - Upstash over its REST API: KV_REST_API_URL + KV_REST_API_TOKEN (or UPSTASH_REDIS_REST_*), with or without
//    a custom prefix Vercel adds when connecting (e.g. STORAGE_KV_REST_API_URL);
//  - any Redis by its connection address: REDIS_URL / KV_URL (redis:// or rediss://), spoken to directly.
// On localhost with no database set: a JSON file in .data/, so everything can be tried without signing up.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import net from 'node:net';
import tls from 'node:tls';

const env = process.env;
const names = Object.keys(env);

function findRest() {
  for (const k of names) {
    const m = k.match(/^(.*?)(KV_REST_API|REDIS_REST)_URL$/);
    if (!m || !/^https:\/\//.test(env[k] || '')) continue;
    const token = env[`${m[1]}${m[2]}_TOKEN`];
    if (token) return { url: env[k], token };
  }
  return null;
}
function findTcp() {
  const k = names.find(k => /(^|_)(REDIS_URL|KV_URL)$/.test(k) && /^rediss?:\/\//.test(env[k] || ''));
  return k ? env[k] : null;
}
const REST = findRest();
const TCP = REST ? null : findTcp();
export const usingRedis = Boolean(REST || TCP);

// ---------- Upstash REST ----------
async function rest(cmd) {
  const r = await fetch(REST.url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${REST.token}`, 'content-type': 'application/json' },
    body: JSON.stringify(cmd),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(`Database error: ${j.error || r.status}`);
  return j.result;
}

// ---------- Plain Redis protocol, for a redis:// address ----------
let conn = null;
function connect() {
  if (conn) return conn;
  const u = new URL(TCP);
  const opts = { host: u.hostname, port: Number(u.port) || 6379 };
  const sock = u.protocol === 'rediss:' ? tls.connect({ ...opts, servername: u.hostname }) : net.connect(opts);
  sock.setNoDelay(true);
  const waiting = [];
  let buf = Buffer.alloc(0);
  // Read one reply from buf at i; returns [value, nextIndex] or null if it isn't all here yet
  const parse = i => {
    if (i >= buf.length) return null;
    const end = buf.indexOf('\r\n', i);
    if (end < 0) return null;
    const type = String.fromCharCode(buf[i]), line = buf.toString('utf8', i + 1, end);
    if (type === '+') return [line, end + 2];
    if (type === '-') return [Object.assign(new Error(line), { redis: true }), end + 2];
    if (type === ':') return [Number(line), end + 2];
    if (type === '$') {
      const n = Number(line); if (n < 0) return [null, end + 2];
      if (buf.length < end + 2 + n + 2) return null;
      return [buf.toString('utf8', end + 2, end + 2 + n), end + 2 + n + 2];
    }
    if (type === '*') {
      const n = Number(line); if (n < 0) return [null, end + 2];
      const out = []; let j = end + 2;
      for (let x = 0; x < n; x++) { const r = parse(j); if (!r) return null; out.push(r[0]); j = r[1]; }
      return [out, j];
    }
    return [new Error('Unexpected reply from the database'), buf.length];
  };
  sock.on('data', d => {
    buf = Buffer.concat([buf, d]);
    let r;
    while (waiting.length && (r = parse(0))) {
      buf = buf.subarray(r[1]);
      const { ok, fail } = waiting.shift();
      r[0] instanceof Error ? fail(r[0]) : ok(r[0]);
    }
  });
  const die = err => { conn = null; while (waiting.length) waiting.shift().fail(err); sock.destroy(); };
  sock.on('error', e => die(new Error(`Database connection failed: ${e.message}`)));
  sock.on('close', () => die(new Error('Database connection closed')));
  const send = cmd => new Promise((ok, fail) => {
    waiting.push({ ok, fail });
    sock.write(`*${cmd.length}\r\n` + cmd.map(a => { const s = String(a); return `$${Buffer.byteLength(s)}\r\n${s}\r\n`; }).join(''));
  });
  const ready = (async () => {
    const pass = decodeURIComponent(u.password || ''), user = decodeURIComponent(u.username || '');
    if (pass) await send(user && user !== 'default' ? ['AUTH', user, pass] : ['AUTH', pass]);
    const db = Number(u.pathname.slice(1)); if (db) await send(['SELECT', db]);
  })();
  conn = { send, ready };
  ready.catch(() => { conn = null; });
  return conn;
}
async function tcp(cmd) {
  const c = connect();
  await c.ready;
  return c.send(cmd);
}

const redis = cmd => (REST ? rest(cmd) : tcp(cmd));

// ---------- Local file ----------
const DIR = new URL('../.data/', import.meta.url);
const FILE = new URL('db.json', DIR);
let mem = null;
async function local() {
  if (env.VERCEL) {
    const seen = names.filter(k => /REDIS|KV_|UPSTASH/.test(k));
    throw new Error('No database is connected. ' + (seen.length
      ? `This deployment has ${seen.join(', ')} but none of them is a usable Redis address. Check the Storage connection, then redeploy.`
      : 'This deployment has no database variables: connect Upstash Redis to the project under Storage (for Production), then redeploy.'));
  }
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
    const n = Number(await redis(['INCR', key]));
    if (n === 1) await redis(['EXPIRE', key, String(seconds)]);
    return n;
  }
  const m = await local(); const now = Date.now();
  const e = m[key] && m[key].until > now ? m[key] : { n: 0, until: now + seconds * 1000 };
  e.n++; m[key] = e; await persist(); return e.n;
}
export async function next(key) {
  if (usingRedis) return Number(await redis(['INCR', key]));
  const m = await local(); m[key] = (m[key] || 0) + 1; await persist(); return m[key];
}
