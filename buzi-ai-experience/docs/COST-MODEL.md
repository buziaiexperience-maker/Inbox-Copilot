# Cost model (estimates)

Prices used for accounting are in `src/cost.js` (`PRICES`). **Check them against current Anthropic pricing before relying on these numbers**; the factory records real token usage from each response, so the Costs page shows actual spend.

| Item | Per day (one episode) | Basis |
|---|---|---|
| Trend research (creative tier + ~5 web searches) | ~$0.15–0.25 | ~15k input / 2k output tokens + $0.01/search |
| Comedy + script + storyboard (creative) | ~$0.15–0.25 | ~10k input / 7k output tokens combined |
| Fact check (creative + web search) | ~$0.10–0.20 | search results dominate input |
| QA review (creative) | ~$0.05 | |
| Promotion, audience, brief, analytics (routine tier) | < $0.01 | |
| Weekly planning, amortised | ~$0.02 | |
| **AI total** | **~$0.50–0.80 / day ≈ $15–25 / month** | one regeneration adds ~$0.3 |
| Voice (espeak-ng), music, SFX, rendering | $0 | local |
| Hosting (Render standard + 10 GB disk) | ~$27 / month | check current Render pricing |
| YouTube / Instagram APIs | $0 | quota-limited, not billed |

Default hard limits: $5/day, $100/month, $2/video. A hosted natural voice (backlog) would add roughly $0.05–0.30 per video depending on provider.
