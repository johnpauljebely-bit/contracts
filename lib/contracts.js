// Contracts: make one (reserving a free gamepass at the right price), sign it, notice when it's paid.
import { get, set, del, next, hit } from './store.js';
import { PASSES, passInfo, updatePass, owns, lookupUser, withTax, passUrl, canReprice } from './roblox.js';
import { adminPath } from './auth.js';

const INDEX = 'contracts';
const key = slug => 'c:' + slug;
const ACTIVE = new Set(['open', 'signed']);
// Dev mode: a contract for Vance's own Roblox account. As the gamepasses' creator it already "owns" every one, so
// ownership can't show a purchase; everything else runs for real (the gamepass is still repriced), and the
// contract page gets a button to mark it paid.
const DEV_NAMES = (process.env.DEV_ROBLOX_USERNAMES || 'clearly_jp').toLowerCase().split(',').map(s => s.trim()).filter(Boolean);
// Payments started from /custom hold a gamepass only this long unpaid, so nobody can tie them all up
const HOLD_MS = (Number(process.env.CUSTOM_HOLD_HOURS) || 3) * 3600e3;
const RESERVED = new Set(['api', 'assets', 'css', 'js', 'custom']);
const isDev = roblox => Boolean(roblox && DEV_NAMES.includes(roblox.name.toLowerCase()));

export const cleanSlug = s => String(s || '').toLowerCase().replace(/^@/, '').replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
// The Roblox link the customer opens to accept Vance's trusted friend request. Only Roblox's own addresses.
function friendLink(v) {
  const raw = String(v || '').trim();
  if (!raw) return '';
  let u; try { u = new URL(raw); } catch { throw new Error('The trusted friend link isn’t a full link. Copy it from Roblox again.'); }
  const host = u.hostname.toLowerCase();
  if (u.protocol !== 'https:' || !(host === 'roblox.com' || host.endsWith('.roblox.com') || host === 'ro.blox.com')) throw new Error('The trusted friend link has to be a roblox.com link.');
  return u.href.slice(0, 400);
}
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
    ['The order', `Vance Creative Enterprises (“Vance”, “I”) will ${c.custom ? `deliver the order “${c.order.title}”` : `make ${c.order.title.replace(/^(A|An|The) /, m => m.toLowerCase())}`} for ${who} (“you”). What’s included is listed in the order summary above${c.order.delivery ? `, and it’s delivered ${c.order.delivery} after payment clears` : ''}.`],
    ['Price and payment', `The price is ${R(c.price.net)}, which is what I receive. Roblox keeps 30% of every gamepass sale, so you pay ${R(c.price.gross)} for the gamepass on this page. Payment is due upfront, in full, before any work starts. No payment, no slot: nothing is started, reserved or sketched until it’s paid.`],
    ['Robux only, via this gamepass', `I get paid in Robux through the gamepass linked on this page, set to ${R(c.price.gross)} for your order.${c.friend ? ' Before you pay, you accept my trusted friend request on Roblox, so the purchase goes through without Roblox’s limits getting in the way.' : ''} Payment through any other route isn’t valid, and I’m not responsible for Robux sent anywhere other than this gamepass.`],
    ['No chargebacks, no disputes', 'Once a payment is made and work has started, it’s final. Chargebacks, reversals and payment disputes after the fact aren’t accepted. If you pull a payment back, the order is cancelled, delivery stops, and any work already made stays mine. If you charge back or cancel after work has started or is finished, I reserve the right to resell that work to someone else.'],
    ['No middleman', 'This order is between you and me, directly. I don’t work through brokers, resellers or third parties handling payment or relaying messages for you. If someone else is paying for you, they deal with me directly.'],
    ['No bullshit', 'Be straight about what you want and I’ll be straight about what it costs and how long it takes. The scope, price and timeline on this page are what I deliver. No endless scope creep, no moving goalposts, no ghosting.'],
    c.order.revisions == null
      ? ['Revisions', 'Revisions are what we agreed on Discord before this order. Changes outside this order’s scope are a new order and priced separately.']
      : ['Revisions', `${c.order.revisions === 0 ? 'No revision rounds are' : `${c.order.revisions} round${c.order.revisions === 1 ? '' : 's'} of revisions ${c.order.revisions === 1 ? 'is' : 'are'}`} included. Changes outside this order’s scope are a new order and priced separately.`],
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

// Unpaid /custom payments past their hold: one last look for a payment, then free the gamepass
export async function expireStale(contracts) {
  const now = Date.now();
  for (const c of contracts) {
    if (!c.custom || !ACTIVE.has(c.status) || now - Date.parse(c.createdAt) < HOLD_MS) continue;
    await checkPayment(c, true);
    if (!ACTIVE.has(c.status)) continue;
    await release(c);
    c.status = 'expired';
    await save(c);
  }
  return contracts;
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

  const contracts = await expireStale(await all());
  const robloxName = text(input.roblox, 40).replace(/^@/, '');
  let roblox = null;
  if (robloxName) {
    roblox = await lookupUser(robloxName);
    if (!roblox) throw new Error(`There’s no Roblox account called “${robloxName}”.`);
  }
  const discord = text(input.discord, 40).replace(/^@?/, '@').replace(/^@$/, '');
  let slug = cleanSlug(input.slug || robloxName || discord || name);
  if (!slug) throw new Error('Pick a link for the contract.');
  if (slug === adminPath() || RESERVED.has(slug)) slug += '-order';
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
    friend: (link => link ? { url: link, acceptedAt: null } : null)(friendLink(input.friend)),
    dev: isDev(roblox),
    pass: null, signature: null, payment: null,
  };
  c.terms = terms(c);
  await reserve(c, contracts);
  await set(key(slug), c);
  await set(INDEX, [slug, ...((await get(INDEX)) || []).filter(s => s !== slug)]);
  return c;
}

