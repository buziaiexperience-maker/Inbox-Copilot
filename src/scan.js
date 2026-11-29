import { store } from './store.js';
import { triageEmail, loadProfile } from './triage.js';
import { fetchCandidates, labelMessage } from './gmail.js';
import { MOCK_EMAILS } from './mock-emails.js';

const mock = () => process.env.MOCK === '1';
let running = false;

/** Pull new candidate emails, triage each, queue reply drafts for approval. */
export async function runScan() {
  if (running) return { skipped: true, reason: 'Scan already running' };
  if (!mock() && !store.getTokens()) return { skipped: true, reason: 'Gmail not connected' };
  running = true;
  const started = new Date().toISOString();
  const result = { started, found: 0, queued: 0, ignored: 0, errors: [] };
  try {
    const profile = loadProfile();
    // Demo mode: every scan replays the full sample inbox so each visitor sees the whole flow
    if (mock()) store._reset();
    const query = process.env.GMAIL_QUERY || 'in:inbox newer_than:14d -category:promotions -from:me';
    const emails = mock() ? MOCK_EMAILS.filter((e) => !store.isProcessed(e.id)) : await fetchCandidates(query);
    result.found = emails.length;

    for (const email of emails) {
      try {
        const t = await triageEmail(email, profile);
        const actionable = !['not_collab', 'suspicious'].includes(t.category);
        if (actionable || t.category === 'suspicious') {
          store.upsertItem({
            ...email,
            body: email.body?.slice(0, 4000),
            triage: t,
            draft: t.reply,
            status: actionable ? 'pending' : 'flagged'
          });
          if (!mock()) await labelMessage(email.id).catch(() => {});
        }
        actionable ? result.queued++ : result.ignored++;
        store.markProcessed(email.id);
      } catch (err) {
        // Leave unprocessed so the next scan retries it
        result.errors.push({ id: email.id, subject: email.subject, error: err.message });
      }
    }
  } catch (err) {
    result.errors.push({ error: err.message });
  } finally {
    running = false;
    result.finished = new Date().toISOString();
    store.setLastScan(result);
  }
  return result;
}
