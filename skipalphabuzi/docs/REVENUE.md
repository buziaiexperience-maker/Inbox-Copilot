# Closed-loop revenue

Operational excellence means knowing which leads actually turn into revenue and feeding that back into targeting and scoring. The **Revenue** page answers four questions.

## 1. Does the lead score predict wins?

When a lead reaches *Qualified prospect*, its score and the value of every scoring factor are **frozen** (`score_snapshots`). A second snapshot is taken at first outreach, as a fallback for leads that skipped qualification. Calibration compares those frozen scores with outcomes.

Today's score is never used for this. It already includes replies and booked meetings, so it would make the scoring look much better than it was.

- **Win rate by score band:** hot/warm/cold, or 10-point bands, with lead counts, meeting rate, closed deals and revenue. Bands with fewer than 5 closed deals are marked.
- **Accuracy:** the chance that a randomly picked won deal had a higher qualification score than a randomly picked lost one. 0.5 is a coin flip; 0.7+ is good.
- **Status:** *not enough data* (under 20 closed deals) · *good* · *fair* · *weak* (accuracy under 0.6) · *out of order* (a higher band wins less often than a lower one).

  When the status is *weak* or *out of order*, admins and managers get a notification, at most once a week. Only live (non-demo) deals count.

## 2. Why are deals lost?

Closing a deal as lost requires one standard reason, plus an optional note:

- Price or budget
- Timing — not now
- Chose a competitor
- Went silent / no response
- Not a fit for our offer
- Doing it in-house
- No decision / kept status quo
- Other

The page shows counts, shares and the top industries for each reason. When one reason accounts for 30% or more of at least 5 losses, it suggests a fix. For example, many "not a fit" losses → tighten the ideal-customer profile; many "went silent" → check speed to lead and follow-up cadence. Older free-text reasons count as *Other*.

## 3. Where does revenue come from?

Group by lead source, territory, industry, ZIP, ideal-customer profile, campaign, message variant or owner. Each group shows:

- Leads, won, lost, win rate
- Revenue, average deal, revenue per lead
- Cost per won deal
- Median sales cycle

Campaign and variant use the **first message sent** to the lead.

Costs are only attributed where they're tagged: by source (Google Places calls are tagged automatically) and by campaign. Untagged costs count in the totals but aren't guessed per group.

## 4. Where do deals stall?

Every stage move is recorded with a timestamp (`stage_history`). Older databases are backfilled once from the activity log. For each stage the page shows:

- how many leads entered it
- what share moved further down the funnel
- the median days spent there
- how many are sitting there now

The stage with the lowest move-on rate (from *Qualified* onwards, with at least 5 entries) is highlighted as the bottleneck. Filter by owner or industry; the page also shows meeting and win rates per owner and per industry.

## Scoring trained on your own deals

With **200 closed live deals** that have frozen qualification scores, a manager can train a model on them. It's a regularized logistic regression over the ten scoring factors, trained on 75% of the deals and tested on the other 25%.

The page shows the current and learned weights side by side, and the accuracy of each on the held-out deals. An admin can apply the learned weights only when they beat the current ones. Applying re-scores every lead and is audit-logged. Demo deals never count toward training.

## Demo mode

Demo outcomes are synthetic. Long-silent and undecided deals are closed out with standard reasons, and stage timings are spaced out like real deals. Outcomes are generated **independently of the scores**, so the demo shows roughly what an uncalibrated score looks like rather than an invented success story.
