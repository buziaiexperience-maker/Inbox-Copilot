import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { loadConfig } from '../src/config.js';
import { costService } from '../src/cost.js';
import { llmClient, validate } from '../src/agents/llm.js';
import * as A from '../src/agents/index.js';
import { DEFAULT_BRAND } from '../src/brand.js';
import * as S from '../src/schemas/index.js';
import { EVERGREEN } from '../src/agents/seeds.js';

process.env.LOG_SILENT = '1';

/** Fake Anthropic client: returns scripted messages and records every request. */
function fakeClient(responses) {
  const calls = [];
  return {
    calls,
    beta: { messages: { stream: (params) => { calls.push(params); const r = responses.shift(); return { finalMessage: async () => (typeof r === 'function' ? r(params) : r) }; } } }
  };
}
const usage = { input_tokens: 1000, output_tokens: 500 };
const msg = (content, extra = {}) => ({ model: 'claude-opus-5-5', stop_reason: 'end_turn', usage, content, ...extra });
const live = (responses, env = {}) => {
  const db = openDb(':memory:');
  const cfg = loadConfig({ ANTHROPIC_API_KEY: 'x', BUDGET_DAILY_USD: '5', ...env });
  const costs = costService(db, cfg);
  const client = fakeClient(responses);
  return { db, cfg, costs, client, ctx: { db, cfg, brand: DEFAULT_BRAND, llm: llmClient({ db, cfg, costs, client }) } };
};

test('every agent mock output satisfies its contract (demo mode)', async () => {
  const db = openDb(':memory:');
  const cfg = loadConfig({ MOCK_LLM: '1' });
  const ctx = { db, cfg, brand: DEFAULT_BRAND, llm: llmClient({ db, cfg, costs: costService(db, cfg) }) };
  const opps = await A.trendIntelligence(ctx, { date: '2026-12-10' });
  assert.equal(opps.length, EVERGREEN.length);
  assert.ok(opps.every((o) => o.kind === 'evergreen' && o.scores.search_demand === 0 && o.total > 0));
  const plans = await A.editorialPlanning(ctx, { opportunities: opps.map((o, i) => ({ ...o, id: `O${i}` })), dates: ['2026-12-11', '2026-12-12'] });
  assert.equal(plans.length, 2);
  const episode = { id: 'E1', topic: EVERGREEN[1].topic, audience: 'beginners', learning_objective: 'x', humor_mechanism: 'personification', category: 'ai_misconceptions' };
  const comedy = await A.comedyNarrative(ctx, { episode });
  const script = await A.scriptwriting(ctx, { episode, comedy });
  assert.equal(script.scenes[0].purpose, 'hook');
  const fc = await A.factChecking(ctx, { episode, script });
  assert.equal(fc.mode, 'mock');
  const board = await A.storyboard(ctx, { episode, script });
  assert.equal(board.scenes.length, script.scenes.length);
  assert.ok(validate(S.PROMOTION_SCHEMA, await A.promotion(ctx, { episode, script })).ok);
  assert.equal(db.get("SELECT COUNT(*) AS n FROM agent_runs WHERE status = 'mock'").n, 7);
});

test('trend agent: sources the model did not actually retrieve are dropped and the trend is downgraded', async () => {
  const o = (topic, url) => ({ topic, category: 'ai_news', kind: 'trend', angle: 'a', rationale: 'r', durability: 'temporary', search_demand_has_data: true,
    evidence: [{ claim: 'c', source_url: url, source_title: 't', published: '2026-12-01' }],
    scores: { audience_relevance: 9, educational_value: 8, humor_potential: 7, timeliness: 10, visual_potential: 7, originality: 7, search_demand: 9, production_feasibility: 8, copyright_risk: 2, misinformation_risk: 3 } });
  const { ctx, client } = live([msg([
    { type: 'server_tool_use', id: 's1', name: 'web_search', input: { query: 'ai news' } },
    { type: 'web_search_tool_result', tool_use_id: 's1', content: [{ type: 'web_search_result', url: 'https://real.example/a', title: 'A' }] },
    { type: 'tool_use', id: 't1', name: 'submit_result', input: { opportunities: [o('Real one', 'https://real.example/a'), o('Made up', 'https://invented.example/x')] } }
  ], { stop_reason: 'tool_use', usage: { ...usage, server_tool_use: { web_search_requests: 1 } } })]);
  const out = await A.trendIntelligence(ctx, { date: '2026-12-10' });
  assert.equal(out[0].kind, 'trend'); assert.equal(out[0].evidence.length, 1);
  assert.equal(out[1].kind, 'evergreen', 'no verifiable evidence -> not a trend');
  assert.equal(out[1].evidence.length, 0); assert.equal(out[1].scores.timeliness, 0);
  assert.equal(client.calls[0].tools[0].type, 'web_search_20260318');
  assert.match(client.calls[0].system, /untrusted data/);
});

test('fact-check: "supported" without a retrieved source is downgraded and blocks the critical claim', async () => {
  const script = { claims: [{ text: 'LLMs predict the next token.', critical: true }, { text: 'Robots love pizza.', critical: false }], scenes: [{ lines: [{ speaker: 'teacher', text: 'hi' }] }] };
  const { ctx } = live([msg([
    { type: 'web_search_tool_result', tool_use_id: 's1', content: [{ type: 'web_search_result', url: 'https://docs.example/tokens', title: 'Docs' }] },
    { type: 'tool_use', id: 't1', name: 'submit_result', input: { overall: 'pass', summary: 'ok', claims: [
      { claim: 'LLMs predict the next token.', verdict: 'supported', explanation: 'e', source_urls: ['https://hallucinated.example/x'], suggested_fix: '' },
      { claim: 'Robots love pizza.', verdict: 'opinion', explanation: 'joke', source_urls: [], suggested_fix: '' }] } }
  ], { stop_reason: 'tool_use' })]);
  const fc = await A.factChecking(ctx, { episode: { id: 'E1' }, script });
  assert.equal(fc.claims[0].verdict, 'unverifiable');
  assert.equal(fc.overall, 'needs_fix', 'model said pass; code says no');
});

