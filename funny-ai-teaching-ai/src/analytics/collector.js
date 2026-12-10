import { now } from '../db.js';
import { log, audit } from '../lib/log.js';
import { zonedParts, zonedDate, addDays } from '../lib/time.js';
import { analyticsInsights, executiveBrief } from '../agents/index.js';

/**
 * Analytics Agent (service half): pulls platform metrics through the official APIs for verified posts.
 * Metric names are kept per platform because their definitions differ.
 */
export function analytics(ctx) {
  const { db, cfg } = ctx;

  async function collect() {
    const pubs = db.all("SELECT * FROM publications WHERE status IN ('verified','published') AND remote_id IS NOT NULL");
    let collected = 0;
    for (const p of pubs) {
      const adapter = ctx.adapters[p.platform];
      if (!adapter?.configured()) continue;
      try {
        const data = p.platform === 'youtube'
          ? await adapter.analytics(p.remote_id, { startDate: '2020-01-01', endDate: zonedDate(new Date(), cfg.timezone) })
          : await adapter.insights(p.remote_id);
        if (!data) continue;
        db.run('INSERT INTO metrics(episode_id, platform, collected_at, data) VALUES (?,?,?,?)', p.episode_id, p.platform, now(), JSON.stringify({ ...data, mock: adapter.live === false }));
        collected++;
      } catch (err) {
        log('warn', 'metrics collection failed', { episode: p.episode_id, platform: p.platform, error: err.message });
      }
    }
    return { collected };
  }

  /** Latest metrics per episode and platform, joined with the creative attributes we test. */
  function rows() {
    const latest = db.all(`SELECT m.* FROM metrics m JOIN (SELECT episode_id, platform, MAX(id) AS id FROM metrics GROUP BY episode_id, platform) x ON x.id = m.id`);
    return latest.map((m) => {
      const e = db.get('SELECT e.*, s.name AS series FROM episodes e LEFT JOIN series s ON s.id = e.series_id WHERE e.id = ?', m.episode_id);
      const r = db.get("SELECT data FROM artifacts WHERE episode_id = ? AND kind = 'render' ORDER BY version DESC LIMIT 1", m.episode_id);
      const b = db.get("SELECT data FROM artifacts WHERE episode_id = ? AND kind = 'storyboard' ORDER BY version DESC LIMIT 1", m.episode_id);
      const pub = db.get('SELECT updated_at FROM publications WHERE episode_id = ? AND platform = ?', m.episode_id, m.platform);
      const render = r ? JSON.parse(r.data) : {};
      return {
        episode: m.episode_id, platform: m.platform, metrics: JSON.parse(m.data),
        category: e?.category, series: e?.series, humor: e?.humor_mechanism, audience: e?.audience,
        duration_sec: render.durationSec ? Math.round(render.durationSec) : null,
        layouts: b ? JSON.parse(b.data).scenes.map((s) => s.layout) : [],
        publish_hour_local: pub ? zonedParts(new Date(pub.updated_at), cfg.timezone).hour : null
      };
    });
  }

  async function weeklyReview(actor = 'system') {
    const data = rows().filter((r) => !r.metrics.mock);
    const insights = await analyticsInsights({ ...ctx, brand: ctx.brand() }, { rows: data });
    db.setSetting('weekly_review', { ...insights, rows: data.length, at: now() });
    audit(db, actor, 'analytics.weekly_review', '', { rows: data.length, insufficient: insights.insufficient_data });
    return insights;
  }

  async function dailySummary() {
    const s = ctx.orchestrator.status();
    const brief = await executiveBrief({ ...ctx, brand: ctx.brand() }, { status: s });
    const yesterday = addDays(zonedDate(new Date(), cfg.timezone), -1);
    const summary = { date: yesterday, brief, published: db.all("SELECT episode_id, platform, status, remote_url FROM publications WHERE substr(updated_at,1,10) >= ?", yesterday), at: now() };
    db.setSetting('daily_summary', summary);
    return summary;
  }

  return { collect, rows, weeklyReview, dailySummary };
}
