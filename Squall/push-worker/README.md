# Squall push worker

Sends a notification to the Squall home screen app when moderate or heavier rain (30 dBZ, decibels relative to Z, the radar reflectivity unit) is heading for the saved home location, even when the app is closed. It runs on Cloudflare Workers (free plan is enough) and checks the radar every 5 minutes.

## Deploy

1. `npm install`
2. `npx wrangler login`
3. `npx wrangler kv namespace create SUBS` and paste the returned id into `wrangler.toml`.
4. `npm run keys` and copy the two lines it prints.
5. `npx wrangler secret put VAPID_PRIVATE` (paste the private value) and put the public value in `wrangler.toml` as `VAPID_PUBLIC` under `[vars]`. Set `VAPID_SUBJECT` to a `mailto:` address you own.
6. `npm run deploy` and note the worker URL.
7. In `Squall/index.html` set `PUSH_URL` to that URL (no trailing slash) and `VAPID_KEY` to the public value, then publish.

## How it works

- The app registers `sw.js`, subscribes to push, and posts the subscription and the home location to `POST /subscribe`. Turning alerts off or clearing home calls `POST /unsubscribe`.
- Every 5 minutes the worker reads the newest NOAA nowCOAST frames, estimates echo motion with the same block-matching code the app uses, projects 60 minutes ahead, and pushes if the projected reflectivity at home reaches the threshold.
- After an alert it stays quiet until the sky has cleared once or 3 hours pass.
- Expired subscriptions are removed when the push service reports them gone.

## Limits

- 400 subscriptions. The free plan allows 50 outbound requests per run, so a run that checks many distinct locations may skip some until the next run. The paid plan raises this to 1000.
- On iPhone, push works only for the installed home screen app (iOS 16.4 or later).
- Radar projections are a guide. Showers can grow or fade.
