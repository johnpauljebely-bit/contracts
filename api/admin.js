// The admin side. Everything but logging in needs the signed admin cookie.
import { isAdmin, login, logout } from '../lib/auth.js';
import { all, one, create, cancel, markPaid, remove, reprice, passes, checkPayment, expireStale } from '../lib/contracts.js';
import { canReprice, withTax } from '../lib/roblox.js';
import { usingRedis } from '../lib/store.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return res.status(405).json({ error: 'Method not allowed' }); }
  const b = req.body || {};
  try {
    if (b.action === 'login') {
      const r = await login(req, res, b.password, b.remember);
      return res.status(r.ok ? 200 : 401).json(r);
    }
    if (b.action === 'logout') { logout(res); return res.status(200).json({ ok: true }); }
    if (!isAdmin(req)) return res.status(401).json({ error: 'Signed out. Enter the password again.' });

    switch (b.action) {
      case 'list': {
        const list = await expireStale(await all());
        // Look again at anything waiting on payment, so the list is current when you open it
        const fresh = await Promise.all(list.map(c => c.status === 'signed' ? checkPayment(c) : c));
        return res.status(200).json({ contracts: fresh, setup: { reprice: canReprice(), database: usingRedis || !process.env.VERCEL } });
      }
      case 'passes': return res.status(200).json({ passes: await passes() });
      case 'quote': return res.status(200).json({ gross: withTax(Math.max(1, Math.round(Number(b.net) || 0))) });
      case 'create': return res.status(200).json({ contract: await create(b) });
      case 'cancel': return res.status(200).json({ contract: await cancel(b.slug) });
      case 'paid': return res.status(200).json({ contract: await markPaid(b.slug) });
      case 'reprice': return res.status(200).json({ contract: await reprice(b.slug) });
      case 'check': { const c = await one(b.slug); if (!c) throw new Error('No such contract.'); return res.status(200).json({ contract: await checkPayment(c, true) }); }
      case 'delete': await remove(b.slug); return res.status(200).json({ ok: true });
      default: return res.status(400).json({ error: 'Unknown action.' });
    }
  } catch (e) {
    return res.status(400).json({ error: e.message || 'Something went wrong.' });
  }
}
