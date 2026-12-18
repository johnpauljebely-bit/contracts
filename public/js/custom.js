// /custom: pay Vance an amount you pick, as an order (with a contract to sign first) or a donation.
import { app, h, R, api, glow, reveal } from './app.js';

const MIN = 10, MAX = 100000;

export default function show() {
  document.title = 'Pay your own amount · Vance Creative Enterprises';
  let kind = 'order';

  const radio = (value, title, text) => h('label', { class: 'kind' },
    h('input', { type: 'radio', name: 'kind', value, checked: value === kind, onchange: () => { kind = value; sync(); } }),
    h('span', { class: 'kind-card' }, h('b', {}, title), h('span', {}, text)));

  const amount = h('input', { class: 'input', id: 'amount', type: 'number', inputmode: 'numeric', min: MIN, max: MAX, step: 1, placeholder: '500', required: true, oninput: () => price() });
  const name = h('input', { class: 'input', autocomplete: 'name', maxlength: 80, placeholder: 'Your name', required: true });
  const discord = h('input', { class: 'input', maxlength: 40, placeholder: '@yourname', autocapitalize: 'off', spellcheck: false });
  const roblox = h('input', { class: 'input', maxlength: 40, placeholder: 'Your Roblox username', autocapitalize: 'off', spellcheck: false });
  const title = h('input', { class: 'input', maxlength: 120, placeholder: 'A logo for my roleplay server' });
  const items = h('textarea', { class: 'input', maxlength: 2000, placeholder: 'What you agreed with Vance, one thing per line' });
  const note = h('textarea', { class: 'input', maxlength: 300, placeholder: 'Anything you want to say (optional)' });

  const field = (label, input, hint) => h('label', { class: 'field' }, h('span', {}, label), input, hint ? h('small', { class: 'hint' }, hint) : null);
  const orderFields = h('div', { class: 'cf-group' },
    field('What’s the order?', title),
    field('What’s included', items, 'Optional. It goes in the contract you sign next.'));
  const donationFields = h('div', { class: 'cf-group' }, field('Message', note));

  const err = h('p', { class: 'err', role: 'alert' });
  const go = h('button', { class: 'btn dark', type: 'submit' });
  const big = h('div', { class: 'big' }, '0', h('small', {}, 'R$'));
  const toVance = h('span', {}, '0 R$'), cut = h('span', {}, '0 R$'), pays = h('span', {}, '0 R$');
  const priceNote = h('p', { style: 'margin-top:12px' });

  function price() {
    const g = Math.max(0, Math.round(Number(amount.value) || 0));
    big.firstChild.textContent = R(g);
    toVance.textContent = `${R(Math.floor(g * 0.7))} R$`;
    cut.textContent = `${R(g - Math.floor(g * 0.7))} R$`;
    pays.textContent = `${R(g)} R$`;
  }
  function sync() {
    orderFields.hidden = kind !== 'order';
    donationFields.hidden = kind !== 'donation';
    go.textContent = kind === 'order' ? 'Continue to the contract' : 'Continue to pay';
    priceNote.textContent = kind === 'order'
      ? 'Paid upfront through one Roblox gamepass, after you sign the contract.'
      : 'Paid through one Roblox gamepass. Thank you!';
    err.textContent = '';
  }

  const form = h('form', { class: 'custom', novalidate: true, onsubmit: async e => {
    e.preventDefault(); err.textContent = '';
    const g = Math.round(Number(amount.value));
    if (!Number.isFinite(g) || g < MIN) { err.textContent = `Enter an amount of at least ${MIN} R$.`; amount.focus(); return; }
    if (g > MAX) { err.textContent = `For more than ${R(MAX)} R$, message Vance on Discord first.`; amount.focus(); return; }
    if (!name.value.trim()) { err.textContent = 'Add your name.'; name.focus(); return; }
    if (kind === 'order' && !title.value.trim()) { err.textContent = 'Say what the order is for.'; title.focus(); return; }
    go.disabled = true; const label = go.textContent; go.textContent = 'One moment…';
    try {
      const r = await api('/api/custom', { kind, amount: g, name: name.value, discord: discord.value, roblox: roblox.value, title: title.value, items: items.value, note: note.value });
      location.assign('/' + r.contract.slug);
    } catch (x) { err.textContent = x.message; go.disabled = false; go.textContent = label; }
  } },
    h('div', { class: 'panel cf' },
      h('fieldset', { class: 'kinds' }, h('legend', { class: 'sr' }, 'What is this payment for?'),
        radio('order', 'An order', 'Something Vance is making for you. You sign the contract before paying.'),
        radio('donation', 'A donation', 'Just supporting the work. Nothing to sign.')),
      field('Amount you pay, in Robux', amount, `Between ${MIN} and ${R(MAX)} R$. Roblox keeps 30% of it.`),
      h('div', { class: 'cf-row' }, field('Your name', name), field('Discord', discord)),
      field('Roblox username', roblox, 'Optional, but it helps Vance spot your payment.'),
      orderFields, donationFields,
      h('div', {}, go, err)),
    h('div', { class: 'panel price' },
      h('div', {}, big, priceNote),
      h('div', { class: 'split' },
        h('div', {}, h('span', {}, 'To Vance'), toVance),
        h('div', {}, h('span', {}, 'Roblox’s 30% cut'), cut),
        h('div', {}, h('span', {}, 'You pay'), pays))));

  sync(); price();
  app.replaceChildren(
    h('header', { class: 'head' },
      glow(h('h1', {}, 'Pay Vance', ' ', h('span', { class: 'g' }, 'your own amount.'))),
      h('p', { class: 'rv' }, 'For an order you’ve already talked through with Vance, or a donation. You pay with a Roblox gamepass on roblox.com; this page never asks for a login.')),
    form);
  reveal();
}
