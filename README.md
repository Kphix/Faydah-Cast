# Faydah Cast

A listening app for one publisher's own audio. It runs on Cloudflare: Workers for the app, D1 for the data and R2 for the audio.

Phase 1 is built: email sign-in, free episodes, a player that remembers your place, uploads, and listening stats.

## Run it on your computer

You need Node 22.18 or newer.

```
npm install
cp .dev.vars.example .dev.vars     # then put your own email in ADMIN_EMAILS
npm run dev
```

Open http://localhost:8787. Sign-in codes are printed in the terminal, not emailed.

## Where to change things

| To change | Edit |
|---|---|
| Name, business name, contact address, welcome line, optional features | `brand/brand.ts` |
| Colours and fonts | `brand/theme.css` |
| Logo | `brand/icon.svg`, then `npm run icons` |
| The words listeners agree to | `brand/wording.ts` |
| Web address, email sender, daily code limit | `vars` in `wrangler.jsonc` |
| Owner's email, sign-in secret, email key | Secrets, listed in `.dev.vars.example` |
| Shows, episodes and publish dates | The Manage page in the app |

The privacy notice is in `web/src/pages/privacy.tsx`. Update it whenever the app starts storing something new.

## Put it online

1. Create the storage, using the names in `wrangler.jsonc`:
   ```
   npx wrangler d1 create faydah-cast-main
   npx wrangler d1 create faydah-cast-listening
   npx wrangler r2 bucket create faydah-cast-media
   ```
2. Copy the two database ids into `wrangler.jsonc`. Set `BASE_URL` to the app's address and `EMAIL_FROM` to a sender on a domain verified in Resend.
3. Fill in `businessName` and `contactEmail` in `brand/brand.ts`.
4. Run `npx wrangler secret put` for `BETTER_AUTH_SECRET` (a long random string), `ADMIN_EMAILS` and `RESEND_API_KEY`.
5. Run `npm run db:remote`, then `npm run deploy`.

`DAILY_CODE_LIMIT` keeps sign-in emails under Resend's free allowance. Raise it when you move to a paid email plan.

## Make a copy for another business

Each copy is its own app, with its own listeners and data. Nothing is shared between copies.

1. Copy this repository into a new one.
2. Change the four files in `brand/`, then run `npm run icons`.
3. In `wrangler.jsonc`, change `name`, both `database_name` values and `bucket_name` so they don't clash with this app.
4. Follow "Put it online" with the new names, a new `BETTER_AUTH_SECRET`, and that business's own email sender.
5. Read the privacy notice as that business. If it uses the data differently, change the notice to match.

## Checks

| Command | What it does |
|---|---|
| `npm run typecheck` | Finds mismatched code |
| `npm test` | Sign-in, access, privacy, uploads and stats rules |
| `npm run build && npm run test:e2e` | The whole owner and listener journey in Chrome |
| `npm run build && npm run test:stress` | Many listeners at once, on this computer only |
