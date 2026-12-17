// Roblox: reprice the payment gamepasses (Open Cloud, needs ROBLOX_API_KEY) and check whether one was bought
// (public endpoints, no key or cookie needed).

export const UNIVERSE = process.env.ROBLOX_UNIVERSE_ID || '9895811392';
export const PASSES = (process.env.ROBLOX_GAMEPASS_IDS || '1859235482,1860597269,1860813225,1862115804,1859235483')
  .split(',').map(s => s.trim()).filter(Boolean);
export const passUrl = id => `https://www.roblox.com/game-pass/${id}`;
export const canReprice = () => Boolean(process.env.ROBLOX_API_KEY);

// Roblox keeps 30% of a gamepass sale, so to receive `net` the pass has to cost a bit more.
export function withTax(net) {
  let gross = Math.ceil(net / 0.7);
  while (Math.floor(gross * 0.7) < net) gross++;
  return gross;
}

async function getJSON(url, init) {
  const r = await fetch(url, { cache: 'no-store', ...init });
  const text = await r.text();
  let body = null; try { body = JSON.parse(text); } catch {}
  return { ok: r.ok, status: r.status, body, text };
}

export async function passInfo(id) {
  const r = await getJSON(`https://apis.roblox.com/game-passes/v1/game-passes/${id}/product-info`);
  if (!r.ok || !r.body) throw new Error(`Couldn't read gamepass ${id} from Roblox (${r.status}).`);
  const b = r.body;
  return { id: String(id), name: String(b.Name || '').trim(), price: b.PriceInRobux ?? null, sales: b.Sales ?? 0, forSale: !!b.IsForSale };
}

export async function updatePass(id, { price, forSale }) {
  const key = process.env.ROBLOX_API_KEY;
  if (!key) return { skipped: true };
  const form = new FormData();
  if (price != null) form.set('price', String(price));
  if (forSale != null) form.set('isForSale', String(forSale));
  const r = await getJSON(`https://apis.roblox.com/game-passes/v1/universes/${UNIVERSE}/game-passes/${id}`, {
    method: 'PATCH', headers: { 'x-api-key': key }, body: form,
  });
  if (!r.ok) {
    const why = r.body?.errors?.[0]?.message || r.body?.message || r.text.slice(0, 160) || '';
    const hint = r.status === 401 ? ' The API key is wrong or expired.'
      : r.status === 403 ? ' The API key needs game-pass:write on the Payments experience, made under the group.' : '';
    throw new Error(`Roblox didn't accept the change to gamepass ${id} (${r.status}).${hint} ${why}`.trim());
  }
  return { ok: true };
}

export async function lookupUser(username) {
  const name = String(username || '').replace(/^@/, '').trim();
  if (!name) return null;
  const r = await getJSON('https://users.roblox.com/v1/usernames/users', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ usernames: [name], excludeBannedUsers: true }),
  });
  const u = r.body?.data?.[0];
  return u ? { id: String(u.id), name: u.name, displayName: u.displayName } : null;
}

// true / false, or null when Roblox won't say (the user's inventory is private).
export async function owns(userId, passId) {
  if (!userId) return null;
  const r = await getJSON(`https://inventory.roblox.com/v1/users/${userId}/items/GamePass/${passId}/is-owned`);
  if (!r.ok) return null;
  return r.body === true;
}
