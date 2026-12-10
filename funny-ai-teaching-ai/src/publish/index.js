import crypto from 'node:crypto';
import path from 'node:path';
import { now } from '../db.js';
import { audit, log } from '../lib/log.js';

export class KillSwitchError extends Error { constructor() { super('Publishing is stopped by the emergency kill switch'); this.code = 'KILL_SWITCH'; } }

export const PLATFORMS = ['youtube', 'instagram'];
const DONE = ['scheduled', 'published', 'verified'];

/** Signed, expiring URL that lets Meta fetch one approved file. */
export function signedMediaUrl(cfg, secret, episodeId, file, ttlSec = 6 * 3600) {
  const exp = Math.floor(Date.now() / 1000) + ttlSec;
  const sig = crypto.createHmac('sha256', secret).update(`${episodeId}/${file}/${exp}`).digest('base64url');
  return `${cfg.publicBaseUrl}/public-media/${encodeURIComponent(episodeId)}/${encodeURIComponent(file)}?exp=${exp}&sig=${sig}`;
}
export function verifyMediaSignature(secret, episodeId, file, exp, sig) {
  if (!exp || Number(exp) < Date.now() / 1000) return false;
  const expected = crypto.createHmac('sha256', secret).update(`${episodeId}/${file}/${exp}`).digest('base64url');
  return sig && expected.length === sig.length && crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(sig));
}

/**
 * Publishing Agent (deterministic). One row per (episode, platform) is the idempotency record:
 * a platform that already succeeded is never published again, and remote ids are saved the moment
 * the platform returns them so a crash resumes by polling instead of re-uploading.
 */
