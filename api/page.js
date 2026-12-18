// Contract pages, built on the server so link previews (Discord, iMessage…) show that contract: the same
// Discord component embed as the main site, with one "Complete contract" button and, beside it, a disabled grey
// link button with the customer's Roblox username (or their Discord name).
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { one, cleanSlug } from '../lib/contracts.js';
import { adminPath } from '../lib/auth.js';

const MAIN = (process.env.MAIN_SITE || 'https://byvance.vercel.app').replace(/\/+$/, '');
let shell = null;
async function page() {
  if (shell) return shell;
  for (const p of [join(process.cwd(), 'public', 'app.html'), new URL('../public/app.html', import.meta.url)]) {
    try { return (shell = await readFile(p, 'utf8')); } catch {}
  }
  throw new Error('app.html is missing');
}
const attr = s => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
// JSON inside a <script>: nothing in it can close the tag
const safeJSON = o => JSON.stringify(o).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');
// Discord markdown: keep customer text from turning into formatting or links
const md = s => String(s).replace(/([\\*_~`|>#\[\]])/g, '\\$1');

function meta(title, description, image) {
  return [
    `<meta property="og:type" content="website">`,
    `<meta property="og:site_name" content="Vance Creative Enterprises">`,
    `<meta property="og:title" content="${attr(title)}">`,
    `<meta property="og:description" content="${attr(description)}">`,
    `<meta property="og:image" content="${image}">`,
    `<meta property="og:image:width" content="512">`,
    `<meta property="og:image:height" content="512">`,
    `<meta name="twitter:card" content="summary">`,
    `<meta name="twitter:title" content="${attr(title)}">`,
    `<meta name="twitter:description" content="${attr(description)}">`,
    `<meta name="twitter:image" content="${image}">`,
  ].join('\n');
}

export default async function handler(req, res) {
  const slug = cleanSlug(req.query.slug);
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  const proto = String(req.headers['x-forwarded-proto'] || (/^localhost|^127\./.test(host) ? 'http' : 'https')).split(',')[0];
  const origin = `${proto}://${host}`;
  const image = `${MAIN}/assets/brand/embed.png?v=2`;
  let head = meta('Order contract · Vance Creative Enterprises', 'Read the order, sign it and pay with the gamepass.', image);

  const card = (content, buttons) => ({ component: { type: 17, components: [
    { type: 9, components: [{ type: 10, content }], accessory: { type: 11, media: { url: image } } },
    { type: 14, spacing: 2 },
    { type: 1, components: buttons },
  ] } });
  const script = embed => `\n<script id="discord:component-embed" type="application/vnd.discord.component-embed+json">${safeJSON(embed)}</script>`;

  try {
    const c = slug && slug !== adminPath() && slug !== 'custom' ? await one(slug) : null;
    if (slug === 'custom') {
      const url = `${origin}/custom`;
      head = meta('Pay Vance your own amount', 'For an order you’ve talked through with Vance, or a donation. Paid with a Roblox gamepass.', image);
      head += script(card(`## [**Pay your own amount**](${url})\nFor an order you’ve already talked through with Vance (you sign the contract first), or a donation. Paid with a Roblox gamepass.`,
        [{ type: 2, style: 5, url, label: 'Pay your own amount' }, { type: 2, style: 5, url: MAIN, label: 'Vance Creative Enterprises' }]));
    } else if (c && c.kind === 'donation' && (c.status === 'signed' || c.status === 'paid')) {
      const url = `${origin}/${c.slug}`;
      const who = c.customer.roblox || c.customer.discord || c.customer.name;
      const price = `${Number(c.price.gross).toLocaleString('en-US')} R$`;
      head = meta(`Donation from ${c.customer.name}`, `${price}, paid through a Roblox gamepass.`, image);
      head += script(card(`## [**Donation**](${url})\nFrom ${md(c.customer.name)}. ${price}, paid through a Roblox gamepass.`,
        [{ type: 2, style: 5, url, label: c.status === 'paid' ? 'View receipt' : 'Complete donation' },
         { type: 2, style: 5, url: c.customer.robloxId ? `https://www.roblox.com/users/${c.customer.robloxId}/profile` : url, label: String(who).slice(0, 80), disabled: true }]));
    } else if (c && c.status !== 'cancelled' && c.status !== 'expired') {
      const url = `${origin}/${c.slug}`;
      const who = c.customer.roblox || c.customer.discord || c.customer.name;
      const profile = c.customer.robloxId ? `https://www.roblox.com/users/${c.customer.robloxId}/profile` : url;
      const price = `${Number(c.price.gross).toLocaleString('en-US')} R$`;
      const line = `${c.order.title} for ${c.customer.name}. ${price}, paid through a Roblox gamepass.`;
      head = meta(`Order contract: ${c.order.title}`, line, image);
      const embed = { component: { type: 17, components: [
        { type: 9,
          components: [{ type: 10, content: `## [**Order contract**](${url})\n**${md(c.order.title)}** for ${md(c.customer.name)}. ${price}, paid through a Roblox gamepass. Read it, sign it and pay on the page.` }],
          accessory: { type: 11, media: { url: image } } },
        { type: 14, spacing: 2 },
        { type: 1, components: [
          { type: 2, style: 5, url, label: 'Complete contract' },
          // Link previews only allow link buttons (a plain button would need a bot to answer it, and Discord then drops
          // the whole card). Link buttons are Discord's grey ones; this one is disabled, so it's just a label.
          { type: 2, style: 5, url: profile, label: String(who).slice(0, 80), disabled: true },
        ] },
      ] } };
      head += `\n<script id="discord:component-embed" type="application/vnd.discord.component-embed+json">${safeJSON(embed)}</script>`;
    }
  } catch (e) {
    console.error('[page]', e.message); // the page still loads; it just has the plain preview
  }

  const html = (await page()).replace('<!--embed-->', head);
  res.setHeader('content-type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex');
  res.statusCode = 200;
  res.end(html);
}