// ---------- /custom: the customer picks the amount, and whether it's an order or a donation ----------
const rand = () => Math.random().toString(36).slice(2, 6);
export async function createCustom(input, ip) {
  const kind = input.kind === 'donation' ? 'donation' : 'order';
  const gross = Math.round(Number(input.amount));
  if (!Number.isFinite(gross) || gross < 10) throw new Error('Enter an amount of at least 10 R$.');
  if (gross > 100000) throw new Error('For more than 100,000 R$, message Vance on Discord first.');
  const name = text(input.name, 80);
  if (!name) throw new Error('Add your name.');
  const title = kind === 'order' ? text(input.title, 120) : 'Donation';
  if (!title) throw new Error('Say what the order is for.');
  // Counted only once the form is filled in properly, so typos don't use up tries
  if ((await hit('rl:custom:' + ip, 3600)) > 6) throw new Error('That’s a lot of payments in a row. Wait a bit, or message Vance on Discord.');

  const robloxName = text(input.roblox, 40).replace(/^@/, '');
  let roblox = null;
  if (robloxName) {
    roblox = await lookupUser(robloxName);
    if (!roblox) throw new Error(`There’s no Roblox account called “${robloxName}”.`);
  }
  const discord = text(input.discord, 40).replace(/^@?/, '@').replace(/^@$/, '');
  const contracts = await expireStale(await all());
  const taken = new Set(contracts.map(c => c.slug));
  const base = cleanSlug(robloxName || discord || name).slice(0, 30) || kind;
  let slug; do { slug = `${base}-${rand()}`; } while (taken.has(slug) || slug === adminPath());

  const c = {
    slug,
    number: await next('seq'),
    kind, custom: true,
    status: kind === 'donation' ? 'signed' : 'open', // a donation has nothing to sign: straight to paying
    createdAt: new Date().toISOString(),
    customer: { name, discord, roblox: roblox?.name || '', robloxId: roblox?.id || '' },
    order: {
      title,
      items: kind === 'order' ? text(input.items, 2000).split('\n').map(s => s.replace(/^[-•*]\s*/, '').trim()).filter(Boolean).slice(0, 20) : [],
      revisions: null, delivery: '', extra: '',
      note: kind === 'donation' ? text(input.note, 300) : '',
    },
    // They choose what they pay; Vance gets that less Roblox's 30%
    price: { net: Math.floor(gross * 0.7), gross },
    dev: isDev(roblox),
    pass: null, signature: null, payment: null,
  };
  c.terms = kind === 'order' ? terms(c) : [];
  try { await reserve(c, contracts); }
  catch { throw new Error('Every payment slot is in use right now. Try again in a few hours, or message Vance on Discord.'); }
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

// After signing: they've opened the link and accepted the trusted friend request, so the gamepass can show
export async function acceptFriend(slug) {
  const c = await one(slug); if (!c) throw new Error('No such contract.');
  if (!c.friend) throw new Error('This contract has no friend request.');
  if (c.status === 'open') throw new Error('Sign it first.');
  if (c.status !== 'signed') return c;
  if (!c.friend.acceptedAt) { c.friend.acceptedAt = new Date().toISOString(); await save(c); }
  return c;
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
  if (c.status !== 'signed') throw new Error(c.status === 'open' ? 'Sign it first.' : 'This can’t be paid any more.');
  c.status = 'paid'; c.payment = { at: new Date().toISOString(), method: 'dev' };
  await release(c);
  return save(c);
}

// What the customer's page gets: no IP or device, and the gamepass only once they've signed.
export function publicView(c) {
  const friendOk = !c.friend || Boolean(c.friend.acceptedAt);
  const showPass = (c.status === 'signed' && friendOk) || c.status === 'paid';
  return {
    slug: c.slug, number: c.number, status: c.status, createdAt: c.createdAt, dev: Boolean(c.dev),
    kind: c.kind || 'order', custom: Boolean(c.custom), holdUntil: c.custom ? new Date(Date.parse(c.createdAt) + HOLD_MS).toISOString() : null,
    customer: { name: c.customer.name, discord: c.customer.discord, roblox: c.customer.roblox },
    order: c.order, price: c.price, terms: c.terms,
    friend: c.friend ? { url: c.friend.url, accepted: Boolean(c.friend.acceptedAt) } : null,
    pass: showPass && c.pass ? { id: c.pass.id, url: passUrl(c.pass.id) } : null,
    signature: c.signature ? { name: c.signature.name, image: c.signature.image, at: c.signature.at } : null,
    payment: c.payment ? { at: c.payment.at } : null,
  };
}
