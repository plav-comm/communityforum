/* ============================================================
   Town Hall Meetings — newsroom console
   Add and manage towns without touching a terminal.

   Hybrid by design: the channel and the location are always yours to confirm,
   because no catalogue can judge whether a given YouTube channel really is a
   particular town's select board. The agenda source is the optional assist,
   suggested from the discovered catalogue when one exists.
   ============================================================ */
(function () {
  'use strict';

  const $ = (s) => document.querySelector(s);
  const el = (tag, cls, html) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (html != null) n.innerHTML = html;
    return n;
  };
  const esc = (s) =>
    String(s == null ? '' : s).replace(/[&<>"']/g, (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const API_TOKEN = '__PORT_3000__';
  const DEFAULT_BASE = API_TOKEN.indexOf('__PORT') === 0 ? '' : API_TOKEN.replace(/\/+$/, '');

  /* Held in memory only. Sandboxed previews block localStorage, and an admin
     token does not belong in browser storage anyway. */
  const session = { token: '', base: DEFAULT_BASE, resolved: null, agenda: null };

  const STATES = [
    ['AL','Alabama'],['AK','Alaska'],['AZ','Arizona'],['AR','Arkansas'],['CA','California'],
    ['CO','Colorado'],['CT','Connecticut'],['DE','Delaware'],['DC','District of Columbia'],
    ['FL','Florida'],['GA','Georgia'],['HI','Hawaii'],['ID','Idaho'],['IL','Illinois'],
    ['IN','Indiana'],['IA','Iowa'],['KS','Kansas'],['KY','Kentucky'],['LA','Louisiana'],
    ['ME','Maine'],['MD','Maryland'],['MA','Massachusetts'],['MI','Michigan'],['MN','Minnesota'],
    ['MS','Mississippi'],['MO','Missouri'],['MT','Montana'],['NE','Nebraska'],['NV','Nevada'],
    ['NH','New Hampshire'],['NJ','New Jersey'],['NM','New Mexico'],['NY','New York'],
    ['NC','North Carolina'],['ND','North Dakota'],['OH','Ohio'],['OK','Oklahoma'],['OR','Oregon'],
    ['PA','Pennsylvania'],['RI','Rhode Island'],['SC','South Carolina'],['SD','South Dakota'],
    ['TN','Tennessee'],['TX','Texas'],['UT','Utah'],['VT','Vermont'],['VA','Virginia'],
    ['WA','Washington'],['WV','West Virginia'],['WI','Wisconsin'],['WY','Wyoming']
  ];

  /* Bodies we deliberately leave unhinted because their agendas are mixed. */
  const GENERAL_BODIES = [
    'City Council', 'Town Council', 'Select Board', 'County Commission',
    'Board of Supervisors', 'Board of Aldermen', 'City Commission', 'Village Board'
  ];

  /* ------------------------------------------------------------
     HTTP
     ------------------------------------------------------------ */
  async function call(path, { method = 'GET', body, auth = true, timeout = 45000 } = {}) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeout);
    try {
      const headers = { accept: 'application/json' };
      if (body) headers['content-type'] = 'application/json';
      if (auth && session.token) headers.authorization = 'Bearer ' + session.token;
      const res = await fetch(session.base + path, {
        method, headers, signal: ctrl.signal,
        body: body ? JSON.stringify(body) : undefined
      });
      const text = await res.text();
      let json = null;
      try { json = JSON.parse(text); } catch (e) { /* not json */ }
      if (!res.ok) {
        const msg = (json && json.error) || text.slice(0, 200) || ('HTTP ' + res.status);
        throw Object.assign(new Error(msg), { status: res.status });
      }
      return json;
    } finally {
      clearTimeout(timer);
    }
  }

  const busy = (node, on) => node.classList.toggle('spinner', !!on);

  function showResult(target, ok, html) {
    const box = $(target);
    box.innerHTML = '';
    box.appendChild(el('div', 'result ' + (ok ? 'result--ok' : 'result--err'), html));
  }

  /* ------------------------------------------------------------
     Sign in
     ------------------------------------------------------------ */
  async function connect() {
    const token = $('#token').value.trim();
    const base = $('#apiBase').value.trim().replace(/\/+$/, '');
    if (!token) {
      $('#authNote').className = 'note note--err';
      $('#authNote').textContent = 'Paste your admin token first.';
      return;
    }
    session.token = token;
    session.base = base || DEFAULT_BASE;

    busy($('#connectBtn'), true);
    try {
      const health = await call('/api/health', { auth: false });
      await call('/admin/channels');       // proves the token is right
      $('#authBadge').textContent = 'Connected';
      $('#authBadge').className = 'srcbadge srcbadge--live';
      $('#authNote').className = 'note note--ok';
      $('#authNote').textContent =
        'Connected. ' + health.videos + ' meetings on file.';
      ['#addPanel', '#bulkPanel', '#newsPanel', '#deskPanel', '#overviewPanel', '#issuesPanel', '#listPanel'].forEach((s) => { $(s).hidden = false; });
      await loadChannels();
      loadNewsletter();
      loadIssues();
      loadDesk();
      loadOverview();
    } catch (err) {
      $('#authBadge').textContent = 'Not connected';
      $('#authBadge').className = 'srcbadge srcbadge--sample';
      $('#authNote').className = 'note note--err';
      $('#authNote').textContent = err.status === 401
        ? 'That token was rejected. Check ADMIN_TOKEN on the server.'
        : 'Could not reach the server: ' + err.message;
    } finally {
      busy($('#connectBtn'), false);
    }
  }

  /* ------------------------------------------------------------
     Step 1 — look up the channel
     ------------------------------------------------------------ */
  async function resolveChannel() {
    const input = $('#chanInput').value.trim();
    if (!input) return;
    busy($('#resolveBtn'), true);
    $('#resolveResult').innerHTML = '';
    try {
      const r = await call('/admin/resolve-channel', { method: 'POST', body: { channel: input } });
      session.resolved = r;

      const recent = (r.recentVideos || []).map((v) =>
        '<li><b>' + esc(v.title.slice(0, 78)) + '</b><span>' +
        (v.publishedAt ? new Date(v.publishedAt).toLocaleDateString('en-US') : '') + '</span></li>'
      ).join('');

      $('#resolveResult').innerHTML =
        '<div class="preview">' +
        '<div class="preview__top">' +
        '<span class="preview__name">' + esc(r.title || r.ytChannelId) + '</span>' +
        '<span class="preview__id">' + esc(r.ytChannelId) + '</span>' +
        (r.alreadyTracked
          ? '<span class="pill pill--warn">Already monitored as ' +
            esc((r.existing && r.existing.municipality) || '') + '</span>'
          : '<span class="pill pill--ok">New</span>') +
        '</div>' +
        (recent
          ? '<p class="step__hint" style="margin:12px 0 4px">Most recent uploads — confirm these look like meetings:</p>' +
            '<ul class="preview__list">' + recent + '</ul>'
          : '<p class="step__hint" style="margin:12px 0 0">No recent uploads found on this channel.</p>') +
        '</div>';

      // Prefill the town name from the channel title when it is obvious.
      const guess = String(r.title || '')
        .replace(/^(city of|town of|village of|county of)\s+/i, '')
        .replace(/\s*(tv|media|channel|government|gov|council|meetings?)\s*$/i, '')
        .trim();
      if (guess && !$('#fMuni').value) $('#fMuni').value = guess;

      $('#detailsStep').hidden = false;
      $('#agendaStep').hidden = false;
      $('#saveRow').hidden = false;
      updateBodyHelp();
      if ($('#fMuni').value) suggestAgenda($('#fMuni').value);
    } catch (err) {
      showResult('#resolveResult', false, 'Could not resolve that channel.<br><code>' + esc(err.message) + '</code>');
    } finally {
      busy($('#resolveBtn'), false);
    }
  }

  /* ------------------------------------------------------------
     Step 2 — governing body guidance
     ------------------------------------------------------------ */
  function updateBodyHelp() {
    const body = $('#fBody').value;
    const help = $('#bodyHelp');
    if (GENERAL_BODIES.includes(body)) {
      help.textContent = 'Mixed agenda, so no default subject is assumed — topics come from the ' +
        'title or the agenda. This is intentional.';
    } else {
      help.textContent = 'Single-purpose body: meetings inherit a sensible default topic automatically.';
    }
  }

  /* ------------------------------------------------------------
     Step 3 — optional agenda source
     ------------------------------------------------------------ */
  let suggestTimer;
  async function suggestAgenda(q) {
    const box = $('#agendaSuggest');
    if (!q || q.trim().length < 3) { box.innerHTML = ''; return; }
    try {
      const r = await call('/api/agenda-sources?available_only=true&limit=6&q=' +
        encodeURIComponent(q.trim()), { auth: false });
      if (!r.sources.length) {
        box.innerHTML = '<p class="step__hint" style="margin:8px 0 0">' +
          'No agenda system found for “' + esc(q.trim()) + '”. That is normal — most towns ' +
          'publish agendas only as PDFs on their own website. Add the town anyway.</p>';
        return;
      }
      box.innerHTML = '<div class="suggest">' + r.sources.map((s) =>
        '<button class="suggest__item" type="button" data-vendor="' + esc(s.vendor) +
        '" data-code="' + esc(s.clientCode) + '" data-name="' + esc(s.displayName) + '">' +
        '<span><span class="suggest__name">' + esc(s.displayName) + '</span><br>' +
        '<span class="suggest__meta">' + esc(s.clientCode) + ' · ' +
        (s.bodies || []).length + ' bodies published</span></span>' +
        '<span class="suggest__vendor">' + esc(s.vendor) + '</span></button>'
      ).join('') + '</div>';

      box.querySelectorAll('.suggest__item').forEach((b) => {
        b.addEventListener('click', () => {
          session.agenda = { vendor: b.dataset.vendor, clientCode: b.dataset.code, name: b.dataset.name };
          renderChosen();
        });
      });
    } catch (err) {
      box.innerHTML = '';
    }
  }

  function renderChosen() {
    const box = $('#agendaChosen');
    if (!session.agenda) { box.innerHTML = ''; return; }
    box.innerHTML =
      '<div class="chosen">Agenda source: <b>' + esc(session.agenda.name) + '</b> (' +
      esc(session.agenda.vendor) + ')' +
      '<button class="btn btn--outline btn--sm" type="button" id="dropAgenda">Remove</button></div>';
    $('#dropAgenda').addEventListener('click', () => { session.agenda = null; renderChosen(); });
    $('#agendaSuggest').innerHTML = '';
  }

  /* ------------------------------------------------------------
     Save
     ------------------------------------------------------------ */
  async function saveTown() {
    if (!session.resolved) return;
    const payload = {
      channel: session.resolved.ytChannelId,
      municipality: $('#fMuni').value.trim(),
      county: $('#fCounty').value.trim() || null,
      stateCode: $('#fStateCode').value,
      stateName: (STATES.find((s) => s[0] === $('#fStateCode').value) || [])[1],
      govBody: $('#fBody').value,
      population: $('#fPop').value ? Number($('#fPop').value) : null,
      timezone: $('#fTz').value,
      autoSubscribe: $('#fSubscribe').checked
    };
    if (!payload.municipality || !payload.stateCode) {
      showResult('#saveResult', false, 'City/town and state are required.');
      return;
    }

    busy($('#saveBtn'), true);
    try {
      let out;
      if (session.agenda) {
        out = await call('/admin/channels/from-agenda-source', {
          method: 'POST',
          body: Object.assign({}, payload, {
            vendor: session.agenda.vendor, clientCode: session.agenda.clientCode
          })
        });
      } else {
        out = await call('/admin/channels', { method: 'POST', body: payload });
      }

      let extra = '';
      if ($('#fBackfill').checked) {
        const bf = await call('/admin/channels/' + encodeURIComponent(session.resolved.ytChannelId) + '/backfill',
          { method: 'POST', body: { limit: 15 } }).catch((e) => ({ error: e.message }));
        extra = bf && bf.inserted != null
          ? '<li>Pulled ' + bf.inserted + ' meetings (' + bf.skipped + ' skipped)</li>'
          : '<li>Backfill did not run: <code>' + esc((bf && bf.error) || 'unknown') + '</code></li>';
      }

      const sub = out.subscription;
      showResult('#saveResult', true,
        '<b>' + esc(payload.municipality) + ', ' + esc(payload.stateCode) + '</b> is now monitored.' +
        '<ul>' +
        '<li>Channel: <code>' + esc(session.resolved.ytChannelId) + '</code></li>' +
        '<li>Real-time push: ' + (sub ? (sub.ok ? 'requested — the hub verifies within seconds' :
          'failed (' + esc(String(sub.error || sub.status)) + ')') : 'not requested') + '</li>' +
        (session.agenda ? '<li>Agenda source: ' + esc(session.agenda.name) + '</li>'
                        : '<li>No agenda source — topics will come from titles</li>') +
        extra +
        '</ul>');

      // Reset for the next town, keeping the state selection.
      session.resolved = null; session.agenda = null;
      $('#chanInput').value = ''; $('#fMuni').value = ''; $('#fCounty').value = ''; $('#fPop').value = '';
      $('#resolveResult').innerHTML = ''; $('#agendaChosen').innerHTML = ''; $('#agendaSuggest').innerHTML = '';
      $('#detailsStep').hidden = true; $('#agendaStep').hidden = true; $('#saveRow').hidden = true;
      await loadChannels();
    } catch (err) {
      showResult('#saveResult', false, 'Could not add that town.<br><code>' + esc(err.message) + '</code>');
    } finally {
      busy($('#saveBtn'), false);
    }
  }

  /* ------------------------------------------------------------
     Bulk
     ------------------------------------------------------------ */
  async function bulkAdd() {
    const csv = $('#bulkCsv').value.trim();
    if (!csv) return;
    busy($('#bulkBtn'), true);
    try {
      const out = await call('/admin/channels/bulk', { method: 'POST', body: { csv } });
      const lines = out.results.map((r) =>
        '<li>' + (r.ok ? '✓ ' : '✗ ') + esc(r.municipality || '?') +
        (r.ok ? '' : ' — <code>' + esc(r.error) + '</code>') + '</li>').join('');
      showResult('#bulkResult', out.failed === 0,
        '<b>' + out.added + ' added, ' + out.failed + ' failed.</b><ul>' + lines + '</ul>');
      await loadChannels();
    } catch (err) {
      showResult('#bulkResult', false, esc(err.message));
    } finally {
      busy($('#bulkBtn'), false);
    }
  }

  /* ------------------------------------------------------------
     Monitored towns
     ------------------------------------------------------------ */
  function pushPill(c) {
    if (!c.is_active) return '<span class="pill pill--none">Off</span>';
    if (c.websub_state === 'active') return '<span class="pill pill--ok">Live</span>';
    if (c.websub_state === 'pending') return '<span class="pill pill--warn">Pending</span>';
    if (c.websub_state === 'failed') return '<span class="pill pill--err">Failed</span>';
    return '<span class="pill pill--none">' + esc(c.websub_state || 'none') + '</span>';
  }

  async function loadChannels() {
    try {
      const r = await call('/admin/channels');
      const tbody = $('#chanTable tbody');
      tbody.innerHTML = '';

      const withAgenda = r.channels.filter((c) => c.agenda_vendor).length;
      const pushOn = r.channels.filter((c) => c.websub_state === 'active').length;
      $('#listSummary').textContent =
        r.channels.length + ' towns · ' + pushOn + ' with real-time push confirmed · ' +
        withAgenda + ' with an agenda source';

      r.channels.forEach((c) => {
        const tr = el('tr');
        tr.innerHTML =
          '<td><div class="table__town">' + esc(c.municipality) + ', ' + esc(c.state_code) + '</div>' +
          '<div class="table__where">' + esc(c.county || '') + (c.county ? ' · ' : '') + esc(c.name) + '</div></td>' +
          '<td>' + esc(c.gov_body) + '</td>' +
          '<td>' + pushPill(c) + '</td>' +
          '<td>' + (c.agenda_vendor
            ? '<span class="pill pill--ok">' + esc(c.agenda_vendor) + '</span>'
            : '<span class="pill pill--none">none</span>') + '</td>' +
          '<td class="num">' + c.video_count + (c.agenda_backed ? ' <span class="table__where">(' + c.agenda_backed + ' agenda)</span>' : '') + '</td>' +
          '<td class="table__where">' + (c.latest_video_at
            ? new Date(c.latest_video_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
            : '—') + '</td>' +
          '<td><div class="rowbtns">' +
          '<button class="btn btn--outline btn--sm" data-act="backfill" data-id="' + esc(c.yt_channel_id) + '">Pull</button>' +
          '<button class="btn btn--outline btn--sm" data-act="resub" data-id="' + esc(c.yt_channel_id) + '">Re-subscribe</button>' +
          '</div></td>';
        tbody.appendChild(tr);
      });

      tbody.querySelectorAll('button[data-act]').forEach((b) => {
        b.addEventListener('click', async () => {
          busy(b, true);
          const id = b.dataset.id;
          try {
            if (b.dataset.act === 'backfill') {
              const out = await call('/admin/channels/' + encodeURIComponent(id) + '/backfill',
                { method: 'POST', body: { limit: 15 } });
              showResult('#listResult', true, 'Pulled ' + out.inserted + ' new, updated ' + out.updated + '.');
            } else {
              const out = await call('/admin/channels/' + encodeURIComponent(id) + '/subscribe', { method: 'POST' });
              showResult('#listResult', !!out.ok,
                out.ok ? 'Subscription requested — the hub verifies within seconds.'
                       : 'Hub returned ' + out.status);
            }
            await loadChannels();
          } catch (err) {
            showResult('#listResult', false, esc(err.message));
          } finally {
            busy(b, false);
          }
        });
      });
    } catch (err) {
      showResult('#listResult', false, 'Could not load towns: ' + esc(err.message));
    }
  }

  /* ------------------------------------------------------------
     Init
     ------------------------------------------------------------ */
  function init() {
    const sel = $('#fStateCode');
    sel.appendChild(new Option('Choose…', ''));
    STATES.forEach(([code, name]) => sel.appendChild(new Option(name, code)));

    $('#connectBtn').addEventListener('click', connect);
    $('#token').addEventListener('keydown', (e) => { if (e.key === 'Enter') connect(); });
    $('#resolveBtn').addEventListener('click', resolveChannel);
    $('#chanInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') resolveChannel(); });
    $('#fBody').addEventListener('change', updateBodyHelp);
    $('#fMuni').addEventListener('input', (e) => {
      clearTimeout(suggestTimer);
      const v = e.target.value;
      suggestTimer = setTimeout(() => { if (!session.agenda) suggestAgenda(v); }, 350);
    });
    $('#agendaSearch').addEventListener('input', (e) => {
      clearTimeout(suggestTimer);
      const v = e.target.value;
      suggestTimer = setTimeout(() => suggestAgenda(v), 300);
    });
    $('#agendaClear').addEventListener('click', () => {
      session.agenda = null; renderChosen(); $('#agendaSuggest').innerHTML = '';
    });
    $('#saveBtn').addEventListener('click', saveTown);
    $('#bulkBtn').addEventListener('click', bulkAdd);
    $('#refreshBtn').addEventListener('click', loadChannels);
    $('#syncAgendasBtn').addEventListener('click', async () => {
      busy($('#syncAgendasBtn'), true);
      try {
        const out = await call('/admin/agendas/sync', { method: 'POST', body: {} });
        showResult('#listResult', true,
          'Agendas: ' + out.sync.meetings + ' meetings, ' + out.sync.items + ' items. ' +
          'Matched ' + out.match.matched + ' videos, ' + out.match.retagged + ' re-tagged from the agenda.');
        await loadChannels();
      } catch (err) {
        showResult('#listResult', false, esc(err.message));
      } finally {
        busy($('#syncAgendasBtn'), false);
      }
    });

    const root = document.documentElement;
    let theme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    root.setAttribute('data-theme', theme);
    $('#themeBtn').addEventListener('click', () => {
      theme = theme === 'dark' ? 'light' : 'dark';
      root.setAttribute('data-theme', theme);
    });
  }

  init();

  /* ------------------------------------------------------------
     Newsletter
     ------------------------------------------------------------ */
  async function loadNewsletter() {
    try {
      const d = await call('/admin/newsletter/settings');
      $('#newsTowns').value = (d.featuredTowns || []).join('\n');
      const last = (d.issues || [])[0];
      const bits = [];
      bits.push(d.buttondownConfigured ? 'Buttondown is connected.' : 'Buttondown is NOT connected yet: add BUTTONDOWN_API_KEY in Render.');
      if (last) bits.push('Last issue: ' + last.issue_key + ' (' + last.status + (last.error ? ': ' + last.error : '') + ').');
      $('#newsStatus').textContent = 'Every Monday morning the issue is built from the past week and saved to Buttondown as a draft. ' + bits.join(' ');
    } catch (err) {
      showResult('#newsResult', false, esc(err.message));
    }
  }

  async function saveNewsletterTowns() {
    busy($('#newsSaveBtn'), true);
    try {
      const towns = $('#newsTowns').value.split('\n').map((s) => s.trim()).filter(Boolean);
      const d = await call('/admin/newsletter/settings', { method: 'POST', body: { featuredTowns: towns } });
      $('#newsTowns').value = d.featuredTowns.join('\n');
      showResult('#newsResult', !d.rejected.length,
        'Saved ' + d.featuredTowns.length + ' featured towns.' +
        (d.rejected.length ? ' Not understood (use Town, ST): ' + esc(d.rejected.join('; ')) : ''));
    } catch (err) {
      showResult('#newsResult', false, esc(err.message));
    } finally {
      busy($('#newsSaveBtn'), false);
    }
  }

  async function previewNewsletter() {
    busy($('#newsPreviewBtn'), true);
    const win = window.open('', '_blank');
    try {
      const d = await call('/admin/newsletter/preview', { timeout: 60000 });
      const html = d.html.replace('<body>', '<body><p style="font:13px Arial;color:#555;border-bottom:1px solid #ddd;padding-bottom:8px">' +
        'PREVIEW · Subject: <b>' + esc(d.subject) + '</b> · ' + d.meetings + ' meetings</p>');
      if (win) { win.document.open(); win.document.write(html); win.document.close(); }
      else showResult('#newsResult', false, 'Your browser blocked the preview window. Allow pop-ups for this page and try again.');
    } catch (err) {
      if (win) win.close();
      showResult('#newsResult', false, esc(err.message));
    } finally {
      busy($('#newsPreviewBtn'), false);
    }
  }

  async function draftNewsletter() {
    busy($('#newsDraftBtn'), true);
    try {
      const d = await call('/admin/newsletter/draft', { method: 'POST', timeout: 60000 });
      showResult('#newsResult', !!d.drafted, d.drafted
        ? 'Saved to Buttondown as a draft: <b>' + esc(d.subject) + '</b>. Open Buttondown → Emails → Drafts to review and send.'
        : 'Not drafted: ' + esc(d.why || 'unknown reason'));
      loadNewsletter();
    } catch (err) {
      showResult('#newsResult', false, esc(err.message));
    } finally {
      busy($('#newsDraftBtn'), false);
    }
  }

  /* ------------------------------------------------------------
     Issue pages
     ------------------------------------------------------------ */
  let issues = [];
  function fillIssue() {
    const it = issues.find((i) => i.slug === $('#issuePick').value);
    if (!it) return;
    $('#issueHeadline').value = it.headline || '';
    $('#issueBody').value = it.body || '';
    $('#issuePublished').checked = !!it.published;
    $('#issueViewBtn').href = (session.base || '') + '/issues/' + it.slug;
    $('#issueResult').innerHTML = '';
  }
  async function loadIssues() {
    try {
      const d = await call('/admin/issues');
      const keep = $('#issuePick').value;
      issues = d.issues || [];
      $('#issuePick').innerHTML = issues.map((i) =>
        '<option value="' + esc(i.slug) + '">' + esc(i.label) + (i.published ? ' — published' : ' — draft') + '</option>').join('');
      if (keep) $('#issuePick').value = keep;
      fillIssue();
    } catch (err) {
      showResult('#issueResult', false, esc(err.message));
    }
  }
  async function saveIssue() {
    busy($('#issueSaveBtn'), true);
    try {
      const slug = $('#issuePick').value;
      const d = await call('/admin/issues/' + encodeURIComponent(slug), { method: 'POST', body: {
        headline: $('#issueHeadline').value, body: $('#issueBody').value, published: $('#issuePublished').checked } });
      showResult('#issueResult', true, d.issue.published
        ? 'Saved and published. It shows on the site within about 15 minutes.'
        : 'Saved as a draft (not shown on the site).');
      await loadIssues();
    } catch (err) {
      showResult('#issueResult', false, esc(err.message));
    } finally {
      busy($('#issueSaveBtn'), false);
      $('#issueResult').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }
  async function syncArchive() {
    busy($('#archiveSyncBtn'), true);
    try {
      const d = await call('/admin/newsletter/sync-archive', { method: 'POST', timeout: 60000 });
      showResult('#issueResult', !d.skipped, d.skipped ? esc(d.skipped)
        : 'Newsletter archive updated: ' + d.synced + ' sent issue' + (d.synced === 1 ? '' : 's') + ' on the site.');
    } catch (err) {
      showResult('#issueResult', false, esc(err.message));
    } finally {
      busy($('#archiveSyncBtn'), false);
    }
  }
  /* ------------------------------------------------------------
     Editor's desk
     ------------------------------------------------------------ */
  const link = (m) => '<a href="' + esc(m.url) + '" target="_blank" rel="noopener">' + esc(m.title) + '</a>';
  async function loadDesk() {
    busy($('#deskRefreshBtn'), true);
    try {
      const b = await call('/admin/editor/brief', { timeout: 60000 });
      $('#deskSummary').textContent = 'Past 7 days (' + b.period.from + ' to ' + b.period.to + '): ' + b.totals.meetings +
        ' meetings from ' + b.totals.towns + ' towns. A typical week: ' + b.totals.weeklyAverageMeetings + '.' +
        (b.claudeConfigured ? '' : ' Drafting with Claude is off until ANTHROPIC_API_KEY is added in Render.');
      const nat = b.national.map((n) => '<tr><td><b>' + esc(n.label) + '</b><br><span class="muted">' +
          esc(n.towns.slice(0, 6).join('; ') || 'no meetings this week') + '</span></td>' +
        '<td class="num">' + n.thisWeek + '</td><td class="num">' + n.weeklyAverage + '</td>' +
        '<td><button class="btn btn--outline btn--sm" type="button" data-draft="' + esc(n.slug) + '">Draft page copy with Claude</button></td></tr>').join('');
      const rising = b.rising.length ? '<ul>' + b.rising.map((t) => '<li><b>' + esc(t.label) + '</b>: ' + t.thisWeek +
        ' this week (usually ' + t.weeklyAverage + '), ' + t.towns + ' towns</li>').join('') + '</ul>' : '<p class="muted">Nothing unusually busy.</p>';
      const emerging = b.emerging.length ? '<ul>' + b.emerging.map((e) => '<li><b>' + esc(e.phrase) + '</b>: ' + e.towns +
        ' towns this week (usually ' + e.weeklyAverageTowns + ') — ' + e.examples.map((m) => esc(m.town) + ': ' + link(m)).join(' · ') + '</li>').join('') + '</ul>'
        : '<p class="muted">No new subjects showing up in several towns at once.</p>';
      const longest = (b.notable.longest || []).map((m) => '<li>' + link(m) + ' — ' + esc(m.town) + (m.minutes ? ', ' + m.minutes + ' min' : '') + '</li>').join('');
      const watched = (b.notable.mostWatched || []).map((m) => '<li>' + link(m) + ' — ' + esc(m.town) + (m.views != null ? ', ' + m.views + ' views' : '') + '</li>').join('');
      const notable = (longest ? '<li><b>Longest</b><ul>' + longest + '</ul></li>' : '') + (watched ? '<li><b>Most watched</b><ul>' + watched + '</ul></li>' : '');
      $('#deskBody').innerHTML =
        '<h3>Write this week</h3><table class="desk__table"><thead><tr><th>What</th><th class="num">This week</th><th class="num">Usual</th><th></th></tr></thead><tbody>' +
        '<tr class="desk__summary"><td><b>Weekly summary (all topics)</b><br><span class="muted">The big picture across every town: shows at the top of the home page issue tracker.</span></td>' +
        '<td class="num">' + b.totals.meetings + '</td><td class="num">' + b.totals.weeklyAverageMeetings + '</td>' +
        '<td><button class="btn btn--outline btn--sm" type="button" id="deskOverviewBtn">Draft page copy with Claude</button></td></tr>' +
        nat + '</tbody></table>' +
        '<h3>Busier than usual</h3>' + rising +
        '<h3>Possible new issues</h3><p class="muted">Phrases showing up in several towns\' meetings that no topic covers yet. To turn one into a tag and issue page, ask Claude in your chat.</p>' + emerging +
        '<h3>Notable meetings</h3><ul>' + (notable || '<li class="muted">None this week.</li>') + '</ul>';
      $('#deskBody').querySelectorAll('[data-draft]').forEach((btn) => btn.addEventListener('click', () => draftIssueUpdate(btn)));
      $('#deskOverviewBtn').addEventListener('click', () => {
        $('#overviewPanel').scrollIntoView({ behavior: 'smooth', block: 'start' });
        draftOverview();
      });
    } catch (err) {
      $('#deskBody').innerHTML = '';
      showResult('#deskResult', false, esc(err.message));
    } finally {
      busy($('#deskRefreshBtn'), false);
    }
  }
  // Show a message in its own row right under the issue whose button was clicked.
  function rowNote(btn, ok, html) {
    const tr = btn.closest('tr');
    let note = tr.nextElementSibling;
    if (!note || !note.classList.contains('desk__note')) {
      note = document.createElement('tr');
      note.className = 'desk__note';
      note.innerHTML = '<td colspan="4"></td>';
      tr.after(note);
    }
    note.firstChild.innerHTML = '<div class="result ' + (ok ? 'result--ok' : 'result--err') + '">' + html + '</div>';
    note.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
  async function draftIssueUpdate(btn) {
    const slug = btn.getAttribute('data-draft');
    const label = btn.textContent;
    busy(btn, true);
    btn.disabled = true;
    btn.textContent = 'Drafting… (20–40 sec)';
    rowNote(btn, true, 'Claude is reading the recent meetings for this issue and writing a draft. Please wait…');
    try {
      const d = await call('/admin/editor/draft', { method: 'POST', body: { kind: 'issue', slug }, timeout: 120000 });
      $('#issuePick').value = slug;
      fillIssue();
      $('#issueHeadline').value = d.headline;
      $('#issueBody').value = d.body;
      $('#issuePublished').checked = false;
      rowNote(btn, true, 'Draft ready, based on ' + d.basedOn + ' meetings. Taking you to the editor below…');
      showResult('#issueResult', true, 'New draft from Claude loaded above (NOT saved yet). Check every sentence against the linked meetings, ' +
        'rewrite it in your words, then tick Published and Save. Your previous text stays on the site until you save.');
      setTimeout(() => $('#issuesPanel').scrollIntoView({ behavior: 'smooth' }), 900);
    } catch (err) {
      rowNote(btn, false, esc(err.message));
    } finally {
      busy(btn, false);
      btn.disabled = false;
      btn.textContent = label;
    }
  }
  async function draftLead() {
    busy($('#deskLeadBtn'), true);
    $('#deskLeadBtn').textContent = 'Drafting… (20–40 sec)';
    showResult('#deskResult', true, 'Claude is drafting a note from this week\'s meetings. Please wait…');
    $('#deskResult').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    try {
      const d = await call('/admin/editor/draft', { method: 'POST', body: { kind: 'newsletter' }, timeout: 120000 });
      $('#deskLead').hidden = false;
      $('#deskLeadText').value = (d.subjectIdea ? 'Subject idea: ' + d.subjectIdea + '\n\n' : '') + d.note;
      showResult('#deskResult', true, 'Draft note ready above. Check it against the meetings before using it.');
    } catch (err) {
      showResult('#deskResult', false, esc(err.message));
    } finally {
      busy($('#deskLeadBtn'), false);
      $('#deskLeadBtn').textContent = 'Draft email copy: newsletter note';
    }
  }
  $('#deskRefreshBtn').addEventListener('click', loadDesk);
  $('#deskLeadBtn').addEventListener('click', draftLead);
  $('#deskSummaryTopBtn').addEventListener('click', () => {
    $('#overviewPanel').scrollIntoView({ behavior: 'smooth', block: 'start' });
    draftOverview();
  });

  /* ------------------------------------------------------------
     Weekly overview
     ------------------------------------------------------------ */
  const weekName = (w) => 'Week of ' + new Date(w + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  async function loadOverview(week) {
    try {
      const d = await call('/admin/overview' + (week ? '?week=' + encodeURIComponent(week) : ''));
      const weeks = [d.week].concat((d.recent || []).map((r) => r.week_of)).filter((w, i, a) => a.indexOf(w) === i)
        .sort().reverse();
      const status = {};
      (d.recent || []).forEach((r) => { status[r.week_of] = r.published ? ' — published' : ' — draft'; });
      $('#overviewWeek').innerHTML = weeks.map((w) => '<option value="' + esc(w) + '">' + esc(weekName(w)) +
        (status[w] || ' — not started') + '</option>').join('');
      $('#overviewWeek').value = d.week;
      $('#overviewHeadline').value = d.overview.headline || '';
      $('#overviewBody').value = d.overview.body || '';
      $('#overviewPublished').checked = !!d.overview.published;
      $('#overviewViewBtn').href = (session.base || '') + (d.overview.published ? '/week/' + d.week : '/week');
      $('#overviewWeekLabel').textContent = 'Editing: ' + d.label + '.';
    } catch (err) {
      showResult('#overviewResult', false, esc(err.message));
    }
  }
  async function saveOverview() {
    busy($('#overviewSaveBtn'), true);
    try {
      const d = await call('/admin/overview', { method: 'POST', body: { week: $('#overviewWeek').value,
        headline: $('#overviewHeadline').value, body: $('#overviewBody').value, published: $('#overviewPublished').checked } });
      showResult('#overviewResult', true, d.overview.published
        ? 'Saved and published. It shows at the top of the home page within a minute.'
        : 'Saved as a draft (not shown on the site).');
      await loadOverview(d.overview.week_of);
    } catch (err) {
      showResult('#overviewResult', false, esc(err.message));
    } finally {
      busy($('#overviewSaveBtn'), false);
      $('#overviewResult').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }
  async function draftOverview() {
    const btn = $('#overviewDraftBtn');
    busy(btn, true); btn.disabled = true; btn.textContent = 'Drafting… (20–40 sec)';
    showResult('#overviewResult', true, 'Claude is reading the whole week of meetings and writing an overview. Please wait…');
    $('#overviewResult').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    try {
      const d = await call('/admin/editor/draft', { method: 'POST', body: { kind: 'overview' }, timeout: 120000 });
      $('#overviewHeadline').value = d.headline;
      $('#overviewBody').value = d.body;
      $('#overviewPublished').checked = false;
      showResult('#overviewResult', true, 'Draft ready, based on ' + d.basedOn + ' meetings this week. NOT saved yet: check it against the linked meetings, edit it, then tick Published and Save.');
      $('#overviewHeadline').scrollIntoView({ behavior: 'smooth', block: 'center' });
    } catch (err) {
      showResult('#overviewResult', false, esc(err.message));
    } finally {
      busy(btn, false); btn.disabled = false; btn.textContent = 'Draft with Claude';
    }
  }
  $('#overviewWeek').addEventListener('change', () => loadOverview($('#overviewWeek').value));
  $('#overviewSaveBtn').addEventListener('click', saveOverview);
  $('#overviewDraftBtn').addEventListener('click', draftOverview);

  $('#issuePick').addEventListener('change', fillIssue);
  $('#issueSaveBtn').addEventListener('click', saveIssue);
  $('#archiveSyncBtn').addEventListener('click', syncArchive);

  $('#newsSaveBtn').addEventListener('click', saveNewsletterTowns);
  $('#newsPreviewBtn').addEventListener('click', previewNewsletter);
  $('#newsDraftBtn').addEventListener('click', draftNewsletter);
})();
