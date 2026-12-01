# Speed to lead

Warm leads cool off quickly. Speed to lead makes sure every high-intent moment gets a fast, human response, and measures whether it did.

## How it works

1. **A clock starts** when a fresh signal arrives that's either *verified intent* or *engagement* and has a target in Settings › Speed to lead:

   | Signal | Default target |
   |---|---|
   | Consultation request | 5 min |
   | Appointment booked (by the prospect) | 15 min |
   | Inbound form (e.g. pricing calculator) | 15 min |
   | Assessment completed / positive reply | 60 min |
   | Neutral reply, public recommendation request, RFP | 4 h |
   | Resource download | 24 h |

   Signals older than 24 hours never start a clock (imports and backfills don't create instant "overdue" work). Each lead has one clock at a time; a stricter new signal pulls the deadline earlier.
2. **The lead is assigned** to the user (default role: rep) with the fewest open deadlines, if it has no owner. The owner gets an in-app notification.
3. **A human response stops the clock:** logging a call, email, text or meeting; sending an approved outreach email; or booking a meeting for the prospect. The response is stored as *met* (within target) or *missed* (late).
4. **Missed deadlines escalate** (checked every minute): the owner gets an URGENT task and a notification, and every manager and admin is notified. Unanswered clocks close as *no response* after 7 days.
5. **Clocks are cancelled** when the lead opts out, declines, or is closed won/lost.

**Business hours (optional):** when enabled, only minutes inside the configured hours and days count, in the server's `TZ`. A Friday 5:58 pm request with a 5-minute target is due Monday at 8:03 am.

**Instant acknowledgement (optional):** for consented website requests, an email built from an admin-approved template (`{first_name}`, `{business}`, `{company}`, `{sender}`). It goes through the same compliance check as any outreach. It's sent automatically only when a sending provider is configured; otherwise it waits in *Outreach › Approved — to send*. It **never** counts as a response, because a receipt isn't a conversation.

## Where to find it

- **Speed to lead** page: live response queue with countdowns, one-click *Log call / email / meeting / text*, owner reassignment (managers), conversion by response time, stats per owner, and recent responses.
- **Lead card:** a countdown banner with response buttons.
- **Pipeline cards:** a countdown badge.
- **Dashboard:** median first response time and the share of responses within target.
- **Assistant:** "Identify opportunities that require immediate follow-up" lists running and overdue deadlines first.

## Measuring it honestly

*Conversion by response time* compares the share of leads that reached a meeting (and deals won) per response-time band, always with the lead count beside the rate. It shows correlation, not causation: leads that are easy to reach fast may also be easier to close. Use it alongside the per-owner view to spot process gaps.

In demo mode the response-time history is synthetic: response delays come from each lead's ID and are independent of outcomes.

## API

`GET /api/sla/queue`, `GET /api/sla/stats`, `POST /api/leads/:id/respond` `{channel: call|email|sms|meeting|in_person|other, note}`, `POST /api/sla/:id/assign` `{userId}` (manager+), `PUT /api/settings/sla` (admin).
