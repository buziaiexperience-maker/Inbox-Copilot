# Deliverability & data quality

Outbound email usually fails quietly: messages land in spam, addresses go stale, businesses close. This module keeps the sending domain's reputation healthy and the records accurate.

## Email verification

Every contact email is checked when it's discovered or imported, again at approval if the last check is older than the re-verify window (90 days by default), and in bulk by the daily **Data quality & deliverability** agent.

| Result | Meaning | Effect on outreach |
|---|---|---|
| **Verified** | Well-formed, not a disposable domain, and the domain has a mail server (MX) | Allowed |
| **Risky** | No MX record, or repeated soft bounces | Allowed with a warning |
| **Invalid** | Malformed, disposable, domain doesn't exist, or a **hard bounce** | Blocked; never picked as the contact |
| **Not checked** | DNS was unavailable | Allowed with a warning; re-checked at approval |

"Verified" can't prove the mailbox itself exists. Only a mailbox-level verifier or a real send can. A hard bounce always wins over a later DNS check. If even `gmail.com` can't be resolved, DNS is treated as down and addresses are marked *not checked*, never invalid. Set `EMAIL_VERIFY=0` on servers without DNS access.

## Bounces, complaints and delivery

Point your email provider's webhook at `POST /webhooks/email-events`:

- **Resend:** subscribe to `email.delivered`, `email.bounced`, `email.complained`, and set `RESEND_WEBHOOK_SECRET` to the endpoint's signing secret. Signatures (Svix format) are verified, and stale timestamps are rejected.
- **Anything else** (n8n, other providers): send `{ "event": "bounce" | "complaint" | "delivered", "providerRef" | "email": "...", "bounceType": "hard" | "soft" }` with the `x-api-key` header (`INGEST_API_KEY`).

| Event | What happens |
|---|---|
| Delivered | Message marked delivered |
| Soft bounce | Counted; after 3 (configurable) the address becomes *risky* |
| Hard bounce | Address marked invalid and suppressed; queued messages to it cancelled |
| Spam complaint | Address suppressed, lead opted out (sequences and response clocks stop), managers alerted |

## Automatic pause (circuit breaker)

After each bounce or complaint, and daily, the app checks **live (non-demo) sends** in a rolling 14-day window:

- **Hard bounces over 2%**, once at least 20 messages have been sent, or
- **Spam complaints over 0.1%** (Gmail and Yahoo expect bulk senders to stay well under 0.3%).

Either one pauses all outreach. Approval is blocked with the reason, instant acknowledgements stop, and admins and managers are notified. Sending resumes only when an admin clicks **Resume** on the Deliverability page; the resume is audit-logged. Saving settings can't clear a pause. All thresholds are in *Settings › Deliverability*.

## Warm-up

For a new sending domain, turn on warm-up: day 1 allows 10 sends (configurable), growing 15% per day until it reaches the daily send cap.

## Sending-domain health

*Deliverability › Re-check* looks up the sender's domain:

- **Sender address:** must be on your own domain, not Gmail or Yahoo.
- **MX:** needed so replies and bounce reports reach you.
- **SPF:** exactly one `v=spf1` record, not ending in `+all`.
- **DKIM:** found at a known selector (configurable).
- **DMARC:** present; `p=none` is flagged as monitoring-only.
- **Other requirements:** one-click unsubscribe headers (needs a sending provider) and the CAN-SPAM postal address.

Each failing or warning check comes with the fix.

## Data quality

Each business record gets a 0–100 score:

| Part | Points |
|---|---|
| Name, address & location | 20 |
| Contact route | 25 (verified email) / 12 (unverified or risky) / 8 (phone only) |
| Website (listed and loading) | 10 |
| Industry classification confidence | 10 |
| Freshness (refreshed within the refresh interval) | 20 |
| Verified across sources | 15 |

The Deliverability page lists records by issue (may have closed, invalid email, no way to reach them, unverified or risky email, stale, incomplete address, uncertain industry), worst first.

**Closed businesses:** a business is flagged *may have closed* when its website fails two checks in a row. This is never automatic: a person confirms with **Mark closed**. When Google Places reports a known business as permanently closed, it's marked closed automatically. Closed businesses can't receive outreach, and their queued messages and response clocks are cancelled. They can be reopened.

## Demo mode

The demo uses fictional `.example` domains, so its verification results, delivery outcomes, domain checks and two "may have closed" businesses are **simulated and labeled**. Demo activity never counts toward the real sending pause or send limits.
