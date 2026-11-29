import { google } from 'googleapis';
import { store } from './store.js';

const SCOPES = [
  'https://www.googleapis.com/auth/gmail.modify', // read, label, create drafts
  'https://www.googleapis.com/auth/gmail.send'
];

export function oauthClient() {
  const client = new google.auth.OAuth2(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
    process.env.GOOGLE_REDIRECT_URI
  );
  const tokens = store.getTokens();
  if (tokens) client.setCredentials(tokens);
  // Persist refreshed access tokens automatically
  client.on('tokens', (t) => store.setTokens(t));
  return client;
}

export const authUrl = () =>
  oauthClient().generateAuthUrl({ access_type: 'offline', prompt: 'consent', scope: SCOPES });

export async function handleCallback(code) {
  const client = oauthClient();
  const { tokens } = await client.getToken(code);
  store.setTokens(tokens);
  const gmail = google.gmail({ version: 'v1', auth: (client.setCredentials(tokens), client) });
  const profile = await gmail.users.getProfile({ userId: 'me' });
  store.setTokens({ email: profile.data.emailAddress });
  return profile.data.emailAddress;
}

const api = () => google.gmail({ version: 'v1', auth: oauthClient() });

const header = (headers, name) =>
  headers.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value || '';

function decode(data) {
  return Buffer.from(data.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
}

function extractText(payload) {
  if (!payload) return '';
  if (payload.mimeType === 'text/plain' && payload.body?.data) return decode(payload.body.data);
  if (payload.parts) {
    for (const p of payload.parts) {
      const t = extractText(p);
      if (t) return t;
    }
  }
  if (payload.mimeType === 'text/html' && payload.body?.data) {
    return decode(payload.body.data).replace(/<style[\s\S]*?<\/style>/gi, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  }
  return '';
}

/** Returns lightweight message objects for candidate emails not yet processed. */
export async function fetchCandidates(query, max = 60) {
  const gmail = api();
  const list = await gmail.users.messages.list({ userId: 'me', q: query, maxResults: max });
  const out = [];
  const seenThreads = new Set();
  // Gmail returns newest first: keep only the latest message per thread so each brand appears once
  for (const { id, threadId } of list.data.messages || []) {
    if (seenThreads.has(threadId)) { store.markProcessed(id); continue; }
    seenThreads.add(threadId);
    if (store.isProcessed(id)) continue;
    const { data } = await gmail.users.messages.get({ userId: 'me', id, format: 'full' });
    const h = data.payload.headers;
    out.push({
      id,
      threadId: data.threadId,
      from: header(h, 'From'),
      replyTo: header(h, 'Reply-To') || header(h, 'From'),
      subject: header(h, 'Subject'),
      messageIdHeader: header(h, 'Message-ID'),
      receivedAt: new Date(Number(data.internalDate)).toISOString(),
      snippet: data.snippet,
      body: extractText(data.payload).slice(0, 8000)
    });
  }
  return out;
}

function buildRaw({ to, subject, body, inReplyTo }) {
  const subj = /^re:/i.test(subject) ? subject : `Re: ${subject}`;
  const lines = [
    `To: ${to}`,
    `Subject: ${subj}`,
    'Content-Type: text/plain; charset="UTF-8"',
    ...(inReplyTo ? [`In-Reply-To: ${inReplyTo}`, `References: ${inReplyTo}`] : []),
    '',
    body
  ];
  return Buffer.from(lines.join('\r\n')).toString('base64url');
}

export async function createDraft(item, body) {
  const raw = buildRaw({ to: item.replyTo, subject: item.subject, body, inReplyTo: item.messageIdHeader });
  const { data } = await api().users.drafts.create({
    userId: 'me',
    requestBody: { message: { raw, threadId: item.threadId } }
  });
  return data.id;
}

export async function sendReply(item, body) {
  const raw = buildRaw({ to: item.replyTo, subject: item.subject, body, inReplyTo: item.messageIdHeader });
  const { data } = await api().users.messages.send({
    userId: 'me',
    requestBody: { raw, threadId: item.threadId }
  });
  return data.id;
}

let labelId;
/** Tags processed collab emails with a "Inbox Copilot" label so you can find them in Gmail. */
export async function labelMessage(id) {
  const gmail = api();
  if (!labelId) {
    const { data } = await gmail.users.labels.list({ userId: 'me' });
    labelId = data.labels.find((l) => l.name === 'Inbox Copilot')?.id;
    if (!labelId) {
      const created = await gmail.users.labels.create({
        userId: 'me',
        requestBody: { name: 'Inbox Copilot', labelListVisibility: 'labelShow', messageListVisibility: 'show' }
      });
      labelId = created.data.id;
    }
  }
  await gmail.users.messages.modify({ userId: 'me', id, requestBody: { addLabelIds: [labelId] } });
}
