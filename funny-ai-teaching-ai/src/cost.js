import { zonedDate } from './lib/time.js';
import { log } from './lib/log.js';

/**
 * USD prices per million tokens (input, output, cache read) and per-unit service prices.
 * Keep in step with the providers' published price lists; see docs/COST-MODEL.md.
 */
export const PRICES = {
  'claude-opus-5-5': { in: 4, out: 20, cacheRead: 0.2 },
  'claude-sonnet-5-5': { in: 2, out: 10, cacheRead: 0.1 },
  'claude-haiku-5-5': { in: 0.1, out: 0.5, cacheRead: 0.01 },
  web_search_per_use: 0.01
};

export class BudgetExceededError extends Error {
  constructor(msg) { super(msg); this.code = 'BUDGET_EXCEEDED'; }
}

export function llmCost(model, usage = {}) {
  const p = PRICES[model];
  if (!p) return 0;
  const searches = usage.server_tool_use?.web_search_requests || 0;
  return ((usage.input_tokens || 0) * p.in + (usage.output_tokens || 0) * p.out +
    (usage.cache_read_input_tokens || 0) * p.cacheRead + (usage.cache_creation_input_tokens || 0) * p.in * 1.25) / 1e6 +
    searches * PRICES.web_search_per_use;
}

export function costService(db, cfg) {
  const tz = cfg.timezone;
  const limits = () => ({ ...cfg.budget, ...(db.getSetting('budget') || {}) });

  const spent = {
    day: (d = zonedDate(new Date(), tz)) => db.get('SELECT COALESCE(SUM(usd),0) AS s FROM costs WHERE day = ?', d).s,
    month: (m = zonedDate(new Date(), tz).slice(0, 7)) => db.get('SELECT COALESCE(SUM(usd),0) AS s FROM costs WHERE month = ?', m).s,
    episode: (id) => db.get('SELECT COALESCE(SUM(usd),0) AS s FROM costs WHERE episode_id = ?', id).s
  };

  return {
    limits,
    spent,
    /** Throws before a paid call when it would break a hard limit. `estimate` is the expected USD. */
    assertCanSpend(estimate, episodeId = null) {
      const l = limits();
      const day = spent.day(), month = spent.month();
      if (day + estimate > l.dailyUsd) throw new BudgetExceededError(`Daily budget reached ($${day.toFixed(2)} of $${l.dailyUsd})`);
      if (month + estimate > l.monthlyUsd) throw new BudgetExceededError(`Monthly budget reached ($${month.toFixed(2)} of $${l.monthlyUsd})`);
      if (episodeId) {
        const ep = spent.episode(episodeId);
        if (ep + estimate > l.perVideoUsd) throw new BudgetExceededError(`Per-video budget reached for ${episodeId} ($${ep.toFixed(2)} of $${l.perVideoUsd})`);
      }
    },
    record({ episodeId = null, agent, provider, model = '', operation, units = {}, usd }) {
      const at = new Date();
      const day = zonedDate(at, tz);
      db.run('INSERT INTO costs(at, day, month, episode_id, agent, provider, model, operation, units, usd) VALUES (?,?,?,?,?,?,?,?,?,?)',
        at.toISOString(), day, day.slice(0, 7), episodeId, agent, provider, model, operation, JSON.stringify(units), usd);
      const l = limits();
      const d = spent.day();
      if (d >= l.dailyUsd * 0.8) log('warn', 'budget threshold', { spentToday: d, dailyLimit: l.dailyUsd });
    },
    summary() {
      const l = limits();
      return {
        limits: l,
        today: spent.day(),
        month: spent.month(),
        byAgent: db.all("SELECT agent, ROUND(SUM(usd),4) AS usd, COUNT(*) AS calls FROM costs WHERE month = ? GROUP BY agent ORDER BY usd DESC", zonedDate(new Date(), tz).slice(0, 7)),
        byModel: db.all("SELECT provider, model, ROUND(SUM(usd),4) AS usd FROM costs WHERE month = ? GROUP BY provider, model ORDER BY usd DESC", zonedDate(new Date(), tz).slice(0, 7)),
        byEpisode: db.all("SELECT episode_id, ROUND(SUM(usd),4) AS usd FROM costs WHERE episode_id IS NOT NULL GROUP BY episode_id ORDER BY MAX(at) DESC LIMIT 30")
      };
    }
  };
}
