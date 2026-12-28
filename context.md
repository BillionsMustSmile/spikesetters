# SpikeSetters context

Background for anyone, person or AI, who picks up this project. `README.md` covers how to run, test and deploy it, and lists the API.

Last updated: 2026-12-28.

## What it is

A Tinder-style web app for Valorant players who want a duo or a date. Players swipe on profile cards. Two likes make a match, which reveals both Riot IDs and opens a chat.

- A free account has 20 swipes in any 24 hours.
- The Battle Pass costs $5 a month and removes the limit.
- The GitHub repository and the Pages project are named `spikesetters`. The D1 database keeps the first name of the app, `duoswipe`, because D1 cannot rename a database. Commands use its binding, `DB`.

## Status

- The live D1 database exists, its ID is in `wrangler.toml`, and all three migrations are applied. It has no players.
- The site is live at https://spikesetters.pages.dev. Each push to `main` deploys it.
- Email and Stripe are not configured. Both have only been tested against fakes.
- Nothing has been tested on real Safari or a real iPhone. The browser tests use Playwright's Chromium and WebKit.

## Stack

| Part | Choice |
| --- | --- |
| Front end | Preact, TypeScript, Vite, plain CSS with Astro UXDS tokens |
| API | Cloudflare Pages Functions |
| Database | Cloudflare D1 |
| Email | Brevo or Cloudflare Email Service, whichever has its secrets set. Brevo wins if both do |
| Payments | Stripe Checkout, called with `fetch` and no SDK |
| Tests | Vitest with Miniflare for the API, Playwright for the browser |

## Where things are

| Path | Contents |
| --- | --- |
| `src/` | The front end. `app.tsx` holds account, match and payment state. `views/` has one file per page and `ui/` has shared parts |
| `functions/api/` | One file per endpoint. `_middleware.ts` handles errors, cross-site writes and the session |
| `server/` | Code shared by the endpoints: sessions, email, Stripe, users |
| `shared/` | Code used by both sides: types, validation, Aura, game data, chat limits |
| `migrations/` | The D1 schema |
| `seed/dev.sql` | Invented players for local use |
| `tests/` | API tests and browser tests |

## Decisions and why

- **Pages, not Workers.** The app depends on the `functions/` folder and `pages_build_output_dir`. `npx wrangler deploy` does not work here. Use `npm run deploy` or the Pages Git integration.
- **`0001_init.sql` stays as it is.** It is the schema from the original spec. Everything it lacks is in later migrations.
- **Applied migrations are never edited.** All three are on the live database, so a schema change needs a new file.
- **The swipe limit is a rolling window.** `reset_at` is the time the next swipe comes back. The check and the insert are one D1 transaction, so parallel requests cannot pass the limit.
- **Riot IDs stay hidden until a match.** The deck query does not select `riot_id`.
- **Sign-in is an emailed link, with no password or code.** The page behind the link names the account and waits for a click. Mail scanners open links, and an attacker could send someone their own link.
- **The sign-in token sits after `#` in the link.** Browsers do not send that part to a server.
- **Images are stored in D1 as base64.** The column is last in its table, because SQLite reads through every column before the one it needs.
- **Checkout asks Stripe about earlier payments first.** A late webhook or a failed renewal must not lead to a second subscription.
- **`RANK_INDEX` in `functions/api/deck.ts` must match the index in `0002_accounts.sql`.** Otherwise each deck request scans every player. A test checks this.

## Aura

Aura scores a pair from 0 to 100: region 35, rank 30, role 20, agents 10, peak rank 5. The code is in `shared/aura.ts`. Someone who already liked you comes first among equal scores. The API does not reveal that they did.

## Rules for changes

- **Text:** short labels, verbs on buttons, one term per concept and no marketing language. An error says what happened and what to do next.
- **API errors:** always `{ "error", "next_step" }`.
- **Layout:** usable down to 320px wide. Controls sit next to what they affect.
- **Card animation:** only `transform` and `opacity`. `will-change` is set only while the card moves.
- **Logo:** an original drawing of a heart inside panels that taper to a spike. `public/logo.svg` is the mark and `public/favicon.svg` puts it on a dark tile. Do not use Riot's logos or artwork.
- **Look:** use the Astro tokens and the parts in `src/ui/primitives.tsx` before adding new ones.

## Warnings

- Never set `EMAIL_MODE=stub` or `BATTLE_PASS_MODE=stub` on the live site. The second gives the Battle Pass away.
- Never load `seed/dev.sql` into the live database.
- Never commit `.dev.vars` or any secret. The repository is public.
- `npm run setup` deletes the local database. Stop the dev server first.
- Local data is stored under the `database_id` in `wrangler.toml`. Run `npm run setup` again if that ID changes.

## Left to do before launch

1. Set the email secrets. Nobody can sign in on the live site without them.
2. Add the Stripe keys and the webhook.
3. Test real email, a Stripe test payment and a real iPhone.
4. Add reporting, blocking and image moderation. The app has none of them.
5. Replace the 18+ checkbox with a real age check.
6. Verify Riot IDs through Riot Sign On. Riot must approve the app first.
7. Let users delete their account.
8. Consider a CAPTCHA on the sign-in form. Only rate limits protect it now.
