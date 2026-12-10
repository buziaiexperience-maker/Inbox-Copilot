# 01 — Executive report: SkipAlphaBuzi QA and regression audit

**Date:** 2026-12-10
**Commit audited:** `53bc1ef` (main)
**Scope:** full application, tested locally with isolated data

**Constraints honoured:**
- No production access and no deployment.
- No real email sent.
- No application code changed.
- The baseline was preserved: 64/64 and 5/5 tests passing before the audit.

## Bottom line
- SkipAlphaBuzi is a **working single-company prospecting and speed-to-lead tool**.
- **No P0 defects** were found.
- There are **8 P1 issues** (7 P1 plus 1 P1 that applies only to commercial scale). They cluster in four places:
  1. reply-based opt-outs
  2. double sends
  3. a permission bypass through the assistant
  4. incomplete privacy erasure
- It is **fit for the owner's own use with the conditions in report 16**.
- It is **not ready to sell** as SaaS or white-label: there is no multi-tenancy, billing or licence review, and there are scale limits.

## Results at a glance
| Area | Result |
|---|---|
| Regression tests | 95 total: **80 pass, 0 fail, 15 known-defect (todo)**. No assertion weakened |
| Route permissions (viewer/rep × every route) | PASS, except the assistant bypass (QA-001) |
| SQL injection, XSS (browser-verified), CSRF, forged sessions, webhook auth | PASS |
| Reply classifier (rules) | 27/40 (68%) on an adversarial auditor-labelled sample; **2 opt-outs read as positive**; 3/6 unsubscribe phrasings missed |
| Industry classifier | 18/25 (72%); errors come from substring matching |
| Scale | Fine at 10k leads (≤ 90 ms per request). At 100k: p95 18 s under 20 concurrent users; map payload 20 MB |
| Accessibility | Serious contrast failures on every page; 5 critical unlabeled controls |
| Mobile | Responsive web PASS; PWA and native NOT IMPLEMENTED |
| Multi-tenancy, licensing, billing, CRM sync | NOT IMPLEMENTED |
| Not run | Production, live providers, real email, Claude paths, Postgres, soak testing |

## Answers to the final executive questions
1. **Is it working as intended?** Yes for the core flow. The exceptions are reply classification, the dedupe edge cases and the race conditions listed in report 12.
2. **Does it fabricate data?** No fabrication was found. With no provider configured, discovery creates nothing. Contacts come only from listings or forms. Demo data is flagged (`is_demo`, `.example` domains, 555-01xx phones). One labelling issue: keyword classification is called "AI inference" (QA-015).
3. **Is it secure?** Good foundations: scrypt passwords, signed HttpOnly SameSite cookies, parameterised SQL, output escaping, encrypted contact fields, audit log. Gaps: the assistant role bypass, no session revocation, no user offboarding or MFA, and no CSP or HSTS.
4. **Is it compliant?** Opt-out links, postal address, approval gate, suppression and retention exist. Gaps: reply opt-outs, opt-out durability tied to secrets, incomplete erasure. Google and OSM data-use terms need legal review before resale.
5. **Can it scale?** Yes for one business. Not for a multi-customer SaaS without the Phase 3 work.
6. **Is it a mobile app?** No. It is a responsive web app that works on phones. There is no PWA or native app.
7. **Is it ready to white-label or license?** No (reports 07 and 08).
8. **What first?** Phase 1 of report 15: about a week of work that closes the P1 safety and compliance issues.
9. **Conversion or revenue impact?** Not claimed. Real outcomes don't exist yet; the calibration report will measure them once deals close.

## Deliverables
See `README.md` in this folder for the index of all 16 reports, the scripts and the evidence.
