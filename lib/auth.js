// Admin login: the password is checked on the server, and a signed cookie keeps you in.
import { createHmac, createHash, timingSafeEqual } from 'node:crypto';
import { hit } from './store.js';

const COOKIE = 'vce_admin';
const secret = () => process.env.SESSION_SECRET || createHash('sha256').update('vce:' + (process.env.ADMIN_PASSWORD || '')).digest('hex');
const sign = v => createHmac('sha256', secret()).update(v).digest('base64url');

export const adminPath = () => (process.env.ADMIN_PATH || 'studio').replace(/^\/+|\/+$/g, '').toLowerCase();

function cookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('='); if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

export function isAdmin(req) {
  const raw = cookies(req)[COOKIE];
  if (!raw || !process.env.ADMIN_PASSWORD) return false;
  const [until, mac] = raw.split('.');
  if (!until || !mac || Number(until) < Date.now()) return false;
  const want = Buffer.from(sign('admin:' + until)), got = Buffer.from(mac);
  return want.length === got.length && timingSafeEqual(want, got);
}

export const ip = req => String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '').split(',')[0].trim();

export async function login(req, res, password, remember) {
  const real = process.env.ADMIN_PASSWORD;
  if (!real) return { ok: false, error: 'ADMIN_PASSWORD isn’t set on the server yet.' };
  const tries = await hit('rl:login:' + ip(req), 15 * 60);
  if (tries > 8) return { ok: false, error: 'Too many tries. Wait 15 minutes and try again.' };
  const a = createHash('sha256').update(String(password || '')).digest();
  const b = createHash('sha256').update(real).digest();
  if (!timingSafeEqual(a, b)) { await new Promise(r => setTimeout(r, 400)); return { ok: false, error: 'That password isn’t right. Try again.' }; }
  const days = remember ? 30 : 0.5;
  const until = Date.now() + days * 864e5;
  const secure = process.env.VERCEL ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${COOKIE}=${until}.${sign('admin:' + until)}; Path=/; HttpOnly; SameSite=Strict${secure}${remember ? `; Max-Age=${days * 86400}` : ''}`);
  return { ok: true };
}

export function logout(res) {
  res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0`);
}
