// The customer's contract: the order, the terms, sign, pay with the gamepass, then the receipt prints.
import { app, h, $, R, when, day, no, api, glow, reveal, showEmpty, MAIN } from './app.js';

let C, SLUG, poll = 0;
const gift = () => C.kind === 'donation';
const needFriend = () => Boolean(C.friend && !C.friend.accepted);

export default function show(contract, slug) {
  C = contract; SLUG = slug;
  document.title = gift() ? 'Donation · Vance Creative Enterprises' : `${C.order.title} · Order contract · Vance Creative Enterprises`;
  if (C.status === 'cancelled') return showEmpty(gift() ? 'This donation was cancelled.' : 'This contract was cancelled.', 'It can’t be paid any more. Ask on Discord if you still want to.');
  if (C.status === 'expired') return showEmpty('This payment link expired.', 'It wasn’t paid in time, so the gamepass went to someone else. Start a new one and it’s yours again.', ['Start a new payment', '/custom']);
  render();
}

function render(justPaid = false) {
  clearTimeout(poll);
  if (C.status === 'paid') { app.replaceChildren(paidView(justPaid)); reveal(); return; }
  app.replaceChildren(...[
    head(),
    summary(),
    gift() ? null : h('section', { class: 'sec' }, glow(h('h2', {}, 'The terms', ' ', h('span', { class: 'g' }, `${C.terms.length} of them.`))), terms()),
    gift() ? null : C.status === 'open' ? signView() : signedView(),
    C.status === 'signed' ? (needFriend() ? friendView() : payView()) : null,
  ].filter(Boolean));
  reveal();
  if (C.status === 'signed' && !needFriend()) watch();
}

function head() {
  if (gift()) return h('header', { class: 'head' },
    glow(h('h1', {}, 'A donation', ' ', h('span', { class: 'g' }, `from ${C.customer.name}.`))),
    h('p', { class: 'rv' }, 'Thank you for supporting the work. Buy the gamepass below and this page updates by itself once the payment goes through.'));
  const lede = C.status === 'open'
    ? 'Read it through, then sign at the bottom with your name. Once it’s signed, the gamepass to pay with shows up here. No login needed.'
    : needFriend() ? 'Signed. Accept Vance’s trusted friend request on Roblox below, then the gamepass to pay with shows up.'
    : 'Signed. Buy the gamepass below and this page updates by itself once the payment goes through.';
  return h('header', { class: 'head' },
    glow(h('h1', {}, C.order.title, ' ', h('span', { class: 'g' }, `for ${C.customer.name}.`))),
    h('p', { class: 'rv' }, lede));
}

function summary() {
  const fact = (label, body) => h('div', { class: 'fact' }, h('b', {}, label), body);
  const parties = [C.customer.name, C.customer.discord, C.customer.roblox && `Roblox: ${C.customer.roblox}`].filter(Boolean);
  return h('section', { class: 'summary rv' },
    h('div', { class: 'panel facts' },
      gift() && C.order.note ? fact('Message', h('p', {}, C.order.note)) : null,
      C.order.items.length ? fact('What’s included', h('ul', {}, C.order.items.map(i => h('li', {}, i)))) : null,
      gift() || C.order.revisions == null ? null : fact('Revisions', h('p', {}, C.order.revisions ? `${C.order.revisions} round${C.order.revisions === 1 ? '' : 's'}` : 'None included')),
      C.order.delivery ? fact('Delivery', h('p', {}, `${C.order.delivery} after payment`)) : null,
      fact(gift() ? 'From' : 'Between', h('div', { class: 'parties' }, ...(gift() ? [] : [h('span', {}, 'Vance Creative Enterprises'), h('span', {}, 'and')]), ...parties.map(p => h('span', {}, p)))),
      h('div', { class: 'parties' }, h('span', {}, `${gift() ? 'Donation' : 'Contract'} ${no(C.number)}`), h('span', {}, day(C.createdAt)))),
    h('div', { class: 'panel price' },
      h('div', {},
        h('div', { class: 'big' }, R(C.price.gross), h('small', {}, 'R$')),
        h('p', { style: 'margin-top:12px' }, gift() ? 'Paid through one Roblox gamepass.' : 'Paid upfront, in full, through one Roblox gamepass.')),
      h('div', { class: 'split' },
        h('div', {}, h('span', {}, 'To Vance'), h('span', {}, `${R(C.price.net)} R$`)),
        h('div', {}, h('span', {}, 'Roblox’s 30% cut'), h('span', {}, `${R(C.price.gross - C.price.net)} R$`)),
        h('div', {}, h('span', {}, 'You pay'), h('span', {}, `${R(C.price.gross)} R$`)))));
}

