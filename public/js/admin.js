// Admin: Jet PDP's password page, then the contracts, the gamepasses and making new contracts.
import { app, h, $, $$, R, when, day, no, api, glow, reveal, withTax } from './app.js';

const css = h('link', { rel: 'stylesheet', href: '/css/admin.css' });
document.head.append(css);
document.title = 'Contracts · Vance Creative Enterprises';

let state = { contracts: [], passes: [], setup: {} };

export default function start({ authed }) { authed ? dashboard() : gate(); }

// ---------- Password page (Jet PDP's: the form on one side, a big picture on the other) ----------
function gate() {
  document.body.classList.add('gated');
  const pw = h('input', { name: 'password', id: 'vce-admin-password', type: 'password', placeholder: 'Enter password', autocomplete: 'current-password', autofocus: true, required: true });
  // A fixed username, so password managers save this as its own login for this site and never offer (or compare
  // against) passwords from other sites such as Roblox or Google
  const user = h('input', { type: 'text', name: 'username', autocomplete: 'username', value: 'vce-contracts-admin', readonly: true, hidden: true, tabindex: -1, 'aria-hidden': 'true' });
  const eye = h('button', { type: 'button', class: 'gate__eye', 'aria-label': 'Show password', onclick: () => {
    const show = pw.type === 'password'; pw.type = show ? 'text' : 'password';
    eye.setAttribute('aria-label', show ? 'Hide password' : 'Show password'); eye.innerHTML = eyeIcon(show);
  }, html: eyeIcon(false) });
  const field = h('span', { class: 'gate__field' }, pw, eye);
  const err = h('p', { class: 'gate__error', role: 'alert', id: 'gate-error' });
  const remember = h('input', { type: 'checkbox', name: 'remember' });
  const go = h('button', { type: 'submit', class: 'gate__submit gate-in', style: '--d:5' }, 'Enter');
  pw.addEventListener('input', () => { field.classList.remove('is-error'); err.textContent = ''; });

  const form = h('form', { class: 'gate__form', novalidate: true, onsubmit: async e => {
    e.preventDefault(); go.disabled = true;
    try {
      await api('/api/admin', { action: 'login', password: pw.value, remember: remember.checked });
      const enter = () => { document.body.classList.remove('gated'); dashboard(); };
      document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches ? document.startViewTransition(enter) : enter();
    } catch (x) {
      err.textContent = x.message; field.classList.remove('is-error'); void field.offsetWidth; field.classList.add('is-error');
      pw.select(); go.disabled = false;
    }
  } },
    user,
    h('label', { class: 'gate-in', style: '--d:3' }, h('span', { class: 'gate__label' }, 'Password'), field),
    err,
    h('label', { class: 'gate__check gate-in', style: '--d:4' }, remember,
      h('span', { class: 'gate__box', 'aria-hidden': 'true', html: '<svg viewBox="0 0 16 16" width="12" height="12"><path d="M3.5 8.4 6.6 11.4 12.5 4.8"/></svg>' }),
      h('span', {}, 'Keep me signed in on this device')),
    go);

  app.replaceChildren(h('div', { class: 'gate' },
    h('section', { class: 'gate__side' }, h('div', { class: 'gate__form-wrap' },
      h('span', { class: 'logo-ink gate__logo', 'aria-hidden': 'true' }),
      h('h1', { class: 'gate__title gate-in', style: '--d:1' }, 'Contracts'),
      h('p', { class: 'gate__lede gate-in', style: '--d:2' }, 'Vance’s own admin page for order contracts. Customers never need a password here, and this site never asks for a Roblox, Discord or Google login.'),
      form)),
    h('section', { class: 'gate__photo', 'aria-hidden': 'true' }, h('img', { src: '/assets/gate.webp', alt: '' }))));
  pw.focus();
}
const eyeIcon = off => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="2.8"/>${off ? '<path d="M4 4l16 16"/>' : ''}</svg>`;

// ---------- Dashboard ----------
const STATUS = { open: 'Waiting to sign', signed: 'Signed, not paid', paid: 'Paid', cancelled: 'Cancelled', expired: 'Expired' };
// Made by the customer on /custom rather than by you
const kindTag = c => c.kind === 'donation' ? h('em', { class: 'devtag kindtag' }, 'Donation') : c.custom ? h('em', { class: 'devtag kindtag' }, 'Custom') : null;
const link = slug => `${location.origin}/${slug}`;

async function load() {
  const [a, b] = await Promise.all([api('/api/admin', { action: 'list' }), api('/api/admin', { action: 'passes' })]);
  state = { contracts: a.contracts, setup: a.setup, passes: b.passes };
}

async function dashboard() {
  app.replaceChildren(h('div', { class: 'loading' }));
  try { await load(); } catch (x) { if (x.status === 401) return gate(); app.replaceChildren(h('p', { class: 'err' }, x.message)); return; }
  draw();
  // Keep the list fresh while it's open (signed contracts get a payment check each time)
  clearInterval(dashboard.t);
  dashboard.t = setInterval(async () => { if (document.hidden || $('.sheet')) return; try { await load(); draw(true); } catch {} }, 20000);
}

function draw(quiet = false) {
  const c = state.contracts;
  const count = s => c.filter(x => x.status === s).length;
  const earned = c.filter(x => x.status === 'paid').reduce((n, x) => n + x.price.net, 0);
  const warn = [];
  if (!state.setup.reprice) warn.push('The Roblox API key isn’t set, so gamepass prices won’t change on Roblox yet. Add ROBLOX_API_KEY.');
  if (!state.setup.database) warn.push('No database is connected, so nothing can be saved. Add Upstash Redis in Vercel’s Storage tab.');

  const head = h('header', { class: 'head' },
    quiet ? h('h1', {}, 'Contracts', ' ', h('span', { class: 'g' }, 'and payments.')) : glow(h('h1', {}, 'Contracts', ' ', h('span', { class: 'g' }, 'and payments.'))),
    h('div', { class: 'head-r' },
      h('button', { class: 'btn dark', type: 'button', onclick: () => newContract() }, 'New contract'),
      h('button', { class: 'btn light', type: 'button', onclick: async () => { await api('/api/admin', { action: 'logout' }); clearInterval(dashboard.t); gate(); } }, 'Sign out')));

  app.replaceChildren(
    head,
    warn.length ? h('div', { class: 'warn' }, warn.map(w => h('p', {}, w))) : null,
    h('section', { class: 'stats' },
      stat('Waiting to sign', count('open')), stat('Signed, not paid', count('signed')), stat('Paid', count('paid')), stat('Earned', `${R(earned)} R$`)),
    h('section', { class: 'sec' }, h('h2', {}, 'Gamepasses', ' ', h('span', { class: 'g' }, `${state.passes.filter(p => !p.holder).length} free.`)), passGrid()),
    h('section', { class: 'sec' }, h('h2', {}, 'Every contract', ' ', h('span', { class: 'g' }, c.length ? `${c.length} so far.` : 'none yet.')), table()));
  if (!quiet) reveal();
}

const stat = (label, value) => h('div', { class: 'panel stat' }, h('b', {}, String(value)), h('span', {}, label));

function passGrid() {
  return h('div', { class: 'passes' }, state.passes.map(p => h('a', { class: `panel pass${p.holder ? ' busy' : ''}`, href: p.url, target: '_blank', rel: 'noopener' },
    h('span', { class: 'pass-name' }, p.name || `Gamepass ${p.id}`),
    h('b', {}, p.price == null ? '—' : `${R(p.price)} R$`),
    h('span', { class: 'pass-state' }, p.holder ? `On /${p.holder.slug}` : p.forSale ? 'Free (still on sale)' : 'Free'),
    h('span', { class: 'pass-id' }, `${p.id} · ${p.sales ?? 0} sold`))));
}

function table() {
  if (!state.contracts.length) return h('div', { class: 'panel empty-list' }, h('p', {}, 'Make your first contract and send the customer its link.'), h('button', { class: 'btn dark', type: 'button', onclick: () => newContract() }, 'New contract'));
  return h('div', { class: 'list' }, state.contracts.map(c => h('button', { type: 'button', class: 'row', onclick: () => details(c.slug) },
    h('span', { class: 'who' }, h('b', {}, c.customer.name, kindTag(c), c.dev ? h('em', { class: 'devtag' }, 'Dev') : null), h('span', {}, [c.customer.discord, c.customer.roblox].filter(Boolean).join(' · ') || '—')),
    h('span', { class: 'what' }, c.order.title),
    h('span', { class: 'amt' }, `${R(c.price.gross)} R$`),
    h('span', { class: `st st-${c.status}` }, h('i'), STATUS[c.status]),
    h('span', { class: 'date' }, day(c.createdAt)))));
}

// ---------- Sheets (a panel sliding in from the right) ----------
function sheet(title, body, onClose) {
  const close = () => { wrap.classList.add('out'); setTimeout(() => { wrap.remove(); onClose?.(); }, 380); document.removeEventListener('keydown', esc); };
  const esc = e => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', esc);
  const wrap = h('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
    h('div', { class: 'sheet-bg', onclick: close }),
    h('div', { class: 'sheet-in' },
      h('div', { class: 'sheet-top' }, h('h2', {}, title), h('button', { class: 'btn light small', type: 'button', onclick: close }, 'Close')),
      body));
  document.body.append(wrap);
  return { close, wrap };
}

function copyBtn(text, label = 'Copy link') {
  const b = h('button', { class: 'btn light small', type: 'button', onclick: async () => {
    try { await navigator.clipboard.writeText(text); b.textContent = 'Copied'; } catch { prompt('Copy this:', text); }
    setTimeout(() => (b.textContent = label), 1600);
  } }, label);
  return b;
}

function details(slug) {
  const c = state.contracts.find(x => x.slug === slug); if (!c) return;
  const err = h('p', { class: 'err', role: 'alert' });
  const act = (label, action, opts = {}) => h('button', { class: `btn ${opts.dark ? 'dark' : 'light'} small${opts.danger ? ' danger' : ''}`, type: 'button', onclick: async e => {
    if (opts.confirm && !confirm(opts.confirm)) return;
    e.currentTarget.disabled = true; err.textContent = '';
    try {
      const r = await api('/api/admin', { action, slug });
      await load(); draw(true); s.close();
      if (action !== 'delete') setTimeout(() => details(slug), 400);
      if (action === 'check' && r.contract?.status !== 'paid') setTimeout(() => alert('No payment yet. Roblox shows no new sale of that gamepass and the customer’s inventory doesn’t have it.'), 500);
    } catch (x) { err.textContent = x.message; e.currentTarget.disabled = false; }
  } }, label);

  const kv = (k, v) => v ? h('div', { class: 'kv' }, h('span', {}, k), h('span', {}, v)) : null;
  const sig = c.signature;
  const payHow = { sale: 'Roblox showed a new sale of the gamepass', inventory: 'The gamepass showed up in their Roblox inventory', manual: 'Marked paid by you', dev: 'Marked paid on the contract page (dev mode)' };
  const body = h('div', { class: 'sheet-body' },
    h('div', { class: 'linkbox' }, h('a', { href: link(c.slug), target: '_blank', rel: 'noopener' }, link(c.slug).replace(/^https?:\/\//, '')), copyBtn(link(c.slug))),
    h('p', { class: `st st-${c.status} big` }, h('i'), STATUS[c.status], kindTag(c), c.dev ? h('em', { class: 'devtag' }, 'Dev mode') : null),
    h('div', { class: 'group' }, h('h3', {}, 'Order'),
      kv('Contract', no(c.number)), kv('Title', c.order.title),
      kv('Included', c.order.items.join(', ')), kv('Revisions', String(c.order.revisions)), kv('Delivery', c.order.delivery), kv('Extra terms', c.order.extra),
      kv('You get', `${R(c.price.net)} R$`), kv('They pay', `${R(c.price.gross)} R$`), kv('Made', when(c.createdAt))),
    h('div', { class: 'group' }, h('h3', {}, 'Customer'),
      kv('Name', c.customer.name), kv('Discord', c.customer.discord),
      c.friend ? h('div', { class: 'kv' }, h('span', {}, 'Trusted friend'), h('a', { href: c.friend.url, target: '_blank', rel: 'noopener' }, c.friend.acceptedAt ? `Accepted ${when(c.friend.acceptedAt)}` : 'Not accepted yet')) : null,
      c.customer.roblox ? h('div', { class: 'kv' }, h('span', {}, 'Roblox'), h('a', { href: `https://www.roblox.com/users/${c.customer.robloxId}/profile`, target: '_blank', rel: 'noopener' }, c.customer.roblox)) : null),
    h('div', { class: 'group' }, h('h3', {}, 'Signature'),
      sig ? [
        sig.image ? h('img', { class: 'sig', src: sig.image, alt: `Signature of ${sig.name}` }) : null,
        kv('Typed name', sig.name), kv('Signed', when(sig.at)), kv('IP address', sig.ip), kv('Device', sig.ua),
      ] : h('p', { class: 'muted' }, 'Not signed yet.')),
    h('div', { class: 'group' }, h('h3', {}, 'Payment'),
      c.payment ? [kv('Paid', when(c.payment.at)), kv('How we know', payHow[c.payment.method] || c.payment.method)] : h('p', { class: 'muted' }, c.status === 'cancelled' ? 'Cancelled before payment.' : c.status === 'expired' ? 'Expired unpaid: the gamepass was freed up.' : 'Not paid yet.'),
      c.pass ? h('div', { class: 'kv' }, h('span', {}, 'Gamepass'), h('a', { href: `https://www.roblox.com/game-pass/${c.pass.id}`, target: '_blank', rel: 'noopener' }, `${c.pass.name || c.pass.id}`)) : null,
      c.pass && (c.status === 'open' || c.status === 'signed') && !c.pass.priced ? h('p', { class: 'warn-inline' }, 'This gamepass’s price wasn’t changed on Roblox (no API key). Set it by hand or add the key and press “Set price again”.') : null,
      c.releaseError ? h('p', { class: 'warn-inline' }, c.releaseError) : null),
    h('div', { class: 'actions' },
      c.status === 'signed' ? act('Check payment now', 'check', { dark: true }) : null,
      c.status === 'open' || c.status === 'signed' ? act('Set price again', 'reprice') : null,
      c.status !== 'paid' && c.status !== 'cancelled' && c.status !== 'expired' ? act('Mark as paid', 'paid', { confirm: `Mark ${c.customer.name}’s contract as paid? Only do this if you’ve checked the Robux arrived.` }) : null,
      c.status === 'open' || c.status === 'signed' ? act('Cancel contract', 'cancel', { danger: true, confirm: 'Cancel this contract? The link stops working for payment and its gamepass is freed up.' }) : null,
      c.status === 'cancelled' || c.status === 'expired' || c.status === 'paid' ? act('Delete', 'delete', { danger: true, confirm: 'Delete this contract for good? Its signature and receipt go with it. This can’t be undone.' }) : null),
    err);
  const s = sheet(`${c.customer.name} · ${no(c.number)}`, body);
}

