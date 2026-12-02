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
| **Settings** | WhatsApp connection, the template to submit to Meta, services list, team |

Worker-friendly details that matter in a studio: photos are compressed on the phone before upload
(≈150–350 KB), the app installs to the home screen as a PWA, and if the phone loses signal the job
(photo included) is **queued on the device and sent automatically** once the network returns.

## Signing in

Sign-in is a **phone number and a PIN** — a standard login screen, not a list of names. The number
decides whose account it is; the role on that account decides what opens.

- **Owner** — everything: customers, jobs, messages, settings, team.
- **Floor staff** — one screen: find the car, photograph it, pick the service, mark it complete.
  That is the message the customer receives. No customer book, no messages, no settings.

Numbers are compared on their last ten digits, so `+91 98765 10001`, `098765-10001` and
`9876510001` are the same person. Five wrong PINs lock that number out for one minute.

The accounts that ship with the app (change them in **Settings → Team** before real use):

| Account | Phone number | PIN | Role |
| --- | --- | --- | --- |
| Owner | `98765 10001` | `1234` | Owner |
| Ravi | `98765 10002` | `1111` | Floor staff |
| Suresh | `98765 10003` | `2222` | Floor staff |

The owner adds a person in **Settings → Team** with a name, a 10-digit number and a PIN. Changing
a number or a PIN signs that person out everywhere else. There is no public list of who works
here — the endpoint that used to hand out staff names is gone.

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

## Quick deploy (Railway + Vercel)

1. Push this repo to your own GitHub.
2. **API on Railway:** New project → Deploy from GitHub → add a Volume at `/data` → set `DATA_DIR=/data`, `PUBLIC_URL`, `CORS_ORIGIN`, `TZ=Asia/Kolkata`, `WHATSAPP_MODE=simulator`.
3. **Web app on Vercel:** Root Directory `web`, Build Command `npm run build`, Output Directory `dist`, and set `VITE_API_BASE=https://<your-railway-domain>`.
4. Set `CORS_ORIGIN=https://<your-vercel-app>.vercel.app` on Railway.

## Hosting

The app is two pieces:

- **the web app** — a static React PWA. Any static host works (Vercel, Netlify, Cloudflare
  Pages, or the Node server itself).
- **the API** — a long-running Node process with **SQLite on disk** and the uploaded photos
  beside it.

**Host the API on a host with a persistent disk. Vercel cannot run it** — serverless functions
have no disk to keep the database on and cannot run the native SQLite module. Good fits:

| Host | What you need | Notes |
| --- | --- | --- |
| **Railway** | a Railway Volume mounted at `/data` | Easiest: connect the repo, add a volume, set env vars. `railway.json` in this repo is already set up for it |
| **Render** | a Persistent Disk mounted at `/data` | Web Service; the disk is a paid add-on. `render.yaml` in this repo deploys it in one click |
| **Fly.io** | a volume at `/data` | More control, more CLI |
| **A VPS** (Hetzner, DigitalOcean…) | a disk and Docker | Cheapest at scale, you own the machine |

Whichever you pick, the steps are the same:

1. **Build and start command** — `npm run build && npm start` (or the Docker image below).
2. **A persistent volume** at `/data`, and the environment variable `DATA_DIR=/data`.
   Without a volume, every redeploy wipes the studio's records and photos.
3. **Environment variables** (see `server/.env.example` for the full list):

   | Variable | Why |
   | --- | --- |
   | `DATA_DIR=/data` | the database and photos live on the volume |
   | `PORT` | the host sets this; the API reads it |
   | `CORS_ORIGIN=https://your-app.vercel.app` | lets the web app call the API (only needed if the two are on different origins) |
   | `PUBLIC_URL=https://api.studio.example.com` | the public address of the API — it is what Meta's webhook calls and what the app shows you to paste |
   | `TZ=Asia/Kolkata` | "today" on the dashboard means the studio's today |
   | `WHATSAPP_MODE=simulator` → `live` | switch to `live` once Meta is ready |

4. **HTTPS.** The API must be on HTTPS — a page on Vercel (https) cannot call an http API
   (browsers block it as mixed content). Every host above gives you TLS automatically.
5. **One instance only.** The database is a single SQLite file: do not scale replicas, and do not
   run two API processes against the same volume.

### On Railway

`railway.json` in this repo already tells Railway to build the Dockerfile, health-check
`/api/health`, and keep the data on a volume. What is left is the dashboard:

1. **New project → Deploy from GitHub repo** (the repo is `concealedaaryan/Car-service-updates`).
2. **Add a Railway Volume** to the service: service → *Volumes* → Add volume, mount path `/data`.
   Without it the database and the photos are wiped on every redeploy.
   3. **Variables**: `DATA_DIR=/data`, `CORS_ORIGIN=https://car-service-updates.vercel.app`,
      `PUBLIC_URL=https://car-service-updates-production.up.railway.app`, `TZ=Asia/Kolkata`,
      `WHATSAPP_MODE=simulator`.
4. **Generate a domain** — HTTPS is automatic — and put that address in the web app's
   `VITE_API_BASE`.

The image deliberately does not declare `VOLUME`: Railway rejects that instruction, so the
volume is added as a Railway Volume instead.

### Web app on Vercel, API on its own host

If you keep the web app on Vercel, set the API address **at build time** so the app knows where to
call:

- **Vercel project settings** — Root Directory `web`, Build Command `npm run build`,
  Output Directory `dist`, Framework preset "Vite".
