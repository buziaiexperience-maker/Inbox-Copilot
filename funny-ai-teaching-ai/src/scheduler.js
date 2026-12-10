import { nextRunAt, zonedDate } from './lib/time.js';
import { log } from './lib/log.js';

/**
 * Wall-clock schedules in the channel timezone (default America/New_York, DST-aware).
 * Each slot runs at most once: the last completed slot is stored per schedule.
 */
export function schedules(cfg) {
  const s = cfg.scheduler;
  return [
    { name: 'research', at: s.researchAt, run: (f) => f.orchestrator.research().then(() => f.orchestrator.planCalendar()) },
    { name: 'reserve', at: s.researchAt, run: (f) => f.orchestrator.ensureReserve() },
    { name: 'daily_summary', at: s.produceAt, run: (f) => f.analytics.dailySummary() },
    { name: 'weekly_review', at: s.produceAt, weekday: s.weeklyReviewDay, run: (f) => f.analytics.weeklyReview() }
  ];
}

export function dueSlots(cfg, lastRuns, at = new Date()) {
  const due = [];
  for (const job of schedules(cfg)) {
    // The most recent slot at or before `at`: search from 8 days back.
    let slot = null;
    let from = new Date(at.getTime() - 8 * 86400_000);
    for (let i = 0; i < 9; i++) {
      const n = nextRunAt(from, job.at, cfg.timezone, job.weekday ?? null);
      if (n > at) break;
      slot = n;
      from = new Date(n.getTime() + 60_000);
    }
    if (slot && (!lastRuns[job.name] || new Date(lastRuns[job.name]) < slot) && at - slot < 6 * 3600_000) due.push({ job, slot });
  }
  return due;
}

export function startScheduler(factory, { intervalMs = 60_000 } = {}) {
  const { db, cfg } = factory;
  let running = false;
  const beat = async () => {
    if (running) return;
    running = true;
    try {
      const last = db.getSetting('scheduler_last', {});
      for (const { job, slot } of dueSlots(cfg, last)) {
        log('info', 'scheduled job', { job: job.name, slot: slot.toISOString(), localDate: zonedDate(slot, cfg.timezone) });
        try { await job.run(factory); } catch (err) { log('error', 'scheduled job failed', { job: job.name, error: err.message }); }
        db.setSetting('scheduler_last', { ...db.getSetting('scheduler_last', {}), [job.name]: slot.toISOString() });
      }
      factory.orchestrator.fillGaps();
      if (Date.now() - (db.getSetting('metrics_last', 0)) > cfg.scheduler.analyticsEveryHours * 3600_000) {
        await factory.analytics.collect().catch((e) => log('error', 'metrics failed', { error: e.message }));
        db.setSetting('metrics_last', Date.now());
      }
      await factory.orchestrator.tick();
    } catch (err) {
      log('error', 'scheduler beat failed', { error: err.message });
    } finally {
      running = false;
    }
  };
  const timer = setInterval(beat, intervalMs);
  beat();
  return () => clearInterval(timer);
}
