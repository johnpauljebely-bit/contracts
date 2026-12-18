// The customer's side: read a contract (or learn that this address is the admin page), sign it, poll for payment.
import { one, sign, checkPayment, publicView, devPaid, acceptFriend } from '../lib/contracts.js';
import { adminPath, isAdmin, ip } from '../lib/auth.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const slug = String((req.method === 'GET' ? req.query.slug : req.body?.slug) || '').toLowerCase();
    if (req.method === 'GET') {
      if (slug === adminPath()) return res.status(200).json({ kind: 'admin', authed: isAdmin(req) });
      let c = await one(slug);
      if (!c) return res.status(404).json({ kind: 'missing', main: process.env.MAIN_SITE || 'https://byvance.vercel.app' });
      c = await checkPayment(c);
      return res.status(200).json({ kind: 'contract', contract: publicView(c) });
    }
    if (req.method === 'POST') {
      const action = req.body?.action;
      const c = action === 'devpaid' ? await devPaid(slug)
        : action === 'friend' ? await acceptFriend(slug)
        : await sign(slug, req.body || {}, { ip: ip(req), ua: req.headers['user-agent'] });
      return res.status(200).json({ contract: publicView(c) });
    }
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'Method not allowed' });
  } catch (e) {
    return res.status(400).json({ error: e.message || 'Something went wrong.' });
  }
}
