# Go live with real prospects (Render)

Keep your current **demo** service as it is: it's a safe public showcase. Create a **second, private service** for real prospects. Both deploy from the same code on `main`.

Once it's running, the in-app **Go live** page (sidebar) shows what's still missing, with the fix for each item.

## 1. Create the service (about 10 minutes)

1. Render dashboard → **New +** → **Web Service** → pick the **Inbox-Copilot** repository.
2. Settings:

   | Field | Value |
   |---|---|
   | Name | e.g. `skipalphabuzi` (your address becomes `https://skipalphabuzi.onrender.com`, or similar if taken) |
   | Branch | `main` |
   | Root Directory | `skipalphabuzi` |
   | Language / Runtime | `Docker` |
   | Instance Type | the smallest **paid** instance (persistent disks need one; check Render's pricing page) |

3. **Advanced** → **Add Disk**: Mount Path **`/data`**, Size **1 GB** (plenty to start; you can grow it later).

   Without a disk, Render wipes every prospect on each restart and deploy. The Go live page warns if the disk is missing.

4. **Advanced** → **Health Check Path**: `/healthz`.
5. **Environment Variables:**

   | Key | Value | |
   |---|---|---|
   | `ADMIN_EMAIL` | your email address | required |
   | `ADMIN_PASSWORD` | a strong password, 10+ characters | required — used only to create your account on first start |
   | `SESSION_SECRET` | click **Generate** | recommended |
   | `DATA_ENCRYPTION_KEY` | click **Generate** (or type a long random passphrase, 24+ characters) | recommended — **save a copy in your password manager**; encrypted contact data can't be read without it |
   | `PUBLIC_BASE_URL` | `https://<your-service>.onrender.com` | required — unsubscribe links use it. If you don't know the address yet, add this after the first deploy |
   | `TZ` | e.g. `America/New_York` | optional — used for schedules and business hours |

   **Do not** set `DEMO`.

6. Click **Deploy Web Service**. When it shows **Live**, open the address and sign in with `ADMIN_EMAIL` / `ADMIN_PASSWORD`.

## 2. Set up the app (about 15 minutes)

1. **Settings › Company:**
   - company name, sender name, and a sender email **on your own domain**
   - your **physical postal address** (legally required in every outreach email)
   - what you sell
   - HQ ZIP
   - booking link
2. **Territories & ICPs:**
   - Edit the two example Ideal Customer Profiles to match who you actually sell to.
   - Create a territory, e.g. type *ZIP + radius*, your ZIP, 15 miles, daily target 25.
3. Click **Discover now** on the territory. OpenStreetMap discovery works with no key; each run checks the businesses' websites, so it takes a minute or two.
4. Review **Prospects**. Open a few cards to check the scores and signals make sense for your market.
5. **Deliverability › Re-check** to test your sending domain's SPF, DKIM and DMARC, and fix anything marked.
6. Open **Go live** and work through the remaining recommendations.

From then on, discovery runs automatically every morning in your saved territories (Settings › Automation).

## 3. Optional services (add any time)

Each is an environment variable on the Render service. Saving one redeploys the service, which takes a couple of minutes.

| Service | Variable(s) | What it adds | Setup |
|---|---|---|---|
| **Google Places** | `GOOGLE_PLACES_API_KEY` | Much better business coverage than OpenStreetMap, plus phone, website and open/closed status | Google Cloud Console → enable **Places API (New)** → create an API key restricted to that API → **set a billing budget alert**. Then enable "Google Places" in Settings › Automation. Each search costs a few cents and is logged under costs. |
| **Claude (Anthropic)** | `ANTHROPIC_API_KEY` | AI-written profiles and outreach, reply sorting, full natural-language assistant, website chatbot | console.anthropic.com → API keys. Without it, built-in templates are used. |
| **Resend** (email sending) | `RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET` | Approved emails send automatically with one-click unsubscribe headers; bounces and spam complaints feed back automatically and can pause sending | resend.com → add and verify your domain (DNS records) → API key. Then Webhooks → endpoint `https://<your-service>.onrender.com/webhooks/email-events`, events *email.delivered, email.bounced, email.complained* → copy the signing secret. In the app: Settings › Outreach controls → Sending: Resend. |
| **Webhooks** (n8n, Clay, Zapier, Calendly) | `INGEST_API_KEY` (Generate) | Push signals, replies and bookings in from other tools | See the API section of the README. |

Without Resend you're in **manual send mode**: you approve a draft, copy it into your own mailbox, send it, then click **Mark as sent**.

## 4. Before the first real emails

- Send only to **business** contacts from lawful sources. Every contact records where it came from.
- Keep **human approval** on (Settings › Outreach controls). It's on by default.
- Start small: a warm-up ramp is in Settings › Deliverability. A new domain should send a handful per day, not hundreds.
- Unsubscribes, bounces and complaints are suppressed automatically and permanently.
- See [COMPLIANCE.md](COMPLIANCE.md) for CAN-SPAM, privacy and data-retention details.

## 5. Keeping data safe

- **Disk snapshots:** check the snapshot and backup options for your disk in Render (service → Disks).
- **Exports:** *Settings › Import / export* downloads all leads as CSV at any time.
- **Encryption key:** keep `DATA_ENCRYPTION_KEY` safe. Changing or losing it makes stored contact emails unreadable.

## Troubleshooting

| Symptom | Cause / fix |
|---|---|
| Deploy fails with "No users yet: set ADMIN_EMAIL and ADMIN_PASSWORD" | Add both variables, then redeploy. |
| "ADMIN_PASSWORD must be at least 10 characters" | Use a longer password. |
| Prospects disappear after a deploy | No disk at `/data`. Go live shows *Permanent storage: Required*. |
| Everyone gets signed out after each deploy | Set `SESSION_SECRET`. |
| Discovery finds nothing | Check the territory's ZIP and radius, and that a provider is enabled in Settings › Automation. OpenStreetMap coverage varies by area; Google Places is more complete. |
| Outreach drafts are "Blocked" | Open the draft to see why. Usually it's a missing postal address, an invalid email, an opted-out contact, or sending paused on the Deliverability page. |
