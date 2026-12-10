import fs from 'node:fs';
import path from 'node:path';
import { now } from '../db.js';
import { audit, log } from '../lib/log.js';
import { zonedDate, addDays, zonedTimeToUtc } from '../lib/time.js';
import { allowed, TransitionError, PIPELINE } from './states.js';
import { jobQueue, withLock } from './queue.js';
import { technicalGates, riskClass } from './gates.js';
import { buildContract, contractMarkdown } from './contract.js';
import * as A from '../agents/index.js';
import { EVERGREEN } from '../agents/seeds.js';
import { prepareAssets, renderVideo } from '../render/renderer.js';
import { BudgetExceededError } from '../cost.js';

export const MODES = ['manual', 'semi', 'full'];

/**
 * Executive orchestration (deterministic). AI agents are called only from stage handlers;
 * permissions, approvals, publishing, scheduling, retries and validation all live here.
 */
export function orchestrator(ctx) {
  const { db, cfg } = ctx;
  const queue = jobQueue(db);
  const tz = cfg.timezone;
  const today = () => zonedDate(new Date(), tz);

  // ---------- episodes & artifacts ----------
  const get = (id) => db.get('SELECT e.*, s.name AS series_name FROM episodes e LEFT JOIN series s ON s.id = e.series_id WHERE e.id = ?', id);
  const artifact = (id, kind) => {
    const r = db.get('SELECT data FROM artifacts WHERE episode_id = ? AND kind = ? ORDER BY version DESC LIMIT 1', id, kind);
    return r ? JSON.parse(r.data) : null;
  };
  const save = (id, kind, data) => {
    const v = (db.get('SELECT MAX(version) AS v FROM artifacts WHERE episode_id = ? AND kind = ?', id, kind).v || 0) + 1;
    db.run('INSERT INTO artifacts(episode_id, kind, version, data, created_at) VALUES (?,?,?,?,?)', id, kind, v, JSON.stringify(data), now());
    return v;
  };
  function transition(id, to, actor, reason = '') {
    const ep = get(id);
    if (!allowed(ep.state, to)) throw new TransitionError(ep.state, to);
    db.tx(() => {
      db.run('UPDATE episodes SET state = ?, state_reason = ?, updated_at = ? WHERE id = ?', to, reason, now(), id);
      db.run('INSERT INTO transitions(episode_id, from_state, to_state, actor, reason, at) VALUES (?,?,?,?,?,?)', id, ep.state, to, actor, reason, now());
    });
    log('info', 'transition', { episode: id, from: ep.state, to, actor });
    return get(id);
  }
  const note = (id, reason) => db.run('UPDATE episodes SET state_reason = ?, updated_at = ? WHERE id = ?', reason, now(), id);

  function nextId(date) {
    const d = (date || today()).replace(/-/g, '');
    const n = db.get("SELECT COUNT(*) AS n FROM episodes WHERE id LIKE ?", `FAIT-${d}-%`).n + 1;
    return `FAIT-${d}-${String(n).padStart(3, '0')}`;
  }
  function seriesFor(name, category) {
    let s = db.get('SELECT * FROM series WHERE name = ?', name);
    if (!s) {
      const id = `S${String(db.get('SELECT COUNT(*) AS n FROM series').n + 1).padStart(3, '0')}`;
      db.run('INSERT INTO series(id, name, category, created_at) VALUES (?,?,?,?)', id, name, category, now());
      s = db.get('SELECT * FROM series WHERE id = ?', id);
    }
    return s;
  }
  function createEpisode({ opportunityId = null, plan, topic, date = null, evergreen = false }) {
    const s = seriesFor(plan.series_name, plan.category);
    const prev = db.get('SELECT id, episode_number FROM episodes WHERE series_id = ? ORDER BY episode_number DESC LIMIT 1', s.id);
    const id = nextId(date);
    db.run(`INSERT INTO episodes(id, series_id, episode_number, opportunity_id, topic, category, audience, learning_objective, humor_mechanism,
            publish_date, previous_episode_id, next_teaser, state, evergreen, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    id, s.id, (prev?.episode_number || 0) + 1, opportunityId, topic, plan.category, plan.audience, plan.learning_objective, plan.humor_mechanism,
    date, prev?.id || null, plan.next_episode_teaser || '', 'IDEA', evergreen ? 1 : 0, now(), now());
    db.run('INSERT INTO transitions(episode_id, from_state, to_state, actor, reason, at) VALUES (?,?,?,?,?,?)', id, null, 'IDEA', 'editorial_planning', '', now());
    save(id, 'plan', plan);
    return get(id);
  }

  // ---------- settings: mode, pause, kill switch, readiness ----------
  const mode = () => db.getSetting('mode', 'semi');
  const paused = () => Boolean(db.getSetting('paused', false));
  function readiness() {
    const checks = db.getSetting('integration_checks', {});
    const items = [
      { id: 'live_ai', ok: cfg.llm.provider === 'anthropic', label: 'Live AI provider configured (scripts and fact-checks are real)' },
      { id: 'platform_connected', ok: Object.values(ctx.publisher.adapterStatus()).some((a) => a.configured && a.live), label: 'At least one real platform connected' },
      { id: 'private_upload_test', ok: Boolean(checks.private_upload_test?.ok), label: 'A private test upload was confirmed by the platform' },
      { id: 'budget', ok: cfg.budget.dailyUsd > 0 && cfg.budget.monthlyUsd > 0, label: 'Daily and monthly budgets set' },
      { id: 'admin_auth', ok: Boolean(cfg.auth.sessionSecret && cfg.auth.adminPassword), label: 'Administrator login configured' },
      { id: 'production_env', ok: cfg.env === 'production', label: 'Running with APP_ENV=production' }
    ];
    return { ready: items.every((i) => i.ok), items };
  }
  function setMode(next, actor, confirm = '') {
    if (!MODES.includes(next)) throw new Error('Unknown mode');
    if (next === 'full') {
      const r = readiness();
      if (!r.ready) throw Object.assign(new Error(`Fully autonomous mode needs: ${r.items.filter((i) => !i.ok).map((i) => i.label).join('; ')}`), { status: 409 });
      if (confirm !== 'ENABLE AUTONOMOUS PUBLISHING') throw Object.assign(new Error('Type ENABLE AUTONOMOUS PUBLISHING to confirm.'), { status: 400 });
    }
    db.setSetting('mode', next);
    audit(db, actor, 'mode.set', next);
  }

  // ---------- regeneration ----------
  function regenerate(id, to, feedback, actor) {
    const ep = get(id);
    if (ep.regenerations >= cfg.quality.maxRegenerations) {
      transition(id, 'QUARANTINED', actor, `Regeneration limit reached. Last issue: ${feedback}`.slice(0, 1000));
      audit(db, actor, 'episode.quarantined', id, { feedback });
      return 'QUARANTINED';
    }
    db.run('UPDATE episodes SET regenerations = regenerations + 1 WHERE id = ?', id);
    save(id, 'feedback', { feedback, from: ep.state, at: now() });
    transition(id, to, actor, `Regenerating: ${feedback}`.slice(0, 1000));
    return to;
  }

  // ---------- stage handlers ----------
  const agentCtx = () => ({ ...ctx, brand: ctx.brand() });
  const costOf = (id) => ctx.costs.spent.episode(id);

  const stages = {
    async IDEA(ep) {
      const actx = agentCtx();
      const opp = ep.opportunity_id ? db.get('SELECT * FROM opportunities WHERE id = ?', ep.opportunity_id) : null;
      if (opp) save(ep.id, 'research', { opportunity: { ...opp, scores: JSON.parse(opp.scores), evidence: JSON.parse(opp.evidence) } });
      const comedy = await A.comedyNarrative(actx, { episode: { ...ep, next_teaser: ep.next_teaser } });
      save(ep.id, 'comedy', comedy);
      return transition(ep.id, 'RESEARCHED', 'comedy_narrative');
    },
    async RESEARCHED(ep) {
      const fb = artifact(ep.id, 'feedback');
      const script = await A.scriptwriting(agentCtx(), { episode: ep, comedy: artifact(ep.id, 'comedy'), feedback: fb?.feedback || '' });
      save(ep.id, 'script', script);
      return transition(ep.id, 'SCRIPTED', 'scriptwriting');
    },
    async SCRIPTED(ep) {
      const script = artifact(ep.id, 'script');
      const fc = await A.factChecking(agentCtx(), { episode: ep, script });
      save(ep.id, 'factcheck', fc);
      if (fc.overall === 'pass') return transition(ep.id, 'FACT_CHECKED', 'fact_checking');
      const issues = fc.claims.filter((c) => c.verdict !== 'supported' && c.verdict !== 'opinion').map((c) => `${c.verdict}: "${c.claim}". ${c.suggested_fix || c.explanation}`).join('\n');
      regenerate(ep.id, 'RESEARCHED', `Fact-check ${fc.overall}:\n${issues}`, 'fact_checking');
      return get(ep.id);
    },
    async FACT_CHECKED(ep) {
      const actx = agentCtx();
      const script = artifact(ep.id, 'script');
      const board = await A.storyboard(actx, { episode: ep, script });
      save(ep.id, 'storyboard', board);
      const promo = await A.promotion(actx, { episode: ep, script });
      save(ep.id, 'promotion', promo);
      return transition(ep.id, 'STORYBOARDED', 'storyboard');
    },
    async STORYBOARDED(ep) {
      const prep = await prepareAssets(agentCtx(), { episode: ep, script: artifact(ep.id, 'script'), board: artifact(ep.id, 'storyboard') });
      save(ep.id, 'assets', prep);
      return transition(ep.id, 'ASSETS_READY', 'media_generation');
    },
    async ASSETS_READY(ep) {
      const render = await renderVideo(agentCtx(), { episode: ep, prep: artifact(ep.id, 'assets'), promotion: artifact(ep.id, 'promotion') });
      save(ep.id, 'render', render);
      return transition(ep.id, 'RENDERED', 'video_rendering');
    },
    async RENDERED(ep) {
      const actx = agentCtx();
      const script = artifact(ep.id, 'script'), board = artifact(ep.id, 'storyboard'), promo = artifact(ep.id, 'promotion');
      const factcheck = artifact(ep.id, 'factcheck'), render = artifact(ep.id, 'render'), prep = artifact(ep.id, 'assets');
      const others = db.all("SELECT e.id, e.topic, (SELECT json_extract(data, '$.hook') FROM artifacts a WHERE a.episode_id = e.id AND a.kind = 'script' ORDER BY version DESC LIMIT 1) AS hook FROM episodes e WHERE e.id != ? AND e.state NOT IN ('CANCELLED')", ep.id);
      const gates = technicalGates({ cfg, render, script, board, promo, factcheck, assetProblems: await ctx.assets.verifyEpisode(ep.id), others });
      const review = await A.qaReview(actx, { episode: ep, script, board, factcheck, technical: gates });
      gates.push({ gate: 'editorial_review', ok: review.verdict === 'pass', detail: review.blocking_issues.join('; ') || 'no blocking issues' });
      const opp = artifact(ep.id, 'research')?.opportunity;
      const risk = riskClass({ factcheck, category: ep.category, opportunity: opp });
      const contract = buildContract({ episode: ep, script, factcheck, board, promo, render, prep, risk, costUsd: costOf(ep.id), brand: actx.brand });
      const dir = path.join(cfg.mediaDir, ep.id);
      fs.writeFileSync(path.join(dir, 'script.json'), JSON.stringify(contract, null, 2));
      fs.writeFileSync(path.join(dir, 'script.md'), contractMarkdown(contract));
      const qa = { gates, review, risk, passed: gates.every((g) => g.ok), contentMode: factcheck.mode === 'live' ? 'live' : 'demo', at: now() };
      save(ep.id, 'qa', qa);
      fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ episode: ep.id, files: render.files, qa: { passed: qa.passed, gates }, contentMode: qa.contentMode, costUsd: costOf(ep.id), generatedAt: now() }, null, 2));
      fs.writeFileSync(path.join(dir, 'production-report.md'), productionReport(ep, render, qa, costOf(ep.id)));
      if (qa.passed) return transition(ep.id, 'QA_PASSED', 'quality_assurance', `risk: ${risk}`);
      const failed = gates.filter((g) => !g.ok).map((g) => `${g.gate}: ${g.detail}`).join('\n');
      const technicalOnly = gates.filter((g) => !g.ok).every((g) => ['encoding_youtube', 'encoding_instagram', 'audio_loudness', 'audio_clipping', 'subtitle_sync'].includes(g.gate));
      if (technicalOnly) regenerate(ep.id, 'STORYBOARDED', failed, 'quality_assurance');
      else if (review.verdict === 'regenerate_storyboard') regenerate(ep.id, 'FACT_CHECKED', failed, 'quality_assurance');
      else if (review.verdict === 'quarantine' || gates.find((g) => g.gate === 'copyright_eligibility' && !g.ok)) { transition(ep.id, 'QUARANTINED', 'quality_assurance', failed.slice(0, 1000)); }
      else regenerate(ep.id, 'RESEARCHED', failed, 'quality_assurance');
      return get(ep.id);
    },
    async QA_PASSED(ep) {
      if (mode() !== 'full') { note(ep.id, 'Waiting for administrator approval'); return null; }
      const qa = artifact(ep.id, 'qa');
      if (qa.risk === 'high' || ep.category === 'ai_news') { note(ep.id, 'High-risk and news content always needs a human approval'); return null; }
      if (!ep.publish_date) { note(ep.id, 'In the evergreen reserve (no date yet)'); return null; }
      return transition(ep.id, 'APPROVED', 'auto-approval', 'Fully autonomous mode: all gates passed');
    },
    async APPROVED(ep) {
      if (!ep.publish_date) { note(ep.id, 'Approved; in the evergreen reserve until a date is assigned'); return null; }
      if (ctx.publisher.killed()) { note(ep.id, 'Publishing stopped by the kill switch'); return null; }
      const publishAt = zonedTimeToUtc(ep.publish_date, cfg.scheduler.publishAt, tz).toISOString();
      const qa = artifact(ep.id, 'qa');
      const results = await ctx.publisher.schedule({ episode: ep, files: artifact(ep.id, 'render').files, meta: artifact(ep.id, 'promotion'), publishAt, contentMode: qa.contentMode });
      const agg = ctx.publisher.aggregate(ep.id);
      if (agg === 'none') { note(ep.id, 'Ready-to-publish package: no platform is connected'); return null; }
      if (agg === 'failed') { transition(ep.id, 'FAILED', 'publishing', JSON.stringify(results)); return get(ep.id); }
      if (['scheduled', 'published', 'verified'].includes(agg)) return transition(ep.id, 'SCHEDULED', 'publishing', JSON.stringify(results));
      note(ep.id, `Publishing in progress: ${JSON.stringify(results)}`);
      return null;
    },
    async SCHEDULED(ep) {
      await ctx.publisher.publishDue({ episode: ep, files: artifact(ep.id, 'render').files, meta: artifact(ep.id, 'promotion') });
      const agg = ctx.publisher.aggregate(ep.id);
      if (agg === 'failed') { transition(ep.id, 'FAILED', 'publishing', 'A platform failed; the other platforms are not republished'); return get(ep.id); }
      if (agg === 'published' || agg === 'verified') return transition(ep.id, 'PUBLISHED', 'publishing');
      return null;
    },
    async PUBLISHED(ep) {
      await ctx.publisher.verify(ep);
      if (ctx.publisher.aggregate(ep.id) === 'verified') return transition(ep.id, 'VERIFIED', 'publishing', 'Platform confirmed');
      return null;
    },
    async VERIFIED(ep) {
      const n = db.get('SELECT COUNT(*) AS n FROM metrics WHERE episode_id = ?', ep.id).n;
      const published = db.get("SELECT at FROM transitions WHERE episode_id = ? AND to_state = 'PUBLISHED' ORDER BY at DESC LIMIT 1", ep.id)?.at;
      if (n > 0 && published && Date.now() - new Date(published).getTime() > 72 * 3600_000) return transition(ep.id, 'ANALYZED', 'analytics');
      return null;
    }
  };
  const AUTO = new Set(['IDEA', 'RESEARCHED', 'SCRIPTED', 'FACT_CHECKED', 'STORYBOARDED', 'ASSETS_READY', 'RENDERED', 'QA_PASSED', 'APPROVED', 'SCHEDULED', 'PUBLISHED', 'VERIFIED']);
  const PUBLISHING = new Set(['APPROVED', 'SCHEDULED', 'PUBLISHED']);

  /** Run the handler for an episode's current state once. */
  async function runStage(id, actor = 'system') {
    const r = await withLock(db, `episode:${id}`, queue.owner, 30 * 60_000, async () => {
      const ep = get(id);
      if (!ep || !stages[ep.state]) return { skipped: true, state: ep?.state };
      if (paused() && !PUBLISHING.has(ep.state)) return { skipped: true, reason: 'paused' };
      if (PUBLISHING.has(ep.state) && ctx.publisher.killed()) { note(id, 'Publishing stopped by the kill switch'); return { skipped: true, reason: 'kill switch' }; }
      if (actor !== 'system') audit(db, actor, 'stage.run', id, { state: ep.state });
      const out = await stages[ep.state](ep);
      return { state: (out || get(id)).state };
    });
    if (!r.locked) return { skipped: true, reason: 'locked' };
    return r.value;
  }

  // ---------- planning ----------
  async function research(actor = 'system') {
    const actx = agentCtx();
    const recent = db.all('SELECT topic FROM episodes ORDER BY created_at DESC LIMIT 60').map((r) => r.topic);
    const opps = await A.trendIntelligence(actx, { recentTopics: recent, date: today() });
    const metrics = db.all('SELECT episode_id, platform, data FROM metrics ORDER BY collected_at DESC LIMIT 100').map((m) => ({ ...m, data: JSON.parse(m.data) }));
    const audience = await A.audienceResearch(actx, { performance: metrics, archive: recent });
    db.setSetting('audience_insights', { ...audience, at: now() });
    let added = 0;
    for (const o of opps) {
      const dup = db.get("SELECT id FROM opportunities WHERE lower(topic) = lower(?) AND status IN ('open','planned')", o.topic);
      if (dup) continue;
      const id = `OPP-${today().replace(/-/g, '')}-${String(++added).padStart(2, '0')}-${Math.random().toString(36).slice(2, 6)}`;
      db.run('INSERT INTO opportunities(id, topic, category, angle, kind, scores, total, evidence, status, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
        id, o.topic, o.category, o.angle, o.kind, JSON.stringify({ ...o.scores, search_demand_has_data: o.search_demand_has_data, durability: o.durability, rationale: o.rationale }), o.total, JSON.stringify(o.evidence), 'open', now());
    }
    audit(db, actor, 'research.run', '', { found: opps.length, added });
    return { found: opps.length, added };
  }

  /** Fill open dates in the rolling calendar from the ranked backlog. */
  async function planCalendar(actor = 'system') {
    const dates = [];
    for (let i = 1; i <= cfg.scheduler.calendarDays; i++) {
      const d = addDays(today(), i);
      if (!db.get("SELECT 1 AS x FROM episodes WHERE publish_date = ? AND state NOT IN ('CANCELLED','QUARANTINED','FAILED')", d)) dates.push(d);
    }
    if (!dates.length) return { planned: 0 };
    const batch = dates.slice(0, 7); // plan a week at a time to keep calls small
    const opps = db.all("SELECT * FROM opportunities WHERE status = 'open' ORDER BY total DESC LIMIT 30").map((o) => ({ ...o, scores: JSON.parse(o.scores) }));
    if (!opps.length) return { planned: 0, reason: 'no open opportunities; run research first' };
    const archive = db.all('SELECT topic FROM episodes ORDER BY created_at DESC LIMIT 80').map((r) => r.topic);
    const plans = await A.editorialPlanning(agentCtx(), { opportunities: opps, dates: batch, archive, series: db.all('SELECT name FROM series') });
    // Deterministic guard, whatever the model returned: each opportunity once, never a topic already in production.
    const active = new Set(db.all("SELECT lower(topic) AS t FROM episodes WHERE state NOT IN ('CANCELLED','QUARANTINED','FAILED')").map((r) => r.t));
    const used = new Set();
    let planned = 0, skipped = 0;
    plans.forEach((p, i) => {
      const o = opps.find((x) => x.id === p.opportunity_id && !used.has(x.id));
      if (!o || active.has(o.topic.toLowerCase())) { skipped++; return; }
      used.add(o.id); active.add(o.topic.toLowerCase());
      createEpisode({ opportunityId: o.id, plan: p, topic: o.topic, date: batch[i] });
      db.run("UPDATE opportunities SET status = 'planned' WHERE id = ?", o.id);
      planned++;
    });
    if (skipped) log('warn', 'planning skipped duplicate or unknown opportunities; dates stay open for research or the reserve', { skipped });
    audit(db, actor, 'calendar.planned', '', { planned, skipped });
    return { planned, skipped };
  }

  /** Keep a reserve of evergreen episodes produced and approved-ready, for provider outages. */
  function ensureReserve() {
    const have = db.get("SELECT COUNT(*) AS n FROM episodes WHERE evergreen = 1 AND publish_date IS NULL AND state NOT IN ('CANCELLED','QUARANTINED','FAILED')").n;
    const need = cfg.scheduler.bufferDays - have;
    const used = new Set(db.all("SELECT lower(topic) AS t FROM episodes WHERE evergreen = 1 OR state NOT IN ('CANCELLED','QUARANTINED','FAILED')").map((r) => r.t));
    let created = 0;
    for (const s of EVERGREEN) {
      if (created >= need) break;
      if (used.has(s.topic.toLowerCase())) continue;
      createEpisode({ plan: { series_name: 'Evergreen Essentials', category: s.category, audience: s.audience, learning_objective: s.objective, humor_mechanism: s.humor, next_episode_teaser: '' }, topic: s.topic, evergreen: true });
      created++;
    }
    return created;
  }

  /** If a dated episode will not be ready in time, give its slot to a ready reserve episode. */
  function fillGaps(hoursBefore = 3) {
    const swaps = [];
    for (let i = 0; i <= 1; i++) {
      const d = addDays(today(), i);
      const slot = zonedTimeToUtc(d, cfg.scheduler.publishAt, tz);
      if (slot.getTime() - Date.now() > hoursBefore * 3600_000 || slot.getTime() < Date.now()) continue;
      const ready = db.get("SELECT id FROM episodes WHERE publish_date = ? AND state IN ('APPROVED','SCHEDULED','PUBLISHED','VERIFIED','ANALYZED')", d);
      if (ready) continue;
      const reserve = db.get("SELECT id FROM episodes WHERE evergreen = 1 AND publish_date IS NULL AND state IN ('QA_PASSED','APPROVED') ORDER BY created_at LIMIT 1");
      if (!reserve) { log('warn', 'no reserve episode available', { date: d }); continue; }
      const late = db.get("SELECT id FROM episodes WHERE publish_date = ? AND state NOT IN ('CANCELLED')", d);
      if (late) db.run('UPDATE episodes SET publish_date = NULL, state_reason = ? WHERE id = ?', `Moved off ${d}: not ready in time`, late.id);
      db.run('UPDATE episodes SET publish_date = ?, updated_at = ? WHERE id = ?', d, now(), reserve.id);
      audit(db, 'system', 'calendar.reserve_swap', reserve.id, { date: d, replaced: late?.id || null });
      swaps.push({ date: d, reserve: reserve.id, replaced: late?.id || null });
    }
    return swaps;
  }

  // ---------- worker ----------
  /** One pass: enqueue due stage work (idempotent keys), then run queued jobs. */
  async function tick({ maxJobs = 5 } = {}) {
    queue.recoverStale();
    if (mode() !== 'manual') {
      const eps = db.all(`SELECT * FROM episodes WHERE state IN (${[...AUTO].map(() => '?').join(',')})`, ...AUTO);
      for (const ep of eps) {
        if (paused() && !PUBLISHING.has(ep.state)) continue;
        // Creative stages are keyed per state and attempt so a regeneration gets a fresh job; polling stages per hour.
        const poll = ['QA_PASSED', 'APPROVED', 'SCHEDULED', 'PUBLISHED', 'VERIFIED'].includes(ep.state);
        const key = poll ? `stage:${ep.id}:${ep.state}:${new Date().toISOString().slice(0, 13)}:${Math.floor(new Date().getMinutes() / 10)}` : `stage:${ep.id}:${ep.state}:r${ep.regenerations}`;
        queue.enqueue({ key, kind: 'stage', episodeId: ep.id, maxAttempts: cfg.quality.maxStageAttempts });
      }
    }
    const results = [];
    for (let i = 0; i < maxJobs; i++) {
      const job = queue.claim();
      if (!job) break;
      try {
        const r = await runStage(job.episode_id);
        queue.complete(job.id, r);
        results.push({ job: job.id, ...r });
      } catch (err) {
        if (err instanceof BudgetExceededError) {
          // Budget stops are not failures: wait an hour without using up an attempt.
          db.run("UPDATE jobs SET status = 'queued', attempts = attempts - 1, last_error = ?, run_after = ?, updated_at = ? WHERE id = ?",
            err.message, new Date(Date.now() + 3600_000).toISOString(), now(), job.id);
          note(job.episode_id, `Paused: ${err.message}`);
          results.push({ job: job.id, error: err.message, outcome: 'budget_wait' });
          continue;
        }
        const outcome = queue.fail(job.id, err);
        log('error', 'stage failed', { episode: job.episode_id, error: err.message, outcome });
        if (outcome === 'dead') {
          const ep = get(job.episode_id);
          if (ep && PIPELINE.includes(ep.state) && allowed(ep.state, 'FAILED')) transition(ep.id, 'FAILED', 'orchestrator', `${err.message}`.slice(0, 1000));
        }
        results.push({ job: job.id, error: err.message, outcome });
      }
    }
    return results;
  }

  // ---------- admin actions ----------
  function approve(id, actor) {
    const ep = get(id);
    if (ep.state !== 'QA_PASSED') throw Object.assign(new Error(`Only QA_PASSED episodes can be approved (this one is ${ep.state})`), { status: 409 });
    audit(db, actor, 'episode.approved', id);
    return transition(id, 'APPROVED', actor, 'Approved by administrator');
  }
  function reject(id, actor, { reason, action = 'regenerate' }) {
    const ep = get(id);
    audit(db, actor, 'episode.rejected', id, { reason, action });
    if (action === 'cancel') return transition(id, 'CANCELLED', actor, reason);
    if (!['QA_PASSED', 'APPROVED', 'QUARANTINED', 'FAILED', 'RENDERED'].includes(ep.state)) throw Object.assign(new Error('This episode cannot be sent back now'), { status: 409 });
    db.run('UPDATE episodes SET regenerations = 0 WHERE id = ?', id);
    save(id, 'feedback', { feedback: `Administrator: ${reason}`, from: ep.state, at: now() });
    return transition(id, 'RESEARCHED', actor, `Sent back: ${reason}`);
  }
  function retry(id, actor) {
    const ep = get(id);
    if (!['FAILED', 'QUARANTINED'].includes(ep.state)) throw Object.assign(new Error('Only failed or quarantined episodes can be retried'), { status: 409 });
    // Resume from the last state that completed, never repeating platform actions that succeeded.
    const last = db.all('SELECT to_state FROM transitions WHERE episode_id = ? ORDER BY id DESC', id).map((r) => r.to_state).find((s) => PIPELINE.includes(s) && PIPELINE.indexOf(s) <= PIPELINE.indexOf('APPROVED')) || 'IDEA';
    db.run("UPDATE publications SET status = 'pending', attempts = 0, last_error = '' WHERE episode_id = ? AND status = 'failed'", id);
    db.run('UPDATE episodes SET regenerations = 0 WHERE id = ?', id);
    audit(db, actor, 'episode.retry', id, { resumeAt: last });
    return transition(id, last, actor, 'Retry requested');
  }

  function status() {
    const counts = Object.fromEntries(db.all('SELECT state, COUNT(*) AS n FROM episodes GROUP BY state').map((r) => [r.state, r.n]));
    const ready = db.all("SELECT DISTINCT publish_date FROM episodes WHERE publish_date > ? AND state IN ('QA_PASSED','APPROVED','SCHEDULED')", today()).length;
    const reserve = db.get("SELECT COUNT(*) AS n FROM episodes WHERE evergreen = 1 AND publish_date IS NULL AND state IN ('QA_PASSED','APPROVED')").n;
    return {
      mode: mode(), paused: paused(), killSwitch: ctx.publisher.killed(), counts,
      bufferDays: ready, reserveReady: reserve,
      quarantined: counts.QUARANTINED || 0, failed: counts.FAILED || 0,
      quarantinedIds: db.all("SELECT id FROM episodes WHERE state = 'QUARANTINED'").map((r) => r.id),
      spentToday: ctx.costs.spent.day(), jobs: queue.stats(), deadJobs: queue.dead().length, readiness: readiness()
    };
  }

  return { get, artifact, save, transition, createEpisode, runStage, tick, research, planCalendar, ensureReserve, fillGaps, approve, reject, retry, status, mode, setMode, readiness, queue, stages };
}

function productionReport(ep, render, qa, cost) {
  return [
    `# Production report: ${ep.id}`, '', `Topic: ${ep.topic}`, `Content mode: ${qa.contentMode}${qa.contentMode !== 'live' ? ' (demo content: never published to live platforms)' : ''}`,
    `Duration: ${render.durationSec.toFixed(1)} s · Size: ${(render.sizeBytes / 1e6).toFixed(1)} MB · Video: ${render.video.codec_name} ${render.video.width}x${render.video.height} ${render.video.r_frame_rate} ${render.video.pix_fmt} · Audio: ${render.audio.codec_name} ${render.audio.sample_rate} Hz`,
    `Loudness: ${render.loudness.integratedLufs} LUFS, true peak ${render.loudness.truePeakDbfs} dBFS`, `Captions: ${render.captions.cues} cues (${render.captions.timingSource})`,
    `Cost: $${cost.toFixed(4)} · Risk: ${qa.risk}`, '', '## Gates', '', '| Gate | Result | Detail |', '|---|---|---|',
    ...qa.gates.map((g) => `| ${g.gate} | ${g.ok ? 'pass' : '**FAIL**'} | ${String(g.detail).replace(/\|/g, '/')} |`), '',
    '## Editorial review', ...Object.entries(qa.review.scores).map(([k, v]) => `- ${k}: ${v}/10`), ...qa.review.suggestions.map((s) => `- Suggestion: ${s}`)
  ].join('\n');
}