- **Vercel environment variable** — `VITE_API_BASE=https://car-service-updates-production.up.railway.app`
  (no trailing slash, Production scope). Vite reads `VITE_*` variables when it builds, so set it
  and redeploy.
- **API host** — `CORS_ORIGIN=https://car-service-updates.vercel.app` and `PUBLIC_URL=https://car-service-updates-production.up.railway.app`.

With that set, the web app calls the API across origins and the job photos load from the API's
address too. One trade-off: the service worker's offline photo cache only covers photos on the
app's own origin, so photos are fetched from the API when the app is offline.

### Hosting everything on one host (simplest)

Skip the split: build the web app and let the Node server serve it, exactly as `npm start` does
locally. One URL for the phones, no CORS, and photo caching keeps working offline. This is the
setup the app was written for — the split above is only needed if you want the web app on Vercel
for its own reasons.

### Docker

```bash
docker build -t studio-updates .
docker run -d --name studio-updates \
  -p 4000:4000 \
  -v studio-data:/data \
  -e DATA_DIR=/data \
  -e TZ=Asia/Kolkata \
  -e WHATSAPP_MODE=simulator \
  -e CORS_ORIGIN=https://your-app.vercel.app \
  -e PUBLIC_URL=https://api.studio.example.com \
  studio-updates
```

- `-v studio-data:/data` keeps the SQLite database **and** the uploaded photos — without it, every
  redeploy wipes the studio's records. The image does not declare `VOLUME` (Railway rejects that
  instruction), so mount the volume yourself — `-v` here, or a Railway Volume on Railway.
- Put it behind HTTPS (a reverse proxy, or your host's TLS) — needed for the webhook and for the
  PWA to be installable on many phones.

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
   you typed as the verify token. Subscribe to `messages`. The URL is your API's `PUBLIC_URL` plus
   `/api/whatsapp/webhook`.
7. **Test** — Settings → WhatsApp → Send a test message to your own number.
8. **Switch to Live.** Every service update from then on reaches the customer.

> Business rules worth knowing: a message may only be *initiated* by you using an approved
> template (that's why step 4 exists), and utility templates are billed per message at Meta's
> current India rate. Replies from the customer open a 24-hour window for free-form replies.

Prefer environment variables in production? `server/.env.example` lists every one
(`WHATSAPP_MODE`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_TEMPLATE`,
`WHATSAPP_TEMPLATE_LANG`, `WHATSAPP_VERIFY_TOKEN`, …). Anything set there wins over the in-app
settings screen, which is handy for keeping secrets off the UI.

## Design

The interface is **light only** — one bright, high-contrast world ("Paint Bay") built for a lit
workshop in daylight, for people who are 40+, and for one-handed use with gloves or wet hands.
There is no dark mode and no dark surface anywhere.

- **Sections are zones**: a tinted full-bleed band with a number, a title and a white panel
  inside it. Two neighbouring zones never share a colour.
- **Five hues carry meaning** — teal (sent / committed), blue (in the bay / in progress),
  amber (waiting / queued), emerald (delivered), rose (failed).
- **Type**: Archivo for the interface, JetBrains Mono for every number, phone, plate and time.
- **Ink is rationed**: near-black is used only for the primary action, the active tab and an
  avatar — nowhere else.

`DESIGN.md` is the written contract: the palette, the structure rules, the signature move and
the things that are banned. Read it before changing the interface.

## Data, backups, privacy

Everything is in the data folder (`server/data`, or `DATA_DIR`):

- `studio.db` — customers, jobs, photos metadata, full message history (SQLite, WAL mode)
- `uploads/` — the after-service photos

Copy that folder to back up; restore it to bring everything back. On a hosted server that folder
is the volume — snapshot it, or copy it down on a schedule. Because the app holds customer
phone numbers, keep the server behind HTTPS, restrict SSH access, and only message customers who
agree to receive updates (the per-customer "Send WhatsApp updates" switch is there for that).

## Tests

```bash
npm test
```

Runs the built API against a throwaway database: the happy path and the exact message content, the
failure path plus retry when credentials are missing, opt-out, phone normalisation, the webhook
(handshake, delivery receipts, replies), the "service in use can't be deleted" guard, and sign-in
by phone number (right PIN, wrong PIN, unknown number, a number that is not ten digits, a switched
off account, and the owner managing who can sign in).

## Project structure

```
server/          Node + Express + SQLite (better-sqlite3)
  src/auth.ts      sign-in by phone + PIN, sessions, the owner managing accounts
  src/wa.ts        message text + the Cloud API call (and the simulator)
  src/routes/      customers, services, jobs, messages, settings/whatsapp, webhook
  src/db.ts        schema, migrations and seed (demo data)
web/             React + Vite PWA (worker interface)
  src/pages/       Home, NewJob, Jobs, JobDetail, Messages, Customers, Settings, Team
  src/components/  the shared parts: zones, panels, rows, chips, CTA
  src/index.css    the design system: tokens, zones, panels, hairlines, motion
```

## Note about the Reticle files

`npx @reticlehq/server init` was run in this project to verify the worker flow against the running
app. That added, all **development-only**:

- `web/.reticle.json`, `web/src/reticle-dev.ts`, and a dev dependency + Vite plugin in
  `web/package.json` / `web/vite.config.ts`
- `.reticle.json`, `AGENTS.md` (a managed Reticle section), `RETICLE.md` at the root

None of it is in the production build (the plugin is loaded for `vite dev` only, and
`web/dist` contains no Reticle code). If you don't want it, delete those files and remove the
`@reticlehq/*` entries from `web/package.json` and the plugin from `web/vite.config.ts` — the app
does not depend on any of it.