export function publishService({ db, cfg, adapters, secret }) {
  const row = (episodeId, platform) => db.get('SELECT * FROM publications WHERE episode_id = ? AND platform = ?', episodeId, platform);
  const upsert = (episodeId, platform, fields) => {
    const cur = row(episodeId, platform);
    const next = { status: 'pending', remote_id: null, remote_url: null, container_id: null, scheduled_for: null, attempts: 0, last_error: '', detail: '{}', ...cur, ...fields };
    db.run(`INSERT INTO publications(episode_id, platform, idempotency_key, status, remote_id, remote_url, container_id, scheduled_for, attempts, last_error, detail, updated_at)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
            ON CONFLICT(episode_id, platform) DO UPDATE SET status=excluded.status, remote_id=excluded.remote_id, remote_url=excluded.remote_url,
            container_id=excluded.container_id, scheduled_for=excluded.scheduled_for, attempts=excluded.attempts, last_error=excluded.last_error,
            detail=excluded.detail, updated_at=excluded.updated_at`,
    episodeId, platform, `${episodeId}:${platform}`, next.status, next.remote_id, next.remote_url, next.container_id, next.scheduled_for,
    next.attempts, next.last_error, typeof next.detail === 'string' ? next.detail : JSON.stringify(next.detail), now());
    return row(episodeId, platform);
  };
  const killed = () => Boolean(db.getSetting('kill_switch', false));
  const guard = () => { if (killed()) throw new KillSwitchError(); };
  const fail = (episodeId, platform, err) => {
    const r = row(episodeId, platform);
    const attempts = (r?.attempts || 0) + 1;
    const terminal = !err.retryable || attempts >= 5;
    upsert(episodeId, platform, { attempts, last_error: String(err.message).slice(0, 1000), status: terminal ? 'failed' : r?.status || 'pending' });
    log('error', 'publish error', { episodeId, platform, error: err.message, terminal });
    return terminal;
  };

  return {
    row,
    killed,
    rows: (episodeId) => db.all('SELECT * FROM publications WHERE episode_id = ?', episodeId),
    adapterStatus: () => Object.fromEntries(PLATFORMS.map((p) => [p, { configured: adapters[p]?.configured() || false, live: adapters[p]?.live !== false }])),

    /**
     * Hand an approved episode to each platform for its slot. YouTube: upload now as private with
     * publishAt (YouTube publishes it). Instagram: recorded for the internal scheduler.
     * Unconfigured platforms get a ready-to-publish package instead.
     */
    async schedule({ episode, files, meta, publishAt, contentMode }) {
      guard();
      const results = {};
      for (const platform of PLATFORMS) {
        const cur = row(episode.id, platform);
        if (cur && [...DONE, 'package_ready'].includes(cur.status)) { results[platform] = cur.status; continue; }
        const adapter = adapters[platform];
        if (!adapter?.configured()) {
          upsert(episode.id, platform, { status: 'package_ready', scheduled_for: publishAt, detail: { reason: 'platform not connected; publish manually from the package' } });
          results[platform] = 'package_ready';
          continue;
        }
        if (adapter.live && contentMode !== 'live') {
          upsert(episode.id, platform, { status: 'failed', last_error: 'Demo-mode content (not written and fact-checked by a live model) is never sent to a live platform.' });
          results[platform] = 'blocked';
          continue;
        }
        try {
          guard();
          if (platform === 'youtube') {
            if (cur?.remote_id) { results[platform] = (upsert(episode.id, platform, { status: 'scheduled' })).status; continue; }
            upsert(episode.id, platform, { status: 'uploading', scheduled_for: publishAt });
            const futureSlot = new Date(publishAt).getTime() > Date.now() + 15 * 60_000;
            const r = await adapter.upload({
              file: path.join(cfg.mediaDir, files.youtube_short), title: meta.youtube.title,
              description: `${meta.youtube.description}\n\n${meta.youtube.hashtags.join(' ')}`, tags: meta.youtube.tags,
              publishAt: futureSlot ? publishAt : null, privacy: futureSlot ? 'private' : 'public', marker: `[${episode.id}]`
            });
            upsert(episode.id, platform, { status: 'scheduled', remote_id: r.remoteId, remote_url: r.url, detail: { deduplicated: Boolean(r.deduplicated), publishAt: futureSlot ? publishAt : 'immediate' } });
            await adapter.addToPlaylist?.(r.remoteId).catch((e) => log('warn', 'playlist add failed', { error: e.message }));
            if (files.thumbnail) await adapter.setThumbnail?.(r.remoteId, path.join(cfg.mediaDir, files.thumbnail)).catch((e) => log('warn', 'thumbnail failed (needs a verified channel)', { error: e.message }));
          } else {
            upsert(episode.id, platform, { status: 'scheduled', scheduled_for: publishAt });
          }
          results[platform] = 'scheduled';
          audit(db, 'system', 'publish.scheduled', episode.id, { platform, publishAt });
        } catch (err) {
          if (err.code === 'KILL_SWITCH') throw err;
          results[platform] = fail(episode.id, platform, err) ? 'failed' : 'retry';
        }
      }
      return results;
    },

    /** Run due Instagram publishes and confirm YouTube scheduled releases. Safe to call repeatedly. */
    async publishDue({ episode, files, meta, at = new Date() }) {
      guard();
      for (const platform of PLATFORMS) {
        const r = row(episode.id, platform);
        if (!r || r.status !== 'scheduled' || new Date(r.scheduled_for || 0) > at) continue;
        const adapter = adapters[platform];
        try {
          if (platform === 'youtube') {
            const s = await adapter.status(r.remote_id);
            if (!s.exists) { upsert(episode.id, platform, { status: 'failed', last_error: 'video no longer exists on YouTube' }); continue; }
            if (['failed', 'rejected', 'deleted'].includes(s.uploadStatus)) { upsert(episode.id, platform, { status: 'failed', last_error: `YouTube: ${s.uploadStatus} ${s.rejectionReason || ''}` }); continue; }
            if (s.privacyStatus === 'public') upsert(episode.id, platform, { status: 'published', detail: s });
            continue;
          }
          // Instagram: container -> wait -> publish. container_id is saved before polling, so retries reuse it.
          guard();
          let containerId = r.container_id;
          if (!containerId) {
            const left = await adapter.quotaLeft().catch(() => null);
            if (left !== null && left <= 0) { upsert(episode.id, platform, { last_error: 'Instagram publishing limit reached; will retry' }); continue; }
            containerId = await adapter.createContainer({
              videoUrl: signedMediaUrl(cfg, secret, episode.id, path.basename(files.instagram_reel)),
              coverUrl: files.cover ? signedMediaUrl(cfg, secret, episode.id, path.basename(files.cover)) : null,
              caption: `${meta.instagram.caption}\n\n${meta.instagram.hashtags.join(' ')}`
            });
            upsert(episode.id, platform, { container_id: containerId });
          }
          const st = await adapter.containerStatus(containerId);
          if (st.code === 'FINISHED') {
            guard();
            const mediaId = await adapter.publish(containerId);
            upsert(episode.id, platform, { status: 'published', remote_id: mediaId });
            audit(db, 'system', 'publish.published', episode.id, { platform, mediaId });
          } else if (st.code === 'ERROR' || st.code === 'EXPIRED') {
            const terminal = fail(episode.id, platform, Object.assign(new Error(`container ${st.code}: ${st.detail}`), { retryable: true }));
            if (!terminal) upsert(episode.id, platform, { container_id: null });
          }
        } catch (err) {
          if (err.code === 'KILL_SWITCH') throw err;
          fail(episode.id, platform, err);
        }
      }
      return this.rows(episode.id);
    },

    /** Confirm with the platform that the post is live, and save its public URL. */
    async verify(episode) {
      for (const platform of PLATFORMS) {
        const r = row(episode.id, platform);
        if (!r || r.status !== 'published') continue;
        try {
          if (platform === 'youtube') {
            const s = await adapters.youtube.status(r.remote_id);
            if (s.exists && s.privacyStatus === 'public' && s.uploadStatus === 'processed') upsert(episode.id, platform, { status: 'verified', remote_url: `https://www.youtube.com/shorts/${r.remote_id}`, detail: s });
          } else {
            const m = await adapters.instagram.media(r.remote_id);
            if (m?.id) upsert(episode.id, platform, { status: 'verified', remote_url: m.permalink || null, detail: m });
          }
        } catch (err) { fail(episode.id, platform, err); }
      }
      return this.rows(episode.id);
    },

    /** Aggregate state across platforms, ignoring platforms that only got a manual package. */
    aggregate(episodeId) {
      const rows = this.rows(episodeId).filter((r) => r.status !== 'package_ready');
      if (!rows.length) return 'none';
      if (rows.some((r) => ['failed'].includes(r.status))) return 'failed';
      if (rows.every((r) => r.status === 'verified')) return 'verified';
      if (rows.every((r) => ['published', 'verified'].includes(r.status))) return 'published';
      if (rows.every((r) => DONE.includes(r.status))) return 'scheduled';
      return 'in_progress';
    }
  };
}
