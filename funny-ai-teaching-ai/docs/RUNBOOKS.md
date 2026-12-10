# Runbooks

## Something is being published that shouldn't be
1. Dashboard → **STOP ALL PUBLISHING** (kill switch). Every publishing call is now refused.
2. Delete or make private the post on the platform itself (the factory never deletes posts).
3. Find the episode in Episodes; read History and Logs. Reject it with a reason.
4. An admin resumes publishing only after the cause is fixed.

## An episode is FAILED
Episodes → open it → History shows the error. Fix the cause (key, budget, provider), then **Retry**: it resumes from the last good state and only retries platforms that did not succeed.

## An episode is QUARANTINED
It failed QA repeatedly or a copyright/fact gate. Read Quality gates and the QA review. Either reject → regenerate with feedback, or cancel. Never edit the gates to make it pass.

## Budget reached
Work pauses automatically and retries in an hour; nothing fails. Raise the budget in Settings (admin) only if the spend is expected; otherwise check Costs for a runaway agent.

## YouTube says "reconnect" / invalid_grant
The refresh token was revoked or expired (unverified Google apps expire tokens after 7 days in testing mode). Accounts → Connect channel again.

## YouTube quota exceeded
Uploads cost a large share of the default daily quota. The job retries later. Request a quota increase in Google Cloud if it repeats.

## Instagram container ERROR or EXPIRED
Usually Meta couldn't fetch the video: check that `PUBLIC_BASE_URL` is https and reachable, and that the file passes the Reel profile (the gates check this). Retry the episode; only Instagram is retried.

## No episode ready for today's slot
`fillGaps` swaps in a ready reserve episode 3 hours before the slot. If the reserve is empty, top it up (Overview → Top up evergreen reserve) and run production steps; in semi mode someone must approve.

## Quarterly platform requirements review
Re-read the YouTube Data API and Instagram Content Publishing docs, the API versions (`INSTAGRAM_API_VERSION`), quotas, AI-disclosure rules and Reels specs; update `src/render/profiles.js` and adapters; run `npm test` and a private test upload.

## Restore from backup
Stop the service, restore `/data` (database + media), make sure `DATA_ENCRYPTION_KEY` is the same as when the backup was taken, start, then run Accounts → Check.
