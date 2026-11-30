/* SkipAlphaBuzi website widget. Drop into any site (including a B12 custom-code block):
 *   <div data-sab-form="consultation"></div>   (consultation | assessment | pricing | resource | newsletter | booking)
 *   <div data-sab-chat></div>
 *   <script src="https://YOUR-SERVER/embed.js" data-endpoint="https://YOUR-SERVER"></script>
 * Captures only what the visitor types, with explicit consent, plus UTM parameters. */
(function () {
  var script = document.currentScript;
  var base = (script && script.getAttribute('data-endpoint')) || '';
  var utm = {};
  try { new URLSearchParams(location.search).forEach(function (v, k) { if (/^utm_/.test(k)) utm[k] = v.slice(0, 100); }); } catch (e) {}
  var css = '.sab{font:15px/1.45 system-ui,sans-serif;color:#191919}.sab *{box-sizing:border-box}.sab label{display:block;font-size:13px;margin:8px 0 3px;color:#555}.sab input,.sab select,.sab textarea{width:100%;padding:9px 10px;border:1px solid #d0d5dd;border-radius:8px;font:inherit;background:#fff;color:#191919}' +
    '.sab button{margin-top:12px;padding:10px 16px;border:0;border-radius:8px;background:#2370cd;color:#fff;font:inherit;font-weight:600;cursor:pointer}.sab .ok{padding:12px;border-radius:8px;background:#e8f6ea;color:#0a5c16}.sab .err{color:#b42318;font-size:13px;margin-top:6px}.sab .consent{display:flex;gap:8px;align-items:flex-start;font-size:12.5px;color:#555;margin-top:10px}.sab .consent input{width:auto;margin-top:3px}.sab .hp{position:absolute;left:-9999px}' +
    '.sab-chat-btn{position:fixed;right:20px;bottom:20px;z-index:9999;border:0;border-radius:28px;padding:12px 18px;background:#2370cd;color:#fff;font:600 15px system-ui;box-shadow:0 8px 24px rgba(0,0,0,.2);cursor:pointer}.sab-chat{position:fixed;right:20px;bottom:80px;z-index:9999;width:340px;max-width:calc(100vw - 32px);height:440px;max-height:calc(100vh - 120px);background:#fff;border:1px solid #e4e7ec;border-radius:14px;box-shadow:0 12px 32px rgba(0,0,0,.18);display:none;flex-direction:column;overflow:hidden}' +
    '.sab-chat.on{display:flex}.sab-chat .m{flex:1;overflow:auto;padding:12px;display:flex;flex-direction:column;gap:8px}.sab-chat .b{max-width:85%;padding:8px 11px;border-radius:12px;font-size:14px}.sab-chat .bot{background:#f2f4f7;align-self:flex-start}.sab-chat .me{background:#2370cd;color:#fff;align-self:flex-end}.sab-chat form{display:flex;gap:6px;padding:10px;border-top:1px solid #e4e7ec}.sab-chat form input{flex:1;padding:8px;border:1px solid #d0d5dd;border-radius:8px;font:inherit}.sab-chat form button{border:0;background:#2370cd;color:#fff;border-radius:8px;padding:0 12px;font-weight:600}';
  var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function send(form, body) {
    return fetch(base + '/api/public/inbound/' + form, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({}, utm, body)) })
      .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || 'Something went wrong'); return j; }); });
  }
  var consent = '<label class="consent"><input type="checkbox" name="consent" required> I agree to be contacted about this request. We never sell your information; you can opt out anytime.</label><input class="hp" name="website_url_hp" tabindex="-1" autocomplete="off" aria-hidden="true">';
  var who = '<label>Name<input name="name" required autocomplete="name"></label><label>Business email<input name="email" type="email" required autocomplete="email"></label><label>Business name<input name="business" autocomplete="organization"></label><label>ZIP code<input name="zip" inputmode="numeric" maxlength="5"></label>';
  var yn = function (k, q) { return '<label>' + q + '<select name="' + k + '"><option value="">Select…</option><option value="yes">Yes</option><option value="no">No</option></select></label>'; };
  var FORMS = {
    consultation: who + '<label>What do you need help with?<input name="interest" placeholder="e.g. online booking, AI phone answering"></label><label>Timeline<select name="timeline"><option>This month</option><option>This quarter</option><option>Just exploring</option></select></label><label>Anything else?<textarea name="message" rows="3"></textarea></label>' + consent + '<button>Request free consultation</button>',
    booking: who + '<label>Preferred time<input name="meetingAt" type="datetime-local" required></label>' + consent + '<button>Book a call</button>',
    assessment: yn('hasWebsite', 'Do you have a website?') + yn('mobileFriendly', 'Does it work well on phones?') + yn('onlineBooking', 'Can customers book or request quotes online?') + yn('crm', 'Do you track leads in a CRM?') + yn('automatedFollowUp', 'Are follow-ups automated?') + yn('reviewsProcess', 'Do you actively collect reviews?') + who + consent + '<button>See my score</button>',
    pricing: '<label><input type="checkbox" name="o_website" style="width:auto"> New / refreshed website</label><label><input type="checkbox" name="o_booking" style="width:auto"> Online booking</label><label>Workflows to automate<input name="o_workflows" type="number" min="0" max="10" value="0"></label><label><input type="checkbox" name="o_support" style="width:auto"> Monthly support</label><div class="est" style="margin-top:8px;font-weight:600"></div>' + who + consent + '<button>Email me this estimate</button>',
    resource: who + consent + '<button>Send me the guide</button>',
    newsletter: '<label>Email<input name="email" type="email" required></label>' + consent + '<button>Subscribe</button>'
  };
  document.querySelectorAll('[data-sab-form]').forEach(function (el) {
    var kind = el.getAttribute('data-sab-form');
    if (!FORMS[kind]) return;
    el.innerHTML = '<form class="sab" novalidate>' + FORMS[kind] + '<div class="err" role="alert"></div></form>';
    var f = el.querySelector('form');
    function options() { return { website: f.o_website && f.o_website.checked, booking: f.o_booking && f.o_booking.checked, workflows: f.o_workflows ? Number(f.o_workflows.value) : 0, support: f.o_support && f.o_support.checked }; }
    if (kind === 'pricing') {
      var upd = function () { fetch(base + '/api/public/estimate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(options()) }).then(function (r) { return r.json(); }).then(function (e) { f.querySelector('.est').textContent = e.oneTime && e.oneTime[1] ? 'Estimated: $' + e.oneTime[0].toLocaleString() + '–$' + e.oneTime[1].toLocaleString() + (e.monthly ? ' + $' + e.monthly[0] + '–$' + e.monthly[1] + '/mo' : '') + ' (estimate only)' : ''; }); };
      f.addEventListener('change', upd); upd();
    }
    f.addEventListener('submit', function (ev) {
      ev.preventDefault();
      if (!f.checkValidity()) { f.reportValidity(); return; }
      var data = {}; new FormData(f).forEach(function (v, k) { data[k] = v; });
      data.consent = f.consent && f.consent.checked;
      data.industry = el.getAttribute('data-industry') || ''; if (!data.zip) data.zip = el.getAttribute('data-zip') || '';
      if (kind === 'assessment') data.answers = { hasWebsite: data.hasWebsite, mobileFriendly: data.mobileFriendly, onlineBooking: data.onlineBooking, crm: data.crm, automatedFollowUp: data.automatedFollowUp, reviewsProcess: data.reviewsProcess };
      if (kind === 'pricing') data.options = options();
      if (kind === 'resource') data.resource = el.getAttribute('data-resource') || 'Guide';
      if (data.meetingAt) data.meetingAt = new Date(data.meetingAt).toISOString();
      f.querySelector('button').disabled = true;
      send(kind, data).then(function (r) {
        var extra = r.assessment ? '<p><b>Your digital readiness score: ' + r.assessment.score + '/100</b></p><ul>' + r.assessment.gaps.map(function (g) { return '<li>Opportunity: ' + esc(g) + '</li>'; }).join('') + '</ul>' : '';
        el.innerHTML = '<div class="sab"><div class="ok">Thanks! We received your request and will follow up within one business day.</div>' + extra + '</div>';
      }).catch(function (e) { f.querySelector('.err').textContent = e.message; f.querySelector('button').disabled = false; });
    });
  });
  if (document.querySelector('[data-sab-chat]')) {
    var btn = document.createElement('button'); btn.className = 'sab-chat-btn'; btn.textContent = 'Chat with us';
    var box = document.createElement('div'); box.className = 'sab-chat sab'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Chat');
    box.innerHTML = '<div class="m"></div><form><input placeholder="Type a message…" aria-label="Message"><button>Send</button></form>';
    document.body.appendChild(btn); document.body.appendChild(box);
    var msgs = [], fields = {}, done = false, m = box.querySelector('.m');
    function add(role, text) { msgs.push({ role: role, content: text }); var d = document.createElement('div'); d.className = 'b ' + (role === 'user' ? 'me' : 'bot'); d.textContent = text; m.appendChild(d); m.scrollTop = m.scrollHeight; }
    function turn() {
      fetch(base + '/api/public/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages: msgs, fields: fields }) })
        .then(function (r) { return r.json(); }).then(function (r) {
          fields = r.fields || fields; add('assistant', r.reply || '…');
          if (r.done && !done) { done = true; send('chat', Object.assign({}, fields, { message: msgs.filter(function (x) { return x.role === 'user'; }).map(function (x) { return x.content; }).join(' | ').slice(0, 1800), consent: true })).catch(function () {}); }
        });
    }
    btn.onclick = function () { box.classList.toggle('on'); if (!msgs.length) turn(); };
    box.querySelector('form').onsubmit = function (e) { e.preventDefault(); var i = box.querySelector('input'); if (!i.value.trim() || done) return; add('user', i.value.trim()); i.value = ''; turn(); };
  }
})();
