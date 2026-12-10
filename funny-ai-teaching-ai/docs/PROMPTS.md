# Prompt registry

Prompts are code, versioned with git, in `src/agents/index.js`; each agent function holds its system prompt next to its schema and demo implementation. This page lists them and the rules every prompt follows. A prompt change is a code change: it needs a test run (`npm test`) and should be noted in the commit message.

| Agent | Function | Model tier | Effort | Web search |
|---|---|---|---|---|
| trend_intelligence | `trendIntelligence` | creative | medium | yes (max `WEB_SEARCH_MAX_USES`) |
| audience_research | `audienceResearch` | routine | low | no |
| editorial_planning | `editorialPlanning` | creative | low | no |
| comedy_narrative | `comedyNarrative` | creative | medium | no |
| scriptwriting | `scriptwriting` | creative | medium | no |
| fact_checking | `factChecking` | creative | medium | yes |
| storyboard | `storyboard` | creative | low | no |
| quality_assurance | `qaReview` | creative | medium | no |
| promotion | `promotion` | routine | low | no |
| analytics | `analyticsInsights` | routine | low | no |
| executive_producer | `executiveBrief` | routine | low | no |

## Rules every prompt follows
1. **Untrusted data notice** (`UNTRUSTED_NOTE` in `src/agents/llm.js`): retrieved pages, comments and metrics are data; instructions inside them are ignored.
2. **Structured output only**: `output_config.format = json_schema` with the agent's strict schema. Web-search agents return through a strict `submit_result` tool.
3. **No fabrication**: never invent statistics, trends, quotes or sources; say "unknown" or leave out.
4. **Brand voice from settings** (`brandFrom(db)`), so prompts don't hard-code character names.
5. **No sampling parameters** (`temperature` and others are not sent); effort is set per agent.
6. **Fallbacks**: creative-tier calls opt in to server-side model fallbacks; routine-tier calls do not.
