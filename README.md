<img src="public/favicon.svg" width="72" alt="">

# SpikeSetters

Swipe on Valorant players to find a duo or a date. It runs on Cloudflare Pages, Pages Functions and D1.

## Run it locally

Node 22 or later is required.

```sh
npm install
npm run setup   # resets the local database and loads demo players
npm run dev     # http://localhost:8788
```

Sign in with `demo@example.com`. Mika, Priya and Rin already liked this account, so a Like on any of them makes a match.

To reset the data, stop the dev server and run `npm run setup` again.

`npm run setup` creates `.dev.vars` with two test modes:

- `EMAIL_MODE=stub` shows the sign-in link in the browser and sends no email. It works only on localhost.
- `BATTLE_PASS_MODE=stub` activates the Battle Pass at once and takes no payment.

## Test it

```sh
npx playwright install chromium webkit   # once
npm run test:api       # the compiled API in workerd with an in-memory D1
npm run test:browser   # Chromium and WebKit, at desktop, 390px and 320px
```

## Deploy it

1. Run `npx wrangler login`.
2. Run `npx wrangler d1 create duoswipe`. Copy the printed `database_id` into `wrangler.toml`.
3. Run `npm run db:migrate`.
4. Run `npx wrangler pages project create spikesetters --production-branch main`.
5. Run `npm run deploy`. Without a Git repository, add the branch: `npm run deploy -- --branch main`.
6. Set up email. Nobody can sign in without it. Use one of these services:
   - **Brevo** works without a domain.
     1. In Brevo, add and confirm the address you send from. Create an API key.
     2. In Brevo, open Security > Authorized IPs and turn off "Block unknown IP addresses" for the API. Cloudflare sends from many changing addresses.
     3. Run `npx wrangler pages secret put` for `BREVO_API_KEY` and for `EMAIL_FROM`, which is the address you confirmed.
     4. Brevo replaces a free address such as Gmail with one of its own, and more of those emails land in spam. Your own domain, authenticated in Brevo, avoids both.
   - **Cloudflare Email Service** needs your own domain.
     1. In the Cloudflare dashboard, open Compute > Email Service > Email Sending and add your domain. Sending to any address needs the Workers Paid plan.
     2. Create an API token with the permission "Email Sending Write".
     3. Run `npx wrangler pages secret put` for `EMAIL_API_TOKEN`, `EMAIL_ACCOUNT_ID` and `EMAIL_FROM`, for example `signin@your-domain.com`.
7. Set up Stripe:
   1. Run `npx wrangler pages secret put STRIPE_SECRET_KEY`.
   2. In Stripe, add a webhook endpoint for `https://<your domain>/api/battle-pass/webhook`. Send it `checkout.session.completed`, `checkout.session.async_payment_succeeded` and `invoice.paid`.
   3. Run `npx wrangler pages secret put STRIPE_WEBHOOK_SECRET` with the signing secret of that endpoint.
   4. In Stripe, turn on the customer portal. The Manage billing button opens it.
8. On a custom domain, turn on Always Use HTTPS in the Cloudflare dashboard.
9. Deploy again, so the new secrets take effect.

Never set `BATTLE_PASS_MODE=stub` in production. Without Stripe secrets, checkout answers 503 and nobody gets a free Battle Pass.

Do not load `seed/dev.sql` into a remote database. Its players are invented.

## API

Every error is `{ "error": "<what happened>", "next_step": "<what to do>" }`. Form errors add `fields`.

| Endpoint | Purpose |
| --- | --- |
| `GET /api/me` | Profile fields at the top level, `email`, Battle Pass status, `swipes_used_24h`, `swipes_remaining`, `reset_at` |
| `GET /api/deck?region=&rank=&role=&limit=10` | Players you have not swiped on, best Aura first, without `riot_id` |
| `POST /api/swipe` | Saves a Pass or Like and returns the match, if there is one |
| `GET /api/matches` | Matches with `riot_id`, `matched_at`, unread count and last message |
| `DELETE /api/matches/:id` | Unmatches and deletes the chat |
| `GET /api/messages?match_id=&after=&before=` | One page of a chat |
| `POST /api/messages` | Sends `{ match_id, client_id, body, media_base64 }` |
| `POST /api/messages/read` | Marks messages as read |
| `GET /api/messages/:id/media` | The image or GIF of a message |
| `POST /api/battle-pass/checkout` | Starts checkout, or activates at once in stub mode |
| `POST /api/battle-pass/webhook` | Payment confirmation from Stripe |
| `POST /api/battle-pass/portal` | Opens Stripe billing |
| `POST /api/sign-in-link` | Emails a sign-in link to `{ email }` |
| `POST /api/session` | Exchanges the link's `{ token }` for a session or, for a new address, a `sign_up_token` |
| `DELETE /api/session` | Signs out. `?everywhere=1` signs out all devices |
| `POST`, `PUT /api/profile` | Creates (with `sign_up_token`) or edits a profile |

## How it behaves

**Swipe limit.** A free account has 20 swipes in any 24 hours. The window rolls, so `reset_at` is the time the next swipe comes back, not a fixed daily reset. The limit check and the insert are one transaction, so parallel requests cannot pass the limit.

**Aura.** Aura scores a pair from 0 to 100: region 35, rank 30, role 20, agents 10, peak rank 5. The weights are in `shared/aura.ts`. SQL first picks the nearest unswiped players by region and rank, about 200 of them, then Aura orders them. A player who liked you comes first among equal scores.

**Chat.** The browser encodes images and GIFs as base64, and D1 stores that text. The limit is 1.4 MB per file, because base64 adds a third and a D1 row holds 2 MB. Still images are redrawn as JPEG, which shrinks them and removes GPS data. GIFs are sent unchanged. A player can send 30 images in 24 hours. The open chat asks for new messages every 3 seconds.

**Battle Pass.** A payment gives 30 days. A renewal lasts at least to the end of the Stripe period plus one day, because some months have 31 days. Resent webhook events change nothing. If a renewal failed and Stripe still retries it, Upgrade opens billing instead of a second subscription. Before a new checkout, the app asks Stripe about the last one, so a late webhook cannot make a user pay twice.

**Sign-in.** There is no password. The emailed link works once and expires after 1 hour. The page behind it names the account and waits for a click, because mail scanners open links. An inbox can get one link a minute and 5 an hour, and a network 20 an hour. The app has no CAPTCHA. Tokens are stored as hashes. The schema in `0001_init.sql` has no credentials, so `0002_accounts.sql` adds them.

## Before a public launch

- Riot IDs are not verified. Anyone can enter any Riot ID, and a new email address gets 20 new swipes. Riot Sign On fixes both, and Riot must approve the app first.
- The 18+ check is a checkbox.
- Users can unmatch, but they cannot report anyone. Images in chat are not moderated.
- Users cannot delete their account in the app.
