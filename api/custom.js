// /custom: someone starts a payment of their own amount, as an order (with a contract to sign) or a donation.
import { createCustom, publicView } from '../lib/contracts.js';
import { ip } from '../lib/auth.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return res.status(405).json({ error: 'Method not allowed' }); }
  try {
    const c = await createCustom(req.body || {}, ip(req));
    return res.status(200).json({ contract: publicView(c) });
  } catch (e) {
    return res.status(400).json({ error: e.message || 'Something went wrong.' });
  }
}
