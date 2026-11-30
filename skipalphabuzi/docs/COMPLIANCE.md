# Security, privacy and compliance

This is an engineering summary, not legal advice. Have counsel review your outreach program,
especially before contacting consumers, sole proprietors or anyone outside the US.

## Principles built into the product

1. **Transparent sourcing.** Every signal stores its source, URL (when public), observation time,
   confidence and verification status. Every profile field is labeled verified / estimate /
   AI inference / unknown. Missing data is shown as unknown, never guessed.
2. **No fabrication.** AI prompts receive only stored facts and are instructed not to invent results,
   people, numbers or events. Inferred needs must be phrased tentatively in outreach.
3. **Demo data is quarantined.** Synthetic records carry `is_demo`, fictional names, `.example`
   domains and 555-01xx numbers; they are badged everywhere, can be excluded from every dashboard,
   and the system refuses to send real email to them.
4. **Evidence before urgency.** A lead cannot be warm/hot without verified intent or engagement —
   contact data, firmographic fit or inferred needs alone cap it at 59.
5. **Humans approve outreach.** Agents only draft. Approval requires a manager/admin by default and
   re-runs compliance checks at approval time. The assistant must ask for confirmation before any
   send or bulk change.

## CAN-SPAM (US commercial email)

| Requirement | Implementation |
|---|---|
| No false or misleading header info | Sender name/email come from Settings › Company; real sending domain via provider |
| No deceptive subject lines | Compliance check blocks subjects starting with `Re:` / `Fwd:`; prompt forbids clickbait |
| Identify as an ad where applicable | Plain, honest first-touch copy from a named sender |
| Valid physical postal address | **Hard blocker** until set; appended to every message |
| Clear opt-out | Unsubscribe link in every message + `List-Unsubscribe` / one-click POST headers when sent via Resend |
| Honor opt-outs within 10 business days | Immediate: link click or "unsubscribe" reply suppresses the address and cancels queued messages |
| Responsibility for vendors | Outreach goes only through providers you configure; audit log records approver and time |

## TCPA (calls and texts)

The MVP does **not** place calls or send SMS. Phone numbers are stored only as public business
listings or consented inbound submissions. Before adding SMS/voice: obtain prior express written
consent for marketing texts/autodialed calls, check the National DNC Registry, honor quiet hours,
and record consent evidence per number.

## Privacy

- **Data minimization:** business-level data plus business contacts (name, title, work email/phone)
  from lawful sources. No sensitive personal data (health, financial, government IDs) is collected.
  Inbound forms collect only what visitors type, with an explicit consent checkbox and UTM tags.
- **Encryption at rest:** contact emails/phones use AES-256-GCM with `DATA_ENCRYPTION_KEY`.
  Suppression entries are keyed HMAC hashes, so opt-outs persist without storing the address.
- **Access control:** viewer/rep/manager/admin roles; contact details hidden from viewers.
- **Retention:** configurable (Settings › retention): non-customer contact PII purged after 365 days
  of inactivity, raw inbound payloads after 180 days, expired assistant confirmations daily.
- **Erasure requests:** *Outreach › Suppression › Erasure request* deletes stored contact data for an
  email and suppresses it permanently; the action is audit-logged.
- **State privacy laws (e.g. CCPA/CPRA, VCDPA) and GDPR:** B2B contact data may still be personal data.
  Provide a privacy notice describing sources and purposes, honor access/deletion/opt-out requests
  (tools above), and do not target EU/UK individuals without a documented lawful basis (legitimate
  interest assessment) and applicable e-privacy consent.

## Provider terms and access

- **OpenStreetMap:** ODbL — attribution shown in the map and profiles; Overpass fair use (one query
  per discovery run, results cached).
- **Google Places:** API key only, no scraping; place IDs stored, other content refreshed or dropped
  within 30 days (`cache_expires_at`, enrichment agent); Google attribution required when displayed
  with a Google map.
- **Website checks:** one homepage request per business, identified user agent, `robots.txt`
  respected, no login walls, no form submission, no bypassing of access controls.
- **Apollo/Clay/other providers:** import only data your plan licenses for this use; keep the
  `source` on every contact.

## Outreach frequency controls

Defaults (Settings › Outreach): max 3 touches per lead per 30 days, ≥4 days between touches,
follow-ups at 4/7/14 days, daily send cap 40, sequences stop on any reply, decline or opt-out.

## Application security

Scrypt password hashing; HMAC-signed `HttpOnly; SameSite=Strict` session cookie (Secure behind HTTPS);
JSON-only mutations (CSRF); rate limits on login, AI, public and general API routes; security headers;
parameterized SQL everywhere; CSV export neutralizes formula injection; prompt-injection resistance
(prospect replies and chat text are treated as untrusted data); audit log of mutations and logins
with redacted bodies; webhook endpoints require `x-api-key` compared in constant time.
