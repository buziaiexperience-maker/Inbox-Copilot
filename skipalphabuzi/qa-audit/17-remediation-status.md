# 17 — Remediation status (Phase 1, 2026-12-10)

The owner authorised fixing the P1 defects and merging them. The baseline results in reports 01–16 are preserved as recorded and have not been rewritten; this file records what changed afterwards.

**Tests:** `npm test` reports **101 tests: 97 pass, 0 fail, 4 todo**. The 64 original tests still pass. Every fixed defect's test now runs as a normal test, with its `todo` flag removed and its assertions unchanged. One test-harness change was made: helper logins now use distinct test IP addresses, because the suite's own sign-ins were tripping the per-IP login limiter. S8 still tests that limiter directly.

| ID | Sev | Status | Fix | Verified by |
|---|---|---|---|---|
| QA-001 | P1 | **Fixed** | Assistant tools that change data or spend money (discover, draft, request send or stage move) need the rep role. Viewers get a plain "your role can only view" answer, and Claude is not offered those tools for viewers | S2 (viewer blocked), S12 (rep still works), RBAC probe re-run (`evidence/rbac-probe-after-fix.txt`) |
| QA-002 | P1 | **Fixed** | Social, directory and mailbox domains (Facebook, Instagram, Linktree, Google Sites, Yelp, Gmail, Comcast and others) are no longer used as identity. A shared website domain merges only when the records are within 0.25 mi or, without coordinates, have the same name. Inbound email-domain matching uses the same list | I1, I2 (no false merge), I4 (true duplicate still merges), existing dedupe tests |
| QA-003 | P1 | **Fixed** (rules) | Opt-out patterns run first: STOP, lose my number, don't email or contact me, delete my info, opt me out, remove us from… | C4 |
| QA-004 | P1 | **Fixed** (rules) | Declines that mention calling or time are checked before interest; "call" or "talk" after "don't" no longer means interest | C3 |
| QA-005 | P2 | **Fixed** (rules) | Referrals and "not now" replies are neutral (sequence continues) with a follow-up summary | C5 |
| QA-007 | P1 | **Fixed** | Atomic claim (`pending_approval → sending`) before any work; provider `Idempotency-Key: outreach-<id>` | B2 |
| QA-008 | P2 | **Fixed** | On a provider error the draft returns to the approval queue with a "Last send attempt failed…" warning, plus a notification and an activity entry. Approving again retries, and the idempotency key prevents a duplicate | B3, B4 |
| QA-013 | P1 | **Fixed** | Inbound payloads are AES-GCM encrypted, and existing plaintext rows are encrypted automatically at startup. Erasure (`src/privacy.js`): <ul><li>deletes contacts and form submissions</li><li>erases the person's own reply text and the signals copied from it</li><li>redacts their email, name, phone and first-name greeting in outreach, activity, signals, notifications and individual-inquiry business records</li><li>keeps the suppression hash and writes an audit entry</li></ul> | P1, P4, P5 |
| QA-014 | P1 | **Fixed** | Admins can disable (soft) and re-enable users. Disabling signs the user out at once, blocks sign-in, and reassigns their open leads, tasks and deadlines to the admin. Admins can reset passwords. Every user can change their own password. You can't disable yourself or the last admin. Disabled users are excluded from assignment. A Settings UI was added (browser-verified) | P2, P3 |
| QA-010 | P2 | **Fixed** | Per-user session version: logout, password change and deactivation revoke existing cookies. Existing cookies issued before this release stay valid until they expire, so no forced sign-out | S4, P3 |
| QA-016 | P1* | **Open** | Scale. P1 only for a multi-customer launch; Phase 3 | — |
| QA-006, 009, 011, 012, 015, 017–021 | P2/P3 | **Open** | Phase 2 | 4 remaining todo tests |

MFA (part of the original QA-014 remediation note) is **not** implemented yet; it is in Phase 2.

## Reply classifier: honest re-measurement
- **Original 40-reply set: 40/40 after the fix.** This set was used while developing the fix, so the score is **not** an independent measure.
- **New held-out set of 25 replies** (`eval/replies-holdout.json`), written before it was run and run **once** before any further change: **17/25 (68%)**. No opt-out or decline was classified as positive. Unsubscribe recall was 4/6. Evidence: `evidence/ai-eval-holdout-after-fix.txt`.
- Broader generic opt-out patterns were added after that run, so the held-out set is now also "seen". A fresh, human-labelled sample of real replies is still required (report 04).
- **Practical guidance:** keep reading replies that come back as neutral. The rules engine leaves anything unclear as neutral ("read it and decide"), and it never sends anything automatically.

## Go / No-Go update
- **Own use:** GO. The conditions in report 16 on double-clicking Approve, viewer accounts and Facebook-page merges no longer apply. Keep backing up `SESSION_SECRET` and `DATA_ENCRYPTION_KEY` (QA-006/020 are still open), and keep skimming neutral replies.
- **Adding team members:** GO, now that offboarding and session revocation exist. MFA is recommended before adding many users.
- **SaaS / white-label:** still NO-GO (reports 07, 08, 10).
