# Agent specifications

The live registry, with model, tools, escalation and run counts, is in `src/agents/index.js` (`AGENTS`) and on the dashboard's Agents page. Every AI agent:
- returns JSON validated against a strict schema in `src/schemas/index.js` (no extra fields); invalid output is an error, never silently repaired;
- is budget-checked before the call, and its cost is recorded even when the call fails afterwards;
- is logged to `agent_runs` (agent, episode, model, status, duration, cost);
- has a deterministic demo implementation used when no API key is set, which is clearly labelled as demo content and can never be published to a live platform.

| Agent | Kind | Model tier | Tools | Output schema | Escalates to |
|---|---|---|---|---|---|
| executive_producer | ai | routine | – | PRODUCER | admin |
| trend_intelligence | ai | creative | web_search | TREND | editorial_planning |
| audience_research | ai | routine | – | AUDIENCE | editorial_planning |
| editorial_planning | ai | creative | – | PLAN | executive_producer |
| comedy_narrative | ai | creative | – | COMEDY | scriptwriting |
| scriptwriting | ai | creative | – | SCRIPT | fact_checking |
| fact_checking | ai | creative | web_search | FACTCHECK | admin (quarantine) |
| creative_direction | service | – | – | brand rules | storyboard |
| storyboard | ai | creative | – | STORYBOARD | quality_assurance |
| media_generation | service | – | – | asset registry | quality_assurance |
| voiceover | service | – | – | audio files | quality_assurance |
| video_rendering | service | – | – | outputs + manifest | quality_assurance |
| quality_assurance | ai + service | creative | – | QA + technical gates | admin (quarantine) |
| publishing | service | – | – | publications | admin |
| promotion | ai | routine | – | PROMOTION | publishing |
| analytics | ai + service | routine | – | ANALYTICS | editorial_planning |
| cost_operations | service | – | – | costs | admin |

## Guards in code, not just in prompts
- **Trend intelligence:** a source URL that was not returned by a search the agent actually ran is removed. A "trending" claim without remaining evidence becomes evergreen. Opportunity scores are computed in code from weighted sub-scores.
- **Fact checking:** "supported" without a retrieved source becomes "unverified". Any "contradicted" claim fails the episode.
- **QA:** the model's pass is overridden to fail if any editorial score is below 6. Technical gates are computed, not judged.
- **Analytics:** pattern findings are dropped unless they meet the minimum sample size.
- **Storyboard:** the scene count and line coverage are checked and repaired against the script.
