// One page for every address: /<link> is a contract, /<admin path> is the admin area.
export const MAIN = 'https://byvance.vercel.app';
export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];
export const app = $('#app');

// Build elements without ever putting customer text through innerHTML
export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style') el.style.cssText = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'html') el.innerHTML = v; // only ever fixed strings from this file
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(Infinity)) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : String(kid));
  return el;
}

export const R = n => `${Number(n).toLocaleString('en-US')}`;
export const when = iso => new Date(iso).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });
export const day = iso => new Date(iso).toLocaleDateString('en-US', { dateStyle: 'long' });
export const withTax = net => { let g = Math.ceil(net / 0.7); while (Math.floor(g * 0.7) < net) g++; return g; };
export const no = n => `#${String(n || 0).padStart(4, '0')}`;

export async function api(path, body) {
  const r = await fetch(path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : { cache: 'no-store' });
  const j = await r.json().catch(() => ({}));
  if (!r.ok && !j.kind) throw Object.assign(new Error(j.error || `Something went wrong (${r.status}).`), { status: r.status, body: j });
  return j;
}

// ---------- Navbar ----------
for (const a of $$('[data-main]')) a.href = MAIN + a.dataset.main;
const menuBtn = $('#menuBtn'), menu = $('#navMenu');
function setMenu(open) { menu.hidden = !open; menuBtn.setAttribute('aria-expanded', open); document.body.classList.toggle('menu-on', open); }
menuBtn.addEventListener('click', e => { e.stopPropagation(); setMenu(menu.hidden); });
document.addEventListener('click', e => { if (!menu.hidden && !menu.contains(e.target)) setMenu(false); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') setMenu(false); });

// ---------- Butter's heading glow and the soft rise-in ----------
export function glow(el) {
  el.classList.add('glow');
  el.setAttribute('aria-label', el.textContent.trim());
  let i = 0;
  const walk = node => {
    for (const n of [...node.childNodes]) {
      if (n.nodeType === 3) {
        const frag = document.createDocumentFragment();
        n.textContent.split(/(\s+)/).forEach(word => {
          if (!word) return;
          if (/^\s+$/.test(word)) { frag.append(word); return; }
          const w = h('span', { class: 'gw', 'aria-hidden': 'true' });
          for (const ch of word) w.append(h('span', { class: 'gc', style: `--i:${i++}` }, ch));
          frag.append(w);
        });
        n.replaceWith(frag);
      } else if (n.nodeType === 1) walk(n);
    }
  };
  walk(el);
  return el;
}
const seen = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('seen'); seen.unobserve(e.target); } }), { rootMargin: '0px 0px -8% 0px' });
export function reveal(root = app) { $$('.glow, .rv', root).forEach(el => seen.observe(el)); }

// ---------- Route ----------
const slug = decodeURIComponent(location.pathname.replace(/^\/+|\/+$/g, '')).toLowerCase();
if (!slug) location.replace(MAIN);
else start();

async function start() {
  if (slug === 'custom') { const m = await import('./custom.js'); return m.default(); }
  let data;
  try { data = await api(`/api/contract?slug=${encodeURIComponent(slug)}`); }
  catch (e) { return showEmpty('Something went wrong.', 'The contract couldn’t load. Refresh to try again.'); }
  if (data.kind === 'admin') { const m = await import('./admin.js'); return m.default(data); }
  if (data.kind === 'missing') return showEmpty('No contract here.', 'Check the link you were sent, or ask on Discord for a new one.');
  const m = await import('./contract.js');
  m.default(data.contract, slug);
}

export function showEmpty(title, text, [label, href] = ['Go to the main site', MAIN]) {
  document.title = `${title} · Vance Creative Enterprises`;
  app.replaceChildren(h('section', { class: 'empty' },
    glow(h('h1', {}, title)),
    h('p', {}, text),
    h('a', { class: 'btn dark', href }, label)));
  reveal();
}
