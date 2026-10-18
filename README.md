# Detailing Studio Updates

Workers finish a car, take an after-service photo, pick the service from a dropdown and send —
the customer gets a WhatsApp message:

> *Dear customer,*
>
> *Your car **KA01AB1234** parked in **Bay 1** — service **Ceramic Coating** has been completed.*

Built for the **official WhatsApp Business (Cloud API)** platform, so nothing depends on an
unofficial bridge. Until the Meta template is approved the whole app runs in **simulator mode**:
everything works, messages are recorded and shown in the app, but nothing leaves it.

```
worker phone (PWA)                                    customer
──────────────────                                    ────────
photo + service  →  POST /api/jobs  →  SQLite  →  WhatsApp Cloud API  →  WhatsApp message
                         │                              ▲
                         └── job, photo, message rows ──┘
                                              delivery reports + replies
                                                        ▲
                                     Meta webhook → /api/whatsapp/webhook
```

## What's in the app

| Screen | What it does |
| --- | --- |
| **Home** | Today's jobs, customers, jobs without a message, anything queued on the phone |
| **New** | The worker flow: find the car → after-service photo → service dropdown → send |
| **Jobs** | Every finished car with its message status (Sent / Delivered / Read / Not sent) |
| **Messages** | Every message sent, the exact text, delivery status, retry, and customer replies |
| **Customers** | Car number, parking bay, WhatsApp number, "no messages" opt-out |
| **Settings** | WhatsApp connection, the template to submit to Meta, services list |

Worker-friendly details that matter in a studio: photos are compressed on the phone before upload
(≈150–350 KB), the app installs to the home screen as a PWA, and if the phone loses signal the job
(photo included) is **queued on the device and sent automatically** once the network returns.

## Running it

**On Windows, just double-click `start.bat`.** It installs on the first run, builds if a build is
missing, starts the server, prints the address workers' phones should open, and opens the browser
on this computer. Keep its window open while the studio works — closing it stops the server.
After changing code, run `start.bat rebuild` to rebuild first.

Or from a terminal:

```bash
npm install          # once
npm run dev          # API + built web app on http://localhost:4000
```

While developing the interface:

```bash
npm run dev          # API on :4000
npm run dev:web      # web app with hot reload on :5173 (proxies /api to :4000)
```

Production-style single port (this is what you deploy):

```bash
npm run build
npm start            # serves API + web on :4000
```

Workers open `http://<server-ip>:4000` on their phones, then "Add to Home screen".
The app ships with demo customers and services so you can try the flow immediately.

## WhatsApp setup (when you're ready for real messages)

You stay in **Simulator** until every step below is done — the app is fully usable meanwhile.

1. **Meta Business + app** — create a business portfolio and an app at
   [developers.facebook.com](https://developers.facebook.com), then add the **WhatsApp** product.
2. **Business verification** — verify the studio's business. Required before going live, and it is
   the step that takes the longest (documents, address, sometimes a phone call). Start it early.
3. **A phone number for the bot** — a number that is *not* currently active on the WhatsApp app.
   A dedicated studio number is ideal.
4. **Submit the template** — WhatsApp Manager → Message templates → Utility. The exact text:

   ```
   Dear customer,

   Your car *{{CAR_NUMBER}}* parked in *{{BAY}}* — service *{{SERVICE}}* has been completed.
   ```

   Meta stores it with numbered variables: `{{1}}` = car number, `{{2}}` = bay, `{{3}}` = service.
   Keep that order — the app sends the parameters in exactly that order.
   *(If you'd rather have the quotes from your original wording — `your car number "KA01AB1234"
   parked in the bay "Bay 1" service "Ceramic Coating"` — change one line in
   `server/src/wa.ts` (`MESSAGE_TEMPLATE_TEXT`) and submit the same text to Meta.)*
5. **Tokens and IDs** — copy the **Phone number ID** and a **permanent access token** (create a
   System User in Business Settings; the 24-hour test token is not for live use).
6. **Webhook** (delivery ticks + customer replies) — in the app, Settings → WhatsApp, hit
   "Copy URL" and paste it into the app's WhatsApp → Configuration → Webhook. Use the same value
   you typed as the verify token. Subscribe to `messages`.
7. **Test** — Settings → WhatsApp → Send a test message to your own number.
8. **Switch to Live.** Every service update from then on reaches the customer.

> Business rules worth knowing: a message may only be *initiated* by you using an approved
> template (that's why step 4 exists), and utility templates are billed per message at Meta's
> current India rate. Replies from the customer open a 24-hour window for free-form replies.

Prefer environment variables in production? `server/.env.example` lists every one
(`WHATSAPP_MODE`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_TEMPLATE`,
`WHATSAPP_TEMPLATE_LANG`, `WHATSAPP_VERIFY_TOKEN`, …). Anything set there wins over the in-app
settings screen, which is handy for keeping secrets off the UI.

## Deploying

```bash
docker build -t studio-updates .
docker run -d --name studio-updates \
  -p 4000:4000 \
  -v studio-data:/data \
  -e TZ=Asia/Kolkata \
  -e WHATSAPP_MODE=simulator \
  studio-updates
```

- `-v studio-data:/data` keeps the SQLite database **and** the uploaded photos — without it, every
  redeploy wipes the studio's records.
- `TZ` makes "today" on the dashboard mean the studio's today.
- Put it behind HTTPS (a reverse proxy, or your host's TLS) — needed for the webhook and for the
  PWA to be installable on many phones.
- `PUBLIC_URL=https://updates.example.com` makes the app show the correct webhook URL to paste
  into Meta.

Any Node host works (Render, Railway, Fly.io, a VPS). Plain `npm run build && npm start` is the
whole story; Docker is only packaging.

## Data, backups, privacy

Everything is in the data folder (`server/data`, or `DATA_DIR`):

- `studio.db` — customers, jobs, photos metadata, full message history (SQLite, WAL mode)
- `uploads/` — the after-service photos

Copy that folder to back up; restore it to bring everything back. Because the app holds customer
phone numbers, keep the server behind HTTPS, restrict SSH access, and only message customers who
agree to receive updates (the per-customer "Send WhatsApp updates" switch is there for that).

## Tests

```bash
npm test
```

Runs the built API against a throwaway database: the happy path and the exact message content, the
failure path plus retry when credentials are missing, opt-out, phone normalisation, the webhook
(handshake, delivery receipts, replies) and the "service in use can't be deleted" guard.

## Project structure

```
server/          Node + Express + SQLite (better-sqlite3)
  src/wa.ts        message text + the Cloud API call (and the simulator)
  src/routes/      customers, services, jobs, messages, settings/whatsapp, webhook
  src/db.ts        schema + seed (demo data)
web/             React + Vite PWA (worker interface)
  src/pages/       Home, NewJob, Jobs, JobDetail, Messages, Customers, Settings
```

## Note about the Reticle files

`npx @reticlehq/server init` was run in this project to verify the worker flow against the running
app (it drove the journey end to end and passed). That added, all **development-only**:

- `web/.reticle.json`, `web/src/reticle-dev.ts`, and a dev dependency + Vite plugin in
  `web/package.json` / `web/vite.config.ts`
- `.reticle.json`, `AGENTS.md` (a managed Reticle section), `RETICLE.md` at the root

None of it is in the production build (checked: `web/dist` contains no Reticle code). If you don't
want it, delete those files and remove the `@reticlehq/*` entries from `web/package.json` and the
plugin from `web/vite.config.ts` — the app does not depend on any of it.
