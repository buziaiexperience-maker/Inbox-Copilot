import { toVoiceover, toSrt } from './exports.js';

const $ = (s) => document.querySelector(s);
const HISTORY_KEY = 'buzi-studio-history';
let current = null;

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fill = (sel, opts) => { $(sel).innerHTML = opts.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join(''); };
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const mmss = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

async function init() {
  const cfg = await fetch('api/config').then((r) => r.json());
  fill('#length', Object.entries(cfg.lengths));
  $('#length').value = 'standard';
  fill('#audience', cfg.audiences.map((a) => [a, cap(a)]));
  $('#audience').value = 'beginners';
  fill('#humor', cfg.humor.map((h) => [h, cap(h)]));
  $('#teacher').value = cfg.teacher;
  $('#student').value = cfg.student;
  $('#mode').textContent = cfg.live ? 'Live AI' : 'Demo mode: sample script (no API key)';
  $('#mode').classList.toggle('demo', !cfg.live);
  renderHistory();
}

$('#form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const body = Object.fromEntries(new FormData(e.target));
  $('#go').disabled = true;
  $('#status').textContent = 'The robots are writing… a full script can take a minute or two.';
  try {
    const res = await fetch('api/generate', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-buzi-request': '1' }, body: JSON.stringify(body) });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Something went wrong.');
    show(data.script, data.mode);
    saveHistory(data.script, data.mode);
    $('#status').textContent = '';
  } catch (err) {
    $('#status').textContent = err.message;
  } finally {
    $('#go').disabled = false;
  }
});

function copyBtn(text) {
  return `<button type="button" class="copy" data-copy="${esc(text)}">Copy</button>`;
}

function show(s, mode) {
  current = s;
  $('#empty').hidden = true;
  $('#out').hidden = false;
  $('#title').textContent = s.title_options[0] || s.topic;
  $('#meta').textContent = `${s.topic} · ${s.scenes.length} scenes · about ${mmss(s.runtime_seconds)}${mode === 'demo' ? ' · DEMO SAMPLE' : ''}`;

  const speakerClass = (name) => (s.characters[0] && name === s.characters[0].name ? 'teacher' : 'student');

  $('#tab-script').innerHTML = `
    <div class="hook"><strong>Hook (first 5 seconds):</strong> ${esc(s.hook)}</div>
    ${s.scenes.map((sc, i) => `
      <article class="scene">
        <h3><span class="num">${i + 1}</span> ${esc(sc.heading)} <span class="dur">${sc.duration_seconds}s</span></h3>
        ${sc.lines.map((l) => `
          <p class="line ${speakerClass(l.speaker)}"><b>${esc(l.speaker)}</b>${l.delivery ? ` <i>(${esc(l.delivery)})</i>` : ''}<br>${esc(l.line)}</p>`).join('')}
      </article>`).join('')}
    <h3>Key takeaways</h3><ul>${s.key_takeaways.map((k) => `<li>${esc(k)}</li>`).join('')}</ul>`;

  $('#tab-production').innerHTML = `
    <h3>Characters</h3>
    <div class="cards">${s.characters.map((c) => `
      <div class="card"><b>${esc(c.name)}</b> <span class="tag">${esc(c.role)}</span>
        <p>${esc(c.personality)}</p><p><b>Voice:</b> ${esc(c.voice)}</p><p><b>Look:</b> ${esc(c.look)}</p></div>`).join('')}</div>
    ${s.scenes.map((sc, i) => `
      <article class="scene">
        <h3><span class="num">${i + 1}</span> ${esc(sc.heading)} <span class="dur">${sc.duration_seconds}s</span></h3>
        <p><b>On screen:</b> ${esc(sc.visual)}</p>
        ${sc.on_screen_text ? `<p><b>Text overlay:</b> ${esc(sc.on_screen_text)}</p>` : ''}
        ${sc.sfx.length ? `<p><b>Sound effects:</b> ${sc.sfx.map(esc).join(', ')}</p>` : ''}
        <div class="prompt"><span>${esc(sc.image_prompt)}</span>${copyBtn(sc.image_prompt)}</div>
      </article>`).join('')}`;

  const y = s.youtube;
  $('#tab-youtube').innerHTML = `
    <h3>Title options</h3>
    <ul class="titles">${s.title_options.map((t) => `<li><span>${esc(t)}</span> <small>${t.length} chars</small> ${copyBtn(t)}</li>`).join('')}</ul>
    <h3>Description ${copyBtn(y.description)}</h3><pre>${esc(y.description)}</pre>
    <h3>Tags ${copyBtn(y.tags.join(', '))}</h3><p>${y.tags.map((t) => `<span class="tag">${esc(t)}</span>`).join(' ')}</p>
    <h3>Thumbnail</h3>
    <div class="thumb">${esc(y.thumbnail_text)}</div>
    <div class="prompt"><span>${esc(y.thumbnail_prompt)}</span>${copyBtn(y.thumbnail_prompt)}</div>
    <h3>Pinned comment ${copyBtn(y.pinned_comment)}</h3><p>${esc(y.pinned_comment)}</p>`;

  const sh = s.shorts_cut;
  $('#tab-shorts').innerHTML = `
    <div class="hook"><strong>Shorts hook:</strong> ${esc(sh.hook)}</div>
    ${sh.lines.map((l) => `<p class="line ${speakerClass(l.speaker)}"><b>${esc(l.speaker)}</b><br>${esc(l.line)}</p>`).join('')}
    ${copyBtn(sh.lines.map((l) => `${l.speaker}: ${l.line}`).join('\n'))}`;

  selectTab('script');
}

function selectTab(name) {
  document.querySelectorAll('[role=tab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === name)));
  document.querySelectorAll('.tab').forEach((t) => { t.hidden = t.id !== `tab-${name}`; });
}

document.addEventListener('click', async (e) => {
  const t = e.target.closest('button');
  if (!t) return;
  if (t.dataset.tab) selectTab(t.dataset.tab);
  if (t.dataset.copy !== undefined) {
    await navigator.clipboard.writeText(t.dataset.copy).catch(() => {});
    t.textContent = 'Copied';
    setTimeout(() => { t.textContent = 'Copy'; }, 1200);
  }
  if (t.dataset.dl && current) download(t.dataset.dl);
  if (t.dataset.history !== undefined) {
    const item = loadHistory()[Number(t.dataset.history)];
    if (item) show(item.script, item.mode);
  }
});

function download(kind) {
  const slug = (current.topic || 'script').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'script';
  const body = kind === 'txt' ? toVoiceover(current) : kind === 'srt' ? toSrt(current) : JSON.stringify(current, null, 2);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([body], { type: kind === 'json' ? 'application/json' : 'text/plain' }));
  a.download = `${slug}.${kind}`;
  a.click();
  URL.revokeObjectURL(a.href);
}

function loadHistory() {
  try { return JSON.parse(localStorage.getItem(HISTORY_KEY)) || []; } catch { return []; }
}
function saveHistory(script, mode) {
  const list = [{ script, mode, at: Date.now() }, ...loadHistory()].slice(0, 10);
  try { localStorage.setItem(HISTORY_KEY, JSON.stringify(list)); } catch { /* storage full */ }
  renderHistory();
}
function renderHistory() {
  const list = loadHistory();
  $('#history').innerHTML = list.length
    ? list.map((h, i) => `<li><button type="button" class="link" data-history="${i}">${esc(h.script.title_options[0] || h.script.topic)}</button></li>`).join('')
    : '<li class="muted">Scripts you write are kept here, in this browser.</li>';
}

init();
