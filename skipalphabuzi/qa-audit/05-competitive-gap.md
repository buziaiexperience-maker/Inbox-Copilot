# 05 — Competitive gap analysis

**Basis:** publicly known product capabilities as of the auditor's knowledge (mid-2026). Nothing was re-verified live during this audit, and vendor features and prices change often, so check before relying on any row. No market-share or conversion claims are made.

Comparison set:
- **Data and prospecting:** Apollo.io, ZoomInfo, Seamless.ai.
- **Local-business lead finders:** D7 Lead Finder, Outscraper, scrapers built on Google Maps.
- **Engagement tools:** Instantly, Smartlead, Lemlist.
- **CRM:** HubSpot, Close, Pipedrive.

| Capability | SkipAlphaBuzi today | Typical in category | Gap |
|---|---|---|---|
| Hyperlocal SMB discovery (radius, polygon, ZIP) | Yes: OSM plus Google, with territories | Local finders: yes. Apollo/ZoomInfo: weaker on micro-SMB | **Differentiator**, limited by coverage caps (QA-009) |
| Contact data (verified emails, direct dials, owners) | Only what listings and forms provide; no enrichment vendor | Apollo/ZoomInfo/Seamless: large contact databases | **Major gap.** Fixable by integrating an enrichment provider with consent and terms review |
| Explainable scoring with source-cited signals | Yes, including gates, decay and calibration | Mostly opaque "intent" scores | **Differentiator** |
| Speed-to-lead SLAs and Today queue | Yes | CRMs: via workflow configuration | Parity or better for small teams |
| Human-approved outreach with compliance blockers | Yes | Engagement tools: send-first, compliance on the user | **Differentiator** (safety) |
| Multi-step sequences, inbox rotation, warm-up network | Single sender, warm-up ramp, step follow-ups | Instantly/Smartlead: many mailboxes and warm-up pools | Deliberate gap. Pooled warm-up circumvents provider protections and is out of scope by policy |
| Unified inbox (reply sync) | Webhook or manual reply recording | Native IMAP/Gmail sync | Gap |
| CRM sync, calendar booking | Generic webhooks, CSV | Native HubSpot/Salesforce, Calendly/Google | Gap |
| SMS and calls | SLA channels recorded only | Dialers, SMS | Gap (needs TCPA review) |
| Revenue attribution and score calibration | Yes | CRMs: attribution reports | Parity |
| Multi-tenant, white-label, agency mode | No | Agency tiers are common | Gap (report 07) |
| Mobile app | Responsive web | Native CRM apps | Gap (report 09) |
| Natural-language assistant | Yes (rules or Claude) | Increasingly common | Parity |

**Position:** strongest as a *hyperlocal, compliance-first prospecting and speed-to-lead tool for a single agency or service business*. The biggest commercial gaps are contact enrichment, inbox/CRM integrations and multi-tenancy.
