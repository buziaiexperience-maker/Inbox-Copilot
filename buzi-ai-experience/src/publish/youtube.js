import fs from 'node:fs';

/**
 * YouTube Data API v3 adapter (official API, OAuth 2.0). Never creates channels; refuses to run
 * if the authorized channel differs from YOUTUBE_CHANNEL_ID.
 * Scopes requested: youtube.upload, youtube (playlists, thumbnails), yt-analytics.readonly.
 */
export const YOUTUBE_SCOPES = [
  'https://www.googleapis.com/auth/youtube.upload',
  'https://www.googleapis.com/auth/youtube',
  'https://www.googleapis.com/auth/yt-analytics.readonly'
];

export class PlatformError extends Error {
  constructor(platform, msg, { status = 0, retryable = false, quota = false } = {}) {
    super(`${platform}: ${msg}`); this.platform = platform; this.status = status; this.retryable = retryable; this.quota = quota;
  }
}

export function youtubeAdapter({ cfg, creds, fetchImpl = fetch }) {
  const y = cfg.youtube;
  const credName = 'youtube_oauth';

  async function accessToken() {
    const c = creds.get(credName);
    if (!c?.refresh_token) throw new PlatformError('youtube', 'not connected (no refresh token). Connect the channel in the dashboard.');
    if (c.access_token && c.expires_at > Date.now() + 60_000) return c.access_token;
    const res = await fetchImpl(`${y.oauthBase}/token`, {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: y.clientId, client_secret: y.clientSecret, refresh_token: c.refresh_token, grant_type: 'refresh_token' })
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new PlatformError('youtube', `token refresh failed (${body.error || res.status})${body.error === 'invalid_grant' ? ': the channel must be reconnected' : ''}`, { status: res.status, retryable: res.status >= 500 });
    }
    creds.set(credName, { ...c, access_token: body.access_token, expires_at: Date.now() + (body.expires_in || 3600) * 1000 });
    return body.access_token;
  }

  async function api(method, pathAndQuery, { json, headers = {}, body, raw = false } = {}) {
    const token = await accessToken();
    const res = await fetchImpl(`${y.apiBase}${pathAndQuery}`, {
      method, headers: { authorization: `Bearer ${token}`, ...(json ? { 'content-type': 'application/json' } : {}), ...headers },
      body: json ? JSON.stringify(json) : body
    });
    if (raw) return res;
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const reason = data.error?.errors?.[0]?.reason || data.error?.status || '';
      throw new PlatformError('youtube', `${method} ${pathAndQuery.split('?')[0]} failed: ${res.status} ${reason} ${data.error?.message || ''}`.trim(),
        { status: res.status, retryable: res.status >= 500 || res.status === 429, quota: /quota|rateLimit/i.test(reason) });
    }
    return data;
  }

  /** The authorized channel; must match the configured channel id. */
  async function channel() {
    const d = await api('GET', '/youtube/v3/channels?part=id,snippet,contentDetails,status&mine=true');
    const ch = d.items?.[0];
    if (!ch) throw new PlatformError('youtube', 'the authorized Google account has no YouTube channel. This platform never creates channels.');
    if (y.channelId && ch.id !== y.channelId) throw new PlatformError('youtube', `authorized channel ${ch.id} does not match YOUTUBE_CHANNEL_ID ${y.channelId}`);
    return { id: ch.id, title: ch.snippet?.title, uploadsPlaylist: ch.contentDetails?.relatedPlaylists?.uploads, longUploadsStatus: ch.status?.longUploadsStatus };
  }

  /** Look for a video that already carries this idempotency marker (guards against a crash after upload). */
  async function findExisting(marker) {
    const ch = await channel();
    if (!ch.uploadsPlaylist) return null;
    const d = await api('GET', `/youtube/v3/playlistItems?part=snippet&maxResults=50&playlistId=${encodeURIComponent(ch.uploadsPlaylist)}`);
    const hit = (d.items || []).find((i) => (i.snippet?.description || '').includes(marker));
    return hit ? hit.snippet.resourceId.videoId : null;
  }

  return {
    name: 'youtube',
    live: true,
    configured: () => Boolean(y.enabled && y.clientId && y.clientSecret && creds.has(credName)),
    async check() {
      const ch = await channel();
      return { ok: true, channel: ch };
    },
    /**
     * Uploads as private with publishAt (YouTube's own scheduler) or with the requested privacy.
     * Returns { remoteId, url, status }.
     */
    async upload({ file, title, description, tags, publishAt, marker, privacy }) {
      const existing = await findExisting(marker);
      if (existing) return { remoteId: existing, url: `https://www.youtube.com/shorts/${existing}`, status: 'uploaded', deduplicated: true };
      const status = publishAt
        ? { privacyStatus: 'private', publishAt, selfDeclaredMadeForKids: false, containsSyntheticMedia: true }
        : { privacyStatus: privacy || y.defaultPrivacy, selfDeclaredMadeForKids: false, containsSyntheticMedia: true };
      const meta = { snippet: { title: title.slice(0, 100), description: `${description}\n\n${marker}`.slice(0, 5000), tags, categoryId: y.categoryId }, status };
      const size = fs.statSync(file).size;
      const init = await api('POST', '/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status', {
        json: meta, headers: { 'x-upload-content-type': 'video/mp4', 'x-upload-content-length': String(size) }, raw: true
      });
      if (!init.ok) throw new PlatformError('youtube', `upload session failed: ${init.status} ${(await init.text()).slice(0, 300)}`, { status: init.status, retryable: init.status >= 500 });
      const location = init.headers.get('location');
      if (!location) throw new PlatformError('youtube', 'upload session returned no location');
      const token = await accessToken();
      const put = await fetchImpl(location, { method: 'PUT', headers: { authorization: `Bearer ${token}`, 'content-type': 'video/mp4', 'content-length': String(size) }, body: fs.readFileSync(file) });
      const video = await put.json().catch(() => ({}));
      if (!put.ok || !video.id) throw new PlatformError('youtube', `upload failed: ${put.status} ${video.error?.message || ''}`, { status: put.status, retryable: put.status >= 500 });
      return { remoteId: video.id, url: `https://www.youtube.com/shorts/${video.id}`, status: 'uploaded' };
    },
    async addToPlaylist(videoId, playlistId = y.playlistId) {
      if (!playlistId) return null;
      return api('POST', '/youtube/v3/playlistItems?part=snippet', { json: { snippet: { playlistId, resourceId: { kind: 'youtube#video', videoId } } } });
    },
    async setThumbnail(videoId, jpg) {
      // Custom thumbnails need a verified channel; failure here is reported but not fatal.
      return api('POST', `/upload/youtube/v3/thumbnails/set?videoId=${encodeURIComponent(videoId)}`, { headers: { 'content-type': 'image/jpeg' }, body: fs.readFileSync(jpg) });
    },
    /** Platform-confirmed state. */
    async status(videoId) {
      const d = await api('GET', `/youtube/v3/videos?part=status,processingDetails,snippet&id=${encodeURIComponent(videoId)}`);
      const v = d.items?.[0];
      if (!v) return { exists: false };
      return {
        exists: true,
        uploadStatus: v.status?.uploadStatus,          // uploaded | processed | failed | rejected | deleted
        privacyStatus: v.status?.privacyStatus,        // private | unlisted | public
        publishAt: v.status?.publishAt || null,
        processing: v.processingDetails?.processingStatus || null,
        rejectionReason: v.status?.rejectionReason || v.status?.failureReason || null
      };
    },
    async analytics(videoId, { startDate, endDate }) {
      const token = await accessToken();
      const params = new URLSearchParams({ ids: 'channel==MINE', startDate, endDate, metrics: 'views,engagedViews,estimatedMinutesWatched,averageViewDuration,averageViewPercentage,likes,comments,shares,subscribersGained', dimensions: 'video', filters: `video==${videoId}` });
      const res = await fetchImpl(`https://youtubeanalytics.googleapis.com/v2/reports?${params}`, { headers: { authorization: `Bearer ${token}` } });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new PlatformError('youtube', `analytics failed: ${res.status} ${d.error?.message || ''}`, { status: res.status, retryable: res.status >= 500 });
      const row = d.rows?.[0];
      return row ? Object.fromEntries(d.columnHeaders.map((h, i) => [h.name, row[i]])) : null;
    }
  };
}

export function youtubeAuthUrl(cfg, redirectUri, state) {
  const p = new URLSearchParams({
    client_id: cfg.youtube.clientId, redirect_uri: redirectUri, response_type: 'code', access_type: 'offline',
    prompt: 'consent', include_granted_scopes: 'true', scope: YOUTUBE_SCOPES.join(' '), state
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${p}`;
}

export async function youtubeExchangeCode(cfg, code, redirectUri, fetchImpl = fetch) {
  const res = await fetchImpl(`${cfg.youtube.oauthBase}/token`, {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code, client_id: cfg.youtube.clientId, client_secret: cfg.youtube.clientSecret, redirect_uri: redirectUri, grant_type: 'authorization_code' })
  });
  const d = await res.json();
  if (!res.ok || !d.refresh_token) throw new Error(`Google did not return a refresh token (${d.error || res.status})`);
  return { refresh_token: d.refresh_token, access_token: d.access_token, expires_at: Date.now() + (d.expires_in || 3600) * 1000, scope: d.scope };
}