function terms() {
  return h('ol', { class: 'terms' }, C.terms.map((t, i) =>
    h('li', { class: 'rv' }, h('span', { class: 'num' }, String(i + 1).padStart(2, '0')), h('h3', {}, t.h), h('p', {}, t.p))));
}

// ---------- Signing ----------
function signView() {
  const name = h('input', { class: 'input', id: 'signName', autocomplete: 'name', placeholder: 'Your full name', maxlength: 80, required: true });
  const agree = h('input', { type: 'checkbox', id: 'agree' });
  const err = h('p', { class: 'err', role: 'alert' });
  const pad = signaturePad();
  const go = h('button', { class: 'btn dark', type: 'submit' }, 'Sign contract');
  const form = h('form', { class: 'signbox', novalidate: true, onsubmit: async e => {
    e.preventDefault(); err.textContent = '';
    if (name.value.trim().length < 2) { err.textContent = 'Type your name to sign.'; name.focus(); return; }
    if (!agree.checked) { err.textContent = 'Tick the box to agree to the terms.'; return; }
    go.disabled = true; go.textContent = 'Signing…';
    try {
      const r = await api('/api/contract', { slug: SLUG, name: name.value, image: pad.data(), agree: true });
      C = r.contract; render();
      $('#pay')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (x) { err.textContent = x.message; go.disabled = false; go.textContent = 'Sign contract'; }
  } },
    h('div', { class: 'panel field' }, h('span', {}, 'Sign here, if you like'), pad.el),
    h('div', { class: 'panel sign-go' },
      h('label', { class: 'field' }, h('span', {}, 'Type your name to sign'), name),
      h('label', { class: 'check' }, agree,
        h('span', { class: 'box', 'aria-hidden': 'true', html: '<svg viewBox="0 0 16 16"><path d="M3.5 8.4 6.6 11.4 12.5 4.8"/></svg>' }),
        h('span', {}, `I’ve read the order and all ${C.terms.length} terms, and I agree to them.`)),
      h('div', {}, go, err)));
  return h('section', { class: 'sec', id: 'sign' }, glow(h('h2', {}, 'Sign it', ' ', h('span', { class: 'g' }, 'to lock it in.'))), form);
}

function signaturePad() {
  const canvas = h('canvas', { class: 'pad', 'aria-label': 'Signature pad: draw your signature' });
  const hint = h('span', { class: 'pad-hint' }, 'Draw with your mouse or finger');
  let ctx, drawn = false, last = null;
  const size = () => {
    const r = canvas.getBoundingClientRect(), d = devicePixelRatio || 1;
    const keep = drawn ? canvas.toDataURL() : null;
    canvas.width = r.width * d; canvas.height = r.height * d;
    ctx = canvas.getContext('2d'); ctx.scale(d, d);
    ctx.lineWidth = 2.4; ctx.lineCap = ctx.lineJoin = 'round'; ctx.strokeStyle = '#0f0f0f';
    if (keep) { const i = new Image(); i.onload = () => ctx.drawImage(i, 0, 0, r.width, r.height); i.src = keep; }
  };
  new ResizeObserver(size).observe(canvas);
  const pt = e => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  canvas.addEventListener('pointerdown', e => { canvas.setPointerCapture(e.pointerId); last = pt(e); hint.hidden = true; });
  canvas.addEventListener('pointermove', e => {
    if (!last) return;
    const p = pt(e);
    ctx.beginPath(); ctx.moveTo(...last); ctx.lineTo(...p); ctx.stroke();
    last = p; drawn = true;
  });
  const up = () => { last = null; };
  canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
  const clear = h('button', { type: 'button', class: 'pad-clear', onclick: () => { ctx.clearRect(0, 0, canvas.width, canvas.height); drawn = false; hint.hidden = false; } }, 'Clear');
  return {
    el: h('div', { class: 'pad-wrap' }, canvas, h('span', { class: 'pad-line' }), hint, clear),
    // Shrink it before sending: 600px wide is plenty for a signature
    data() {
      if (!drawn) return null;
      const w = 600, k = w / canvas.width, out = h('canvas', { width: w, height: Math.round(canvas.height * k) });
      out.getContext('2d').drawImage(canvas, 0, 0, out.width, out.height);
      return out.toDataURL('image/png');
    },
  };
}

function signedView() {
  const s = C.signature;
  return h('section', { class: 'sec' }, glow(h('h2', {}, 'Signed', ' ', h('span', { class: 'g' }, 'and agreed.'))),
    h('div', { class: 'panel signed rv', style: 'padding:clamp(22px,2.6vw,36px)' },
      s.image ? h('img', { src: s.image, alt: `Signature of ${s.name}` }) : null,
      h('div', {}, h('p', { class: 'who' }, s.name), h('p', { class: 'when' }, `Signed ${when(s.at)}`))));
}

// ---------- Trusted friend, between signing and paying ----------
function friendView() {
  const err = h('p', { class: 'err', role: 'alert' });
  const done = h('button', { class: 'btn light', type: 'button', disabled: true, onclick: async () => {
    done.disabled = true; err.textContent = '';
    try {
      const r = await api('/api/contract', { slug: SLUG, action: 'friend' });
      C = r.contract; render();
      $('#pay')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (x) { err.textContent = x.message; done.disabled = false; }
  } }, 'I’ve accepted it');
  const open = h('a', { class: 'btn dark', href: C.friend.url, target: '_blank', rel: 'noopener', onclick: () => { done.disabled = false; } }, 'Open the friend request');
  return h('section', { class: 'sec', id: 'friend' }, glow(h('h2', {}, 'Add Vance', ' ', h('span', { class: 'g' }, 'as a trusted friend.'))),
    h('div', { class: 'pay rv' },
      h('div', { class: 'panel' },
        h('ol', { class: 'steps' },
          h('li', {}, 'Open the friend request on Roblox, signed in as ' + (C.customer.roblox || 'yourself') + '.'),
          h('li', {}, 'Accept Vance as a trusted friend.'),
          h('li', {}, 'Come back and press “I’ve accepted it”. The gamepass to pay with shows up next.')),
        h('div', { class: 'friend-go' }, open, done), err),
      h('div', { class: 'panel waiting' },
        h('p', {}, 'Being trusted friends lets the gamepass purchase go through without Roblox’s limits getting in the way.'),
        h('p', { class: 'safe' }, 'The link opens on roblox.com. This page never asks for your Roblox password, cookie or any login.'))));
}

// ---------- Paying ----------
function payView() {
  return h('section', { class: 'sec', id: 'pay' }, glow(h('h2', {}, 'Pay', ' ', h('span', { class: 'g' }, 'with the gamepass.'))),
    h('div', { class: 'pay rv' },
      h('div', { class: 'panel' },
        h('ol', { class: 'steps' },
          h('li', {}, 'Open the gamepass on roblox.com, signed in as ' + (C.customer.roblox || 'yourself') + '. You buy it on Roblox itself, not on this page.'),
          h('li', {}, `Check it costs ${R(C.price.gross)} R$, then buy it.`),
          h('li', {}, 'Come back here. Your receipt prints as soon as Roblox shows the purchase.')),
        h('div', { style: 'margin-top:28px' },
          h('a', { class: 'btn dark', href: C.pass.url, target: '_blank', rel: 'noopener' }, `Buy for ${R(C.price.gross)} R$`))),
      h('div', { class: 'panel waiting' },
        h('div', { class: 'live' }, h('span', { class: 'dot', 'aria-hidden': 'true' }), 'Waiting for your payment'),
        h('p', { id: 'payNote' }, 'This checks with Roblox every few seconds, so leave the page open. It can take a minute after you buy.'),
        C.holdUntil ? h('p', {}, `The gamepass is held for you until ${when(C.holdUntil)}. After that this link expires.`) : null,
        h('p', { class: 'safe' }, 'This page never asks for your Roblox password, cookie or any login. If anything does, it isn’t Vance.'),
        C.dev ? devBox() : null)));
}

// Dev mode (Vance's own account): Roblox can't show a purchase of your own gamepass, so skip ahead by hand
function devBox() {
  const err = h('p', { class: 'err', role: 'alert' });
  const b = h('button', { class: 'btn dark small', type: 'button', onclick: async () => {
    b.disabled = true; err.textContent = '';
    try { const r = await api('/api/contract', { slug: SLUG, action: 'devpaid' }); C = r.contract; render(true); window.scrollTo({ top: 0, behavior: 'smooth' }); }
    catch (x) { err.textContent = x.message; b.disabled = false; }
  } }, 'Mark as paid');
  return h('div', { class: 'dev' },
    h('p', {}, h('b', {}, 'Dev mode. '), 'This contract is for your own Roblox account, which already owns every gamepass, so the purchase can’t be spotted. The gamepass was still repriced as normal.'),
    b, err);
}

function watch() {
  let tries = 0;
  const tick = async () => {
    tries++;
    try {
      const r = await api(`/api/contract?slug=${encodeURIComponent(SLUG)}`);
      if (r.contract?.status === 'paid') { C = r.contract; render(true); window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
      if (r.contract?.status === 'expired' || r.contract?.status === 'cancelled') { show(r.contract, SLUG); return; }
    } catch {}
    if (tries === 40) { const n = $('#payNote'); if (n) n.textContent = 'Still nothing from Roblox. If you’ve bought it, message Vance on Discord and it’ll be sorted by hand.'; }
    poll = setTimeout(tick, document.hidden ? 15000 : 5000);
  };
  poll = setTimeout(tick, 4000);
}

// ---------- Paid: emoji, then the receipt prints out ----------
function paidView(justPaid) {
  const party = h('div', { class: 'party', 'aria-hidden': 'true' });
  const img = h('img', { src: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f389/512.webp', alt: '', width: 132, height: 132 });
  img.onerror = () => party.replaceChildren(h('span', { class: 'fallback' }, '🎉'));
  party.append(img);

  const rec = receipt();
  const printer = h('div', { class: 'printer' }, h('div', { class: 'slot' }, h('span', { class: 'led' })), h('div', { class: 'feed' }, rec));
  const actions = h('div', { class: 'receipt-actions' },
    h('button', { class: 'btn dark', type: 'button', onclick: downloadReceipt }, 'Download receipt'),
    h('a', { class: 'btn light', href: MAIN + '/#/work' }, 'See past work'));
  const wrap = h('section', { class: 'paid printing' },
    party,
    glow(h('h1', {}, justPaid ? 'Paid. Thank you!' : 'Paid in full.')),
    h('p', {}, gift() ? 'Your donation came through. Thank you for supporting the work.' : `Your order is locked in. Vance will be in touch on Discord${C.customer.discord ? ` (${C.customer.discord})` : ''} to start.`),
    printer, actions);
  rec.addEventListener('animationend', () => { printer.classList.add('done'); wrap.classList.add('printed'); });
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) wrap.classList.add('printed');
  return wrap;
}

function receiptRows() {
  return [
    ['Receipt', no(C.number)],
    ['Paid', when(C.payment.at)],
    ['Customer', C.customer.name],
    C.customer.discord && ['Discord', C.customer.discord],
    C.customer.roblox && ['Roblox', C.customer.roblox],
    gift() ? ['For', 'Donation'] : ['Order', C.order.title],
    ...C.order.items.map(i => ['', i]),
    !gift() && C.order.revisions != null && ['Revisions', C.order.revisions ? String(C.order.revisions) : 'None'],
    C.order.delivery && ['Delivery', C.order.delivery],
    'hr',
    ['To Vance', `${R(C.price.net)} R$`],
    ['Roblox’s 30% cut', `${R(C.price.gross - C.price.net)} R$`],
    ['Gamepass', C.pass ? String(C.pass.id) : '—'],
  ].filter(Boolean);
}

function receipt() {
  const zig = [];
  for (let i = 0; i <= 40; i++) zig.push(`${(i / 40) * 100}% ${i % 2 ? 0 : 100}%`);
  return h('div', { class: 'receipt' },
    h('span', { class: 'logo-ink', 'aria-hidden': 'true' }),
    h('p', { class: 'r-sub' }, 'Vance Creative Enterprises'),
    h('hr'),
    receiptRows().map(r => r === 'hr' ? h('hr') : h('div', { class: 'row' }, h('span', {}, r[0]), h('span', {}, r[1]))),
    h('hr'),
    h('div', { class: 'row total' }, h('span', {}, 'Total'), h('span', {}, `${R(C.price.gross)} R$`)),
    h('p', { class: 'thanks' }, gift() ? 'Thanks for the support!' : 'Thanks for ordering!'),
    h('span', { class: 'stamp' }, 'PAID'),
    h('span', { class: 'zig', style: `--zig: polygon(0 100%, ${zig.join(', ')}, 100% 100%)` }));
}

// The same receipt drawn onto a canvas and saved as a PNG
async function downloadReceipt() {
  await document.fonts.ready;
  const W = 560, P = 36, rows = receiptRows(), k = 2;
  const lineH = 28;
  const H = 180 + rows.length * lineH + 150;
  const cv = h('canvas', { width: W * k, height: H * k });
  const c = cv.getContext('2d'); c.scale(k, k);
  c.fillStyle = '#fff'; c.fillRect(0, 0, W, H);
  // Wordmark (white PNG, tinted to ink)
  const logo = await new Promise(res => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = '/assets/wordmark.png'; });
  if (logo) {
    const lw = 150, lh = lw * logo.height / logo.width, t = document.createElement('canvas');
    t.width = lw * k; t.height = lh * k;
    const tc = t.getContext('2d'); tc.drawImage(logo, 0, 0, t.width, t.height);
    tc.globalCompositeOperation = 'source-in'; tc.fillStyle = '#0f0f0f'; tc.fillRect(0, 0, t.width, t.height);
    c.drawImage(t, (W - lw) / 2, P, lw, lh);
  }
  const font = (w, s) => `${w} ${s}px "Inter Tight", system-ui, sans-serif`;
  c.textAlign = 'center'; c.fillStyle = '#636363'; c.font = font(400, 14);
  c.fillText('Vance Creative Enterprises', W / 2, P + 62);
  let y = P + 96;
  const dash = () => { c.save(); c.strokeStyle = '#cfcfcf'; c.setLineDash([5, 5]); c.lineWidth = 1.5; c.beginPath(); c.moveTo(P, y); c.lineTo(W - P, y); c.stroke(); c.restore(); y += 24; };
  dash();
  for (const r of rows) {
    if (r === 'hr') { y += 4; dash(); continue; }
    c.font = font(400, 15); c.textAlign = 'left'; c.fillStyle = '#636363'; c.fillText(r[0], P, y);
    c.textAlign = 'right'; c.fillStyle = '#0f0f0f'; c.fillText(String(r[1]).slice(0, 48), W - P, y);
    y += lineH;
  }
  y += 4; dash();
  c.font = font(500, 24); c.textAlign = 'left'; c.fillText('Total', P, y + 6);
  c.textAlign = 'right'; c.fillText(`${R(C.price.gross)} R$`, W - P, y + 6);
  c.font = font(400, 16); c.textAlign = 'center'; c.fillText(gift() ? 'Thanks for the support!' : 'Thanks for ordering!', W / 2, y + 56);
  // PAID stamp
  c.save(); c.translate(W / 2, y + 108); c.rotate(-0.16); c.strokeStyle = c.fillStyle = '#1f9d55'; c.lineWidth = 2;
  c.strokeRect(-38, -16, 76, 30); c.font = font(800, 16); c.textAlign = 'center'; c.fillText('PAID', 0, 5); c.restore();
  cv.toBlob(b => {
    const a = h('a', { href: URL.createObjectURL(b), download: `VCE-receipt-${String(C.number).padStart(4, '0')}.png` });
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }, 'image/png');
}
