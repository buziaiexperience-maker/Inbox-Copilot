import { PlatformError } from './youtube.js';

/**
 * Instagram Content Publishing API adapter (official Meta Graph API).
 * Needs a professional (Business or Creator) account, an access token with publishing permission
 * (instagram_content_publish, or instagram_business_content_publish for Instagram Login), and
 * the video reachable at a public HTTPS URL that Meta's servers fetch.
 * Instagram has no API scheduling: the internal scheduler calls publish() at the planned time.
 */
export function instagramAdapter({ cfg, creds, fetchImpl = fetch }) {
  const ig = cfg.instagram;
  const base = () => `${ig.graphBase}/${ig.apiVersion}`;
  const token = () => {
    const c = creds.get('instagram_token');
    if (!c?.access_token) throw new PlatformError('instagram', 'not connected (no access token). Add it in the dashboard.');
    return c.access_token;
  };

  async function graph(method, path, params = {}) {
    const url = new URL(`${base()}${path}`);
    const body = new URLSearchParams({ ...params, access_token: token() });
    const res = method === 'GET'
      ? await fetchImpl(`${url}?${body}`)
      : await fetchImpl(url, { method, headers: { 'content-type': 'application/x-www-form-urlencoded' }, body });
    const d = await res.json().catch(() => ({}));
    if (!res.ok || d.error) {
      const e = d.error || {};
      throw new PlatformError('instagram', `${method} ${path} failed: ${res.status} ${e.code || ''} ${e.message || ''}`.trim(),
        { status: res.status, retryable: res.status >= 500 || e.is_transient === true || e.code === 2, quota: [4, 17, 32, 613].includes(e.code) });
    }
    return d;
  }

  return {
    name: 'instagram',
    live: true,
    configured: () => Boolean(ig.enabled && ig.userId && creds.has('instagram_token') && cfg.publicBaseUrl.startsWith('https://')),
    async check() {
      const me = await graph('GET', `/${ig.userId}`, { fields: 'id,username,account_type' });
      if (me.account_type && !['BUSINESS', 'MEDIA_CREATOR', 'CREATOR'].includes(me.account_type)) {
        throw new PlatformError('instagram', `account type ${me.account_type} cannot publish through the API; switch to a professional account`);
      }
      const limit = await graph('GET', `/${ig.userId}/content_publishing_limit`, { fields: 'config,quota_usage' }).catch(() => null);
      return { ok: true, account: me, publishingLimit: limit?.data?.[0] || null };
    },
    async quotaLeft() {
      const d = await graph('GET', `/${ig.userId}/content_publishing_limit`, { fields: 'config,quota_usage' });
      const row = d.data?.[0];
      return row ? (row.config?.quota_total ?? 0) - (row.quota_usage ?? 0) : null;
    },
    /** Step 1: create the Reels container. Meta fetches video_url and cover_url. */
    async createContainer({ videoUrl, coverUrl, caption }) {
      const d = await graph('POST', `/${ig.userId}/media`, {
        media_type: 'REELS', video_url: videoUrl, caption: caption.slice(0, 2200),
        share_to_feed: String(ig.shareToFeed), ...(coverUrl ? { cover_url: coverUrl } : {})
      });
      return d.id;
    },
    /** Step 2: poll until FINISHED (or ERROR / EXPIRED). */
    async containerStatus(containerId) {
      const d = await graph('GET', `/${containerId}`, { fields: 'status_code,status' });
      return { code: d.status_code, detail: d.status || '' };
    },
    /** Step 3: publish. Returns the media id. */
    async publish(containerId) {
      const d = await graph('POST', `/${ig.userId}/media_publish`, { creation_id: containerId });
      return d.id;
    },
    async media(mediaId) {
      return graph('GET', `/${mediaId}`, { fields: 'id,permalink,timestamp,media_product_type' });
    },
    async insights(mediaId) {
      const d = await graph('GET', `/${mediaId}/insights`, { metric: 'reach,saved,shares,likes,comments,total_interactions,ig_reels_avg_watch_time,ig_reels_video_view_total_time' });
      return Object.fromEntries((d.data || []).map((m) => [m.name, m.values?.[0]?.value ?? m.total_value?.value ?? null]));
    },
    async refreshToken() {
      // Long-lived Instagram Login tokens can be refreshed when they are at least 24 hours old.
      const c = creds.get('instagram_token');
      const res = await fetchImpl(`${ig.graphBase.replace('graph.facebook.com', 'graph.instagram.com')}/refresh_access_token?grant_type=ig_refresh_token&access_token=${encodeURIComponent(c.access_token)}`);
      const d = await res.json();
      if (!res.ok || !d.access_token) throw new PlatformError('instagram', `token refresh failed: ${d.error?.message || res.status}`);
      creds.set('instagram_token', { ...c, access_token: d.access_token, expires_at: Date.now() + (d.expires_in || 0) * 1000 });
      return true;
    }
  };
}