// ---------- New contract ----------
function newContract() {
  const f = {};
  const input = (name, label, attrs = {}, hint) => {
    f[name] = h(attrs.rows ? 'textarea' : 'input', { class: 'input', name, ...attrs });
    return h('label', { class: 'field' }, h('span', {}, label), f[name], hint ? h('small', {}, hint) : null);
  };
  const gross = h('b', {}, '—');
  const slugPre = h('span', { class: 'pre' }, location.host + '/');
  const err = h('p', { class: 'err', role: 'alert' });
  const go = h('button', { class: 'btn dark', type: 'submit' }, 'Make contract');
  let slugTouched = false;

  const form = h('form', { class: 'nc', novalidate: true, onsubmit: async e => {
    e.preventDefault(); err.textContent = ''; go.disabled = true; go.textContent = 'Setting the gamepass price…';
    const body = Object.fromEntries(Object.entries(f).map(([k, el]) => [k, el.value]));
    try { localStorage.setItem('vce-friend-link', f.friend.value.trim()); } catch {}
    try {
      const r = await api('/api/admin', { action: 'create', ...body });
      await load(); draw(true); s.close();
      setTimeout(() => made(r.contract), 400);
    } catch (x) { err.textContent = x.message; go.disabled = false; go.textContent = 'Make contract'; }
  } },
    h('div', { class: 'nc-group' }, h('h3', {}, 'Customer'),
      input('name', 'Name', { placeholder: 'What they go by', maxlength: 80, required: true }),
      h('div', { class: 'two' },
        input('discord', 'Discord', { placeholder: '@username', maxlength: 40 }),
        input('roblox', 'Roblox username', { placeholder: 'Used to spot their purchase', maxlength: 40 })),
      h('label', { class: 'field' }, h('span', {}, 'Contract link'),
        h('span', { class: 'slug' }, slugPre, (f.slug = h('input', { class: 'input', name: 'slug', placeholder: 'their-username', maxlength: 40 }))),
        h('small', {}, 'Filled in from their username. Letters, numbers and dashes.')),
      input('friend', 'Trusted friend link (optional)', { type: 'url', placeholder: 'https://www.roblox.com/…', maxlength: 400, autocomplete: 'off', value: localStorage.getItem('vce-friend-link') || '' },
        'After signing, they open this and accept your trusted friend request before the gamepass shows. Remembered for next time; clear it to skip the step.')),
    h('div', { class: 'nc-group' }, h('h3', {}, 'Order'),
      input('title', 'What it is', { placeholder: 'A logo and server banner', maxlength: 120, required: true }),
      input('items', 'What’s included, one per line', { rows: 4, placeholder: 'Logo in 3 colourways\nDiscord server banner\nSource files' }),
      h('div', { class: 'two' },
        input('revisions', 'Revision rounds', { type: 'number', min: 0, max: 20, value: 2 }),
        input('delivery', 'Delivery', { placeholder: 'within 5 days', maxlength: 80 }))),
    h('div', { class: 'nc-group' }, h('h3', {}, 'Price'),
      h('div', { class: 'two' },
        input('net', 'You get (R$)', { type: 'number', min: 1, inputmode: 'numeric', placeholder: '450', required: true }),
        h('div', { class: 'field' }, h('span', {}, 'Gamepass price, with Roblox’s 30%'), h('div', { class: 'gross' }, gross, h('span', {}, 'R$')))),
      input('extra', 'Anything else agreed (optional)', { rows: 3, maxlength: 1200, placeholder: 'Shows up in the contract as its own term.' })),
    h('div', { class: 'nc-go' }, go, err));

  f.net.addEventListener('input', () => { const n = Math.round(Number(f.net.value)); gross.textContent = n > 0 ? R(withTax(n)) : '—'; });
  const autoslug = () => { if (slugTouched) return; f.slug.value = (f.roblox.value || f.discord.value || f.name.value).toLowerCase().replace(/^@/, '').replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40); };
  [f.name, f.discord, f.roblox].forEach(el => el.addEventListener('input', autoslug));
  f.slug.addEventListener('input', () => { slugTouched = !!f.slug.value; });
  const s = sheet('New contract', form);
  setTimeout(() => f.name.focus(), 350);
}

