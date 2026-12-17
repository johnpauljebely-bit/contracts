# VCE contracts

Order contracts for Vance Creative Enterprises. Each contract has its own link (`/their-username`). The customer reads the order and the terms, types their name (and can draw a signature), then pays through a Roblox gamepass. The site set that gamepass to the right price when you made the contract. When Roblox shows the purchase, the page plays a 🎉 and prints a receipt they can download.

- `/` sends people to the main site (byvance.vercel.app).
- `/<ADMIN_PATH>` is the admin page, behind a password: make contracts, see signatures, see who's paid, and see which gamepass is on which contract.

## How payment is spotted

There are five "VCE Payment Processing" gamepasses in the **Payments** experience (universe 9895811392, owned by the group). A new contract takes a gamepass that isn't on another open contract and sets its price to what you'll receive plus Roblox's 30% cut (450 → 643 R$). The contract counts as paid when either:

1. that gamepass's sales count goes up after it was given to the contract, or
2. the customer's Roblox inventory shows the gamepass (only works if their inventory is public).

Once paid or cancelled, the gamepass is taken off sale and freed for the next contract. You can also press **Mark as paid** by hand.

## Setup

1. **Roblox API key**: on the Creator Dashboard, switch to the group **Manchester Roleplay Central**, then go to Open Cloud → API Keys → Create API Key.
   - Under Access Permissions, add the **game-passes** system and pick the **Payments** experience.
   - Turn on **game-pass:read** and **game-pass:write**.
   - Accepted IP addresses: `0.0.0.0/0` (Vercel's addresses change).
   - Copy the key. It's only shown once.
2. **Database**: in the Vercel project, open Storage → Upstash (Redis) → Create, then connect it to this project. That adds `KV_REST_API_URL` and `KV_REST_API_TOKEN` for you. Any Redis works: the site also finds prefixed names (`STORAGE_KV_REST_API_URL`…) and a plain `REDIS_URL`. Variables only reach deployments made after connecting, so redeploy.
3. **Environment variables** (Vercel → Settings → Environment Variables), described in `.env.example`:
   - `ADMIN_PATH`
   - `ADMIN_PASSWORD`
   - `SESSION_SECRET` (any long random string)
   - `ROBLOX_API_KEY`
4. Redeploy.

## Localhost

```bash
npm run dev
```

The site runs at http://localhost:5210. Without a database it saves to `.data/db.json`. Without `ROBLOX_API_KEY` it doesn't touch the real gamepass prices; the admin page says so. Settings for localhost go in `.env.local`, which git ignores.