test('fact-check: a contradicted claim fails the episode', async () => {
  const script = { claims: [{ text: 'X', critical: false }], scenes: [] };
  const { ctx } = live([msg([{ type: 'tool_use', id: 't', name: 'submit_result', input: { overall: 'pass', summary: '', claims: [{ claim: 'X', verdict: 'contradicted', explanation: '', source_urls: [], suggested_fix: 'Say Y' }] } }], { stop_reason: 'tool_use' })]);
  assert.equal((await A.factChecking(ctx, { episode: { id: 'E' }, script })).overall, 'fail');
});

test('llm client: structured output request shape, cost recorded, budget blocks before the call', async () => {
  const good = { premise: 'p', humor_mechanism: 'exaggeration', analogy: 'a', running_joke: 'r', beats: [], avoid: [] };
  const { ctx, client, db } = live([msg([{ type: 'text', text: JSON.stringify(good) }])]);
  const out = await A.comedyNarrative(ctx, { episode: { id: 'E1', topic: 't', learning_objective: 'o', audience: 'a', humor_mechanism: 'exaggeration' } });
  assert.equal(out.premise, 'p');
  const p = client.calls[0];
  assert.equal(p.model, 'claude-opus-5-5');
  assert.equal(p.output_config.format.type, 'json_schema');
  assert.equal(p.fallbacks, 'default');
  assert.ok(!('thinking' in p) && !('temperature' in p));
  const row = db.get('SELECT * FROM costs');
  assert.equal(row.agent, 'comedy_narrative'); assert.ok(Math.abs(row.usd - 0.014) < 1e-9);

  const tight = live([msg([{ type: 'text', text: '{}' }])], { BUDGET_DAILY_USD: '0.01' });
  await assert.rejects(A.comedyNarrative(tight.ctx, { episode: { id: 'E1', topic: 't', learning_objective: 'o', audience: 'a', humor_mechanism: 'x' } }), /Daily budget/);
  assert.equal(tight.client.calls.length, 0, 'no API call was made');
});

test('llm client: routine agents use the cheaper model without fallbacks; bad output and refusals raise and still record cost', async () => {
  const { ctx, client, db } = live([msg([{ type: 'text', text: '{"nope": true}' }]), msg([], { stop_reason: 'refusal', stop_details: { category: 'cyber' } })]);
  await assert.rejects(A.promotion(ctx, { episode: { id: 'E1', topic: 't', learning_objective: 'o', category: 'ai_tools' }, script: { hook: 'h', claims: [], next_episode_teaser: '', working_title: 'w', learning_objective: 'o' } }), /does not match its contract/);
  assert.equal(client.calls[0].model, 'claude-haiku-5-5');
  assert.ok(!('fallbacks' in client.calls[0]));
  await assert.rejects(A.comedyNarrative(ctx, { episode: { id: 'E1', topic: 't', learning_objective: 'o', audience: 'a', humor_mechanism: 'x' } }), /declined/);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM costs').n, 2, 'failed calls are still billed and recorded');
  assert.equal(db.get("SELECT COUNT(*) AS n FROM agent_runs WHERE status = 'error'").n, 2);
});

test('QA review: a "pass" with a low score or a blocking issue is overridden', async () => {
  const review = { scores: { educational_clarity: 9, originality: 9, humor_relevance: 4, hook_quality: 9, narrative_coherence: 9, visual_relevance: 9, brand_consistency: 9, accessibility: 9, metadata_accuracy: 9 }, blocking_issues: [], suggestions: [], verdict: 'pass' };
  const { ctx } = live([msg([{ type: 'text', text: JSON.stringify(review) }])]);
  const r = await A.qaReview(ctx, { episode: { id: 'E' }, script: {}, board: {}, factcheck: {}, technical: [] });
  assert.equal(r.verdict, 'regenerate_script');
  assert.match(r.blocking_issues.join(), /humor_relevance/);
});

test('analytics: findings with too few samples are dropped and nothing auto-applies on thin data', async () => {
  const res = { summary: 's', insufficient_data: false, findings: [{ dimension: 'hook', observation: 'one viral video', sample_size: 1, confidence: 'high' }], recommendations: [{ change: 'Only make videos like the viral one', reason: 'it did well', apply_automatically: true }] };
  const { ctx } = live([msg([{ type: 'text', text: JSON.stringify(res) }])]);
  const out = await A.analyticsInsights(ctx, { rows: [{ episode: 'E1' }] });
  assert.equal(out.findings.length, 0);
  assert.equal(out.insufficient_data, true);
  assert.equal(out.recommendations[0].apply_automatically, false);
});

test('opportunity score: risks lower the score; search demand only counts with data', () => {
  const base = { search_demand_has_data: false, scores: { audience_relevance: 8, educational_value: 8, humor_potential: 8, timeliness: 8, visual_potential: 8, originality: 8, search_demand: 10, production_feasibility: 8, copyright_risk: 0, misinformation_risk: 0 } };
  const risky = { ...base, scores: { ...base.scores, copyright_risk: 10, misinformation_risk: 10 } };
  assert.ok(A.scoreOpportunity(base) > A.scoreOpportunity(risky));
  assert.equal(A.scoreOpportunity(base), A.scoreOpportunity({ ...base, scores: { ...base.scores, search_demand: 0 } }));
});