function made(c) {
  const body = h('div', { class: 'sheet-body made' },
    h('p', { class: 'made-big' }, 'Send them this link.'),
    h('div', { class: 'linkbox' }, h('a', { href: link(c.slug), target: '_blank', rel: 'noopener' }, link(c.slug).replace(/^https?:\/\//, '')), copyBtn(link(c.slug))),
    h('div', { class: 'group' },
      h('div', { class: 'kv' }, h('span', {}, 'Gamepass'), h('span', {}, `${c.pass.name || c.pass.id}`)),
      h('div', { class: 'kv' }, h('span', {}, 'Set to'), h('span', {}, `${R(c.price.gross)} R$ (you get ${R(c.price.net)} R$)`)),
      !c.pass.priced ? h('p', { class: 'warn-inline' }, 'The Roblox API key isn’t set, so the price wasn’t changed on Roblox. Change it by hand for now.') : null,
      c.dev ? h('p', { class: 'muted', style: 'margin-top:10px' }, 'Dev mode: this is your own Roblox account, so the contract page has a “Mark as paid” button.') : null),
    h('div', { class: 'actions' }, h('a', { class: 'btn dark small', href: link(c.slug), target: '_blank', rel: 'noopener' }, 'Open contract')));
  sheet('Contract made', body);
}
