// Development-only fake platforms. They follow the same contract as the real adapters but never
// touch a network, and every record they create is labeled mock. Not evidence of a working integration.

export function mockAdapters({ failUploads = 0, containerPolls = 1 } = {}) {
  const store = { videos: new Map(), containers: new Map(), media: new Map(), uploads: 0, publishes: 0 };
  let failures = failUploads;
  const yt = {
    name: 'youtube', live: false, configured: () => true,
    async check() { return { ok: true, channel: { id: 'UC_MOCK', title: 'Mock channel' } }; },
    async upload({ marker, publishAt }) {
      for (const [id, v] of store.videos) if (v.marker === marker) return { remoteId: id, url: `mock://youtube/${id}`, status: 'uploaded', deduplicated: true };
      if (failures > 0) { failures--; throw Object.assign(new Error('youtube: mock 503'), { retryable: true }); }
      const id = `mockvid${++store.uploads}`;
      store.videos.set(id, { marker, publishAt, privacy: publishAt ? 'private' : 'public' });
      return { remoteId: id, url: `mock://youtube/${id}`, status: 'uploaded' };
    },
    async addToPlaylist() { return {}; },
    async setThumbnail() { return {}; },
    async status(id) {
      const v = store.videos.get(id);
      if (!v) return { exists: false };
      if (v.publishAt && new Date(v.publishAt) <= new Date()) v.privacy = 'public';
      return { exists: true, uploadStatus: 'processed', privacyStatus: v.privacy, publishAt: v.publishAt };
    },
    async analytics() { return { views: 0, likes: 0, comments: 0, shares: 0 }; }
  };
  const ig = {
    name: 'instagram', live: false, configured: () => true,
    async check() { return { ok: true, account: { id: 'IG_MOCK', account_type: 'BUSINESS' } }; },
    async quotaLeft() { return 50; },
    async createContainer({ videoUrl }) { const id = `mockcont${store.containers.size + 1}`; store.containers.set(id, { videoUrl, polls: 0 }); return id; },
    async containerStatus(id) { const c = store.containers.get(id); c.polls++; return { code: c.polls > containerPolls ? 'FINISHED' : 'IN_PROGRESS', detail: '' }; },
    async publish(id) { const m = `mockmedia${++store.publishes}`; store.media.set(m, { container: id }); return m; },
    async media(id) { return store.media.has(id) ? { id, permalink: `mock://instagram/${id}` } : null; },
    async insights() { return { reach: 0, saved: 0, shares: 0 }; }
  };
  return { adapters: { youtube: yt, instagram: ig }, store };
}
