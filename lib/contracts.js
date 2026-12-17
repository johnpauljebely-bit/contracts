// Contracts: make one (reserving a free gamepass at the right price), sign it, notice when it's paid.
import { get, set, del, next } from './store.js';
import { PASSES, passInfo, updatePass, owns, lookupUser, withTax, passUrl, canReprice } from './roblox.js';
import { adminPath } from './auth.js';

const INDEX = 'contracts';
const key = slug => 'c:' + slug;
const ACTIVE = new Set(['open', 'signed']);
// Dev mode: a contract for Vance's own Roblox account. As the gamepasses' creator it already "owns" every one, so
// ownership can't show a purchase; everything else runs for real (the gamepass is still repriced), and the
// contract page gets a button to mark it paid.
const DEV_NAMES = (process.env.DEV_ROBLOX_USERNAMES || 'clearly_jp').toLowerCase().split(',').map(s => s.trim()).filter(Boolean);
const isDev = roblox => Boolean(roblox && DEV_NAMES.includes(roblox.name.toLowerCase()));

export const cleanSlug = s => String(s || '').toLowerCase().replace(/^@/, '').replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
const text = (v, max = 400) => String(v ?? '').replace(/\r/g, '').trim().slice(0, max);

export async function all() {
  const slugs = (await get(INDEX)) || [];
  const list = (await Promise.all(slugs.map(s => get(key(s))))).filter(Boolean);
  return list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
export const one = slug => get(key(cleanSlug(slug)));
async function save(c) { c.updatedAt = new Date().toISOString(); await set(key(c.slug), c); return c; }

// ---------- The terms, filled in per contract and frozen into it when it's made ----------
function terms(c) {
  const R = n => `${Number(n).toLocaleString('en-US')} R$`;
  const who = c.customer.discord ? `${c.customer.name} (${c.customer.discord})` : c.customer.name;
  const list = [
    ['The order', `Vance Creative Enterprises (“Vance”, “I”) will make ${c.order.title.replace(/^(A|An|The) /, m => m.toLowerCase())} for ${who} (“you”). What’s included is listed in the order summary above${c.order.delivery ? `, and it’s delivered ${c.order.delivery} after payment clears` : ''}.`],
    ['Price and payment', `The price is ${R(c.price.net)}, which is what I receive. Roblox keeps 30% of every gamepass sale, so you pay ${R(c.price.gross)} for the gamepass on this page. Payment is due upfront, in full, before any work starts. No payment, no slot: nothing is started, reserved or sketched until it’s paid.`],
    ['Robux only, via this gamepass', `I get paid in Robux through the gamepass linked on this page, set to ${R(c.price.gross)} for your order. Payment through any other route isn’t valid, and I’m not responsible for Robux sent anywhere other than this gamepass.`],
    ['No chargebacks, no disputes', 'Once a payment is made and work has started, it’s final. Chargebacks, reversals and payment disputes after the fact aren’t accepted. If you pull a payment back, the order is cancelled, delivery stops, and any work already made stays mine.'],
    ['No middleman', 'This order is between you and me, directly. I don’t work through brokers, resellers or third parties handling payment or relaying messages for you. If someone else is paying for you, they deal with me directly.'],
    ['No bullshit', 'Be straight about what you want and I’ll be straight about what it costs and how long it takes. The scope, price and timeline on this page are what I deliver. No endless scope creep, no moving goalposts, no ghosting.'],
    ['Revisions', `${c.order.revisions === 0 ? 'No revision rounds are' : `${c.order.revisions} round${c.order.revisions === 1 ? '' : 's'} of revisions ${c.order.revisions === 1 ? 'is' : 'are'}`} included. Changes outside this order’s scope are a new order and priced separately.`],
    ['Refunds', 'Because work is custom and time is reserved for you, payments are non-refundable once work has started. If I can’t deliver what we agreed on, I’ll make it right or refund what I can’t deliver. That’s my call to make.'],
    ['Rights reserved', 'I reserve all rights to everything I make, including drafts, concepts and unused work, and to my process and files. A finished, paid order lets you use the final delivered files for the purpose we agreed on; it doesn’t transfer ownership of the underlying files or concepts. I may show finished work in my portfolio and on social media unless we agree otherwise before the order starts. You can’t resell, redistribute or claim authorship of my work, and I can refuse or cancel any order for any reason.'],
  ];
  if (c.order.extra) list.push(['Also agreed', c.order.extra]);
  list.push(['Signing', 'Typing your name below (and signing, if you do) is the same as signing this contract on paper. It records your name, the time you signed and the device you signed from.']);
  return list.map(([h, p]) => ({ h, p }));
}

// ---------- Gamepasses ----------
async function freePass(contracts, robloxId, dev) {
  const busy = new Set(contracts.filter(c => ACTIVE.has(c.status) && c.pass).map(c => c.pass.id));
  const free = PASSES.filter(id => !busy.has(id));
  if (!free.length) throw new Error(`All ${PASSES.length} payment gamepasses are on open contracts. Finish or cancel one first.`);
  for (const id of free) {
    const ownedBefore = robloxId && !dev ? await owns(robloxId, id) : null;
    if (ownedBefore === true) continue; // they bought this one before: a fresh check couldn't tell
    return { id, ownedBefore };
  }
  throw new Error('This customer already owns every free payment gamepass, so a purchase couldn’t be told apart. Free up another one.');
}

async function reserve(c, contracts) {
  const { id, ownedBefore } = await freePass(contracts, c.customer.robloxId, c.dev);
  const info = await passInfo(id);
  await updatePass(id, { price: c.price.gross, forSale: true });
  c.pass = { id, name: info.name, baselineSales: info.sales, ownedBefore, priced: canReprice(), pricedAt: new Date().toISOString() };
}

async function release(c) {
  if (!c.pass) return;
  try { await updatePass(c.pass.id, { forSale: false }); } catch (e) { c.releaseError = e.message; }
}

// ---------- Admin actions ----------
export async function create(input) {
  const net = Math.round(Number(input.net));
  if (!Number.isFinite(net) || net < 1 || net > 1e7) throw new Error('Enter the price you want to receive, in Robux.');
  const title = text(input.title, 120);
  const name = text(input.name, 80);
  if (!title) throw new Error('Give the order a title.');
  if (!name) throw new Error('Add the customer’s name.');

  const contracts = await all();
  const robloxName = text(input.roblox, 40).replace(/^@/, '');
  let roblox = null;
  if (robloxName) {
    roblox = await lookupUser(robloxName);
    if (!roblox) throw new Error(`There’s no Roblox account called “${robloxName}”.`);
  }
  const discord = text(input.discord, 40).replace(/^@?/, '@').replace(/^@$/, '');
  let slug = cleanSlug(input.slug || robloxName || discord || name);
  if (!slug) throw new Error('Pick a link for the contract.');
  if (slug === adminPath() || slug === 'api' || slug === 'assets') slug += '-order';
  const taken = new Set(contracts.map(c => c.slug));
  if (taken.has(slug)) { let i = 2; while (taken.has(`${slug}-${i}`)) i++; slug = `${slug}-${i}`; }

  const c = {
    slug,
    number: await next('seq'),
    status: 'open',
    createdAt: new Date().toISOString(),
    customer: { name, discord, roblox: roblox?.name || '', robloxId: roblox?.id || '' },
    order: {
      title,
      items: text(input.items, 2000).split('\n').map(s => s.replace(/^[-•*]\s*/, '').trim()).filter(Boolean).slice(0, 20),
      revisions: Math.max(0, Math.min(20, Math.round(Number(input.revisions) || 0))),
      delivery: text(input.delivery, 80),
      extra: text(input.extra, 1200),
    },
    price: { net, gross: withTax(net) },
    dev: isDev(roblox),
    pass: null, signature: null, payment: null,
  };
  c.terms = terms(c);
  await reserve(c, contracts);
  await set(key(slug), c);
  await set(INDEX, [slug, ...((await get(INDEX)) || []).filter(s => s !== slug)]);
  return c;
}

export async function cancel(slug) {
  const c = await one(slug); if (!c) throw new Error('No such contract.');
  if (c.status === 'paid') throw new Error('It’s already paid.');
  if (ACTIVE.has(c.status)) await release(c);
  c.status = 'cancelled';
  return save(c);
}

export async function markPaid(slug) {
  const c = await one(slug); if (!c) throw new Error('No such contract.');
  if (c.status === 'paid') return c;
  c.status = 'paid'; c.payment = { at: new Date().toISOString(), method: 'manual' };
  await release(c);
  return save(c);
}

export async function remove(slug) {
  const c = await one(slug); if (!c) return;
  if (ACTIVE.has(c.status)) await release(c);
  await del(key(c.slug));
  await set(INDEX, ((await get(INDEX)) || []).filter(s => s !== c.slug));
}

export async function reprice(slug) {
  const c = await one(slug); if (!c) throw new Error('No such contract.');
  if (!ACTIVE.has(c.status) || !c.pass) throw new Error('Only open contracts hold a gamepass.');
  await updatePass(c.pass.id, { price: c.price.gross, forSale: true });
  c.pass.priced = canReprice(); c.pass.pricedAt = new Date().toISOString();
  return save(c);
}

export async function passes() {
  const contracts = await all();
  return Promise.all(PASSES.map(async id => {
    const holder = contracts.find(c => ACTIVE.has(c.status) && c.pass?.id === id);
    let info = null; try { info = await passInfo(id); } catch {}
    return { id, url: passUrl(id), name: info?.name || '', price: info?.price ?? null, sales: info?.sales ?? null, forSale: info?.forSale ?? null, holder: holder ? { slug: holder.slug, gross: holder.price.gross } : null };
  }));
}

// ---------- Customer actions ----------
export async function sign(slug, { name, image, agree }, meta) {
  const c = await one(slug); if (!c) throw new Error('No such contract.');
  if (c.status !== 'open') throw new Error(c.status === 'cancelled' ? 'This contract was cancelled.' : 'This contract is already signed.');
  const typed = text(name, 80);
  if (typed.length < 2) throw new Error('Type your name to sign.');
  if (!agree) throw new Error('Tick the box to agree to the terms.');
  let img = null;
  if (image) {
    if (typeof image !== 'string' || !image.startsWith('data:image/png;base64,') || image.length > 300_000) throw new Error('That signature didn’t save. Clear it and try again.');
    img = image;
  }
  c.signature = { name: typed, image: img, at: new Date().toISOString(), ip: meta.ip, ua: text(meta.ua, 200) };
  c.status = 'signed';
  return save(c);
}

// Paid when the gamepass sells again after it was reserved, or when the customer's (public) inventory shows it.
export async function checkPayment(c, force = false) {
  if (c.status !== 'signed' || !c.pass) return c;
  const now = Date.now();
  if (!force && now - (c.lastCheck || 0) < 4000) return c;
  c.lastCheck = now;
  let method = null, info = null;
  try { info = await passInfo(c.pass.id); } catch {}
  if (info && info.sales > c.pass.baselineSales) method = 'sale';
  if (!method && !c.dev && c.customer.robloxId && c.pass.ownedBefore !== true) {
    if (await owns(c.customer.robloxId, c.pass.id)) method = 'inventory';
  }
  if (method) {
    c.status = 'paid';
    c.payment = { at: new Date().toISOString(), method, price: info?.price ?? c.price.gross };
    await release(c);
  }
  return save(c);
}

// Dev mode only: the contract page's own "mark as paid" button
export async function devPaid(slug) {
  const c = await one(slug); if (!c) throw new Error('No such contract.');
  if (!c.dev) throw new Error('Only dev-mode contracts can be marked paid from this page.');
  if (c.status === 'paid') return c;
  if (c.status !== 'signed') throw new Error('Sign it first.');
  c.status = 'paid'; c.payment = { at: new Date().toISOString(), method: 'dev' };
  await release(c);
  return save(c);
}

// What the customer's page gets: no IP or device, and the gamepass only once they've signed.
export function publicView(c) {
  const showPass = c.status === 'signed' || c.status === 'paid';
  return {
    slug: c.slug, number: c.number, status: c.status, createdAt: c.createdAt, dev: Boolean(c.dev),
    customer: { name: c.customer.name, discord: c.customer.discord, roblox: c.customer.roblox },
    order: c.order, price: c.price, terms: c.terms,
    pass: showPass && c.pass ? { id: c.pass.id, url: passUrl(c.pass.id) } : null,
    signature: c.signature ? { name: c.signature.name, image: c.signature.image, at: c.signature.at } : null,
    payment: c.payment ? { at: c.payment.at } : null,
  };
}
