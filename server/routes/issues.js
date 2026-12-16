/**
 * Issue pages and the newsletter archive: pages with original writing and
 * curation on top of the meeting recordings.
 *
 *   /issues                    every national issue, with how many towns took it up
 *   /issues/<topic>            the editor's write-up (once published), a map of the
 *                              towns that discussed it, a month-by-month chart, the
 *                              towns table and the latest meetings
 *   /newsletter/archive        every Weekly Rundown issue that was sent
 *   /newsletter/<slug>         one sent issue
 */
const express = require('express');
const { many, one } = require('../db');
const pages = require('./pages');
const { coordsFor } = require('../lib/places');
const archive = require('../pipeline/newsletter-archive');
const overview = require('../pipeline/overview');

const router = express.Router();
const { esc, slugify, num, BASE } = pages.helpers;
const ldJson = (o) => JSON.stringify(o).replace(/</g, '\\u003c');
const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('en-US',
  { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'America/New_York' }) : '');
const townPath = (code, m) => `/${String(code).toLowerCase()}/${slugify(m)}`;

/** Editor text -> HTML: blank-line paragraphs, **bold**, [text](https://link). */
function prose(text) {
  return String(text || '').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean).map((p) => {
    let h = esc(p)
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/\[([^\]]+)\]\(((?:https?:\/\/|\/)[^)\s]+)\)/g, (m, t, u) => `<a href="${u}">${t}</a>`);
    if (isTitleLine(p)) return `<p class="prose-sub"><strong>${h.replace(/:$/, '')}</strong></p>`;
    return `<p>${h.replace(/\n/g, '<br>')}</p>`;
  }).join('\n');
}
const firstParagraph = (text) => {
  const paras = String(text || '').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  return (paras.find((p) => !isTitleLine(p)) || paras[0] || '').replace(/\*\*|\[|\]\([^)]*\)/g, '');
};

async function nationalTopics() {
  return many(
    `SELECT t.slug, t.label, t.description, t.sort_order,
            ip.headline, ip.body, ip.published, ip.updated_at,
            count(DISTINCT v.id) FILTER (WHERE NOT v.is_hidden AND c.is_active)::int AS meetings,
            count(DISTINCT c.state_code || '|' || c.municipality) FILTER (WHERE NOT v.is_hidden AND c.is_active)::int AS towns,
            max(v.published_at) FILTER (WHERE NOT v.is_hidden AND c.is_active) AS latest
       FROM topics t
       LEFT JOIN issue_pages ip ON ip.topic_slug = t.slug
       LEFT JOIN video_topics vt ON vt.topic_id = t.id
       LEFT JOIN videos v ON v.id = vt.video_id
       LEFT JOIN channels c ON c.id = v.channel_id
      WHERE t.is_active AND t.topic_group = 'national'
      GROUP BY t.id, ip.topic_slug
      ORDER BY t.sort_order`);
}

const STYLE = `<style>
  .eyebrow { font-size: var(--text-xs); font-weight: 800; letter-spacing: .08em; text-transform: uppercase; color: var(--live); margin-bottom: var(--space-2); }
  .policy .issue-cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: var(--space-4); padding: 0; list-style: none; }
  .policy .issue-cards li { margin: 0; }
  .policy .issue-cards { align-items: start; }
  .issue-card { padding: var(--space-5); border: 1px solid var(--border); border-radius: 10px; background: var(--surface); color: var(--text); }
  .issue-card:hover { border-color: var(--primary); }
  .issue-card h2 a { color: var(--primary); text-decoration: none; }
  .issue-card h2 a:hover { text-decoration: underline; }
  .issue-card .meta a { color: var(--primary); font-weight: 700; text-decoration: none; }
  .issue-card__more summary { cursor: pointer; list-style: none; font-size: var(--text-sm); font-weight: 700; color: var(--primary); margin-bottom: var(--space-3); width: max-content; }
  .issue-card__more summary::-webkit-details-marker { display: none; }
  .issue-card__more summary::after { content: ' \\25BE'; }
  .issue-card__more[open] summary::after { content: ' \\25B4'; }
  .issuecard__close, .issue-card__more[open] .issuecard__open { display: none; }
  .issue-card__more[open] .issuecard__close { display: inline; }
  .issue-card__body { font-size: var(--text-sm); line-height: 1.65; }
  .policy .issue-cards li.issue-card:has(details[open]) { grid-column: 1 / -1; border-color: var(--primary); }
  .issue-card:has(details[open]) > p:not(.meta) { display: none; }
  .policy .issue-card h2 { font-size: var(--text-lg); margin: 0 0 var(--space-2); color: var(--primary); }
  .issue-card p { color: var(--text-muted); font-size: var(--text-sm); margin: 0 0 var(--space-3); }
  .issue-card .meta { font-size: var(--text-xs); color: var(--text-faint); margin: 0; }
  .writeup { font-size: 1.05rem; max-width: 68ch; }
  .writeup .byline { font-size: var(--text-sm); color: var(--text-faint); }
  .issue-grid { display: grid; grid-template-columns: minmax(0, 3fr) minmax(0, 2fr); gap: var(--space-6); align-items: start; margin: var(--space-6) 0; }
  @media (max-width: 820px) { .issue-grid { grid-template-columns: 1fr; } }
  .mapbox { position: relative; background: var(--surface); border: 1px solid var(--border); border-radius: 10px; padding: var(--space-3); }
  .mapbox svg { width: 100%; height: auto; display: block; }
  .mapbox .state { fill: var(--surface-2, #eef1f5); stroke: var(--border, #cfd6df); stroke-width: .8; }
  .mapbox .dot { cursor: pointer; }
  .mapbox .dot--on { fill: var(--live); fill-opacity: .8; stroke: #fff; stroke-width: 1; }
  .mapbox .dot--off { fill: var(--text-faint); fill-opacity: .35; }
  .mapbox .dot--on:hover, .mapbox .dot--on.is-hot { fill-opacity: 1; stroke: var(--text); stroke-width: 1.5; }
  .maptip { position: absolute; pointer-events: none; background: var(--text); color: var(--surface); font-size: var(--text-xs); padding: 6px 8px; border-radius: 6px; white-space: nowrap; transform: translate(-50%, -120%); }
  .maplegend { display: flex; gap: var(--space-4); font-size: var(--text-xs); color: var(--text-muted); margin-top: var(--space-2); flex-wrap: wrap; }
  .maplegend i { display: inline-block; width: 10px; height: 10px; border-radius: 50%; margin-right: 4px; vertical-align: -1px; }
  .chart { margin-top: var(--space-4); }
  .chart svg { width: 100%; height: auto; display: block; }
  .chart rect { fill: var(--primary); }
  .chart rect:hover { fill: var(--live); }
  .chart text { font-size: 13px; fill: var(--text-faint); }
  .policy .stats-row { margin-top: 0; }
  .ttable { width: 100%; border-collapse: collapse; font-size: var(--text-sm); }
  .ttable th { text-align: left; font-weight: 800; padding: 6px 8px; border-bottom: 2px solid var(--border); white-space: nowrap; }
  .ttable th button { all: unset; cursor: pointer; }
  .ttable th button::after { content: ' \\2195'; color: var(--text-faint); }
  .ttable td { padding: 6px 8px; border-bottom: 1px solid var(--border); vertical-align: top; }
  .ttable tr.is-hot td { background: var(--primary-soft); }
  .ttable .n { text-align: right; white-space: nowrap; }
  .tscroll { max-height: 520px; overflow: auto; border: 1px solid var(--border); border-radius: 10px; }
  .mlist { padding-left: 0 !important; list-style: none; }
  .mlist li { padding: var(--space-2) 0; border-bottom: 1px solid var(--border); margin: 0 !important; }
  .mlist .where { color: var(--text-muted); font-size: var(--text-sm); }
  .cta { background: var(--primary-soft); border-radius: 10px; padding: var(--space-5); margin: var(--space-8) 0 var(--space-6); }
  .nl-body { background: var(--surface); border: 1px solid var(--border); border-radius: 10px; padding: var(--space-5); overflow-x: auto; }
  .nl-body img { max-width: 100%; height: auto; }
  .nl-body table { max-width: 100%; }
</style>`;

/* ---------------- home page issue strip (server-rendered, so search engines read it) ---------------- */
/** A short line like "Data Center Debate This Month:" is a title, not a sentence. */
const isTitleLine = (p) => { const t = p.trim(); return t.length < 70 && (/:$/.test(t) || !/[.!?]["')\]]?$/.test(t)); };
const sentences = (text, n) => {
  const paras = String(text || '').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  const first = paras.find((p) => !isTitleLine(p)) || paras[0] || '';
  const plain = first
    .replace(/\*\*(.+?)\*\*/g, '$1').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/\s+/g, ' ').trim();
  const parts = plain.match(/[^.!?]+[.!?]+(\s|$)/g) || [plain];
  let out = '';
  for (const p of parts) { if (out && (out.length + p.length > 260 || out.split(/[.!?]/).length > n)) break; out += p; }
  return out.trim();
};

function overviewBlock(ov) {
  if (!ov) return '';
  const url = '/week/' + ov.week_of;
  return `<article class="weekview" data-week="${esc(ov.week_of)}">
        <div class="weekview__kicker"><span class="weekview__label">The week in local government</span>
          <span class="weekview__date">${esc(overview.weekLabel(ov.week_of))}</span></div>
        <h3 class="weekview__headline"><a href="${url}">${esc(ov.headline || 'The week in local government')}</a></h3>
        <p class="weekview__summary">${esc(sentences(ov.body, 2))}</p>
        <details class="weekview__more"><summary><span class="issuecard__open">Read the overview</span><span class="issuecard__close">Show less</span></summary>
          <div class="weekview__body">${prose(ov.body)}</div></details>
        <div class="issuecard__meta"><a class="issuecard__go" href="/week">Past weeks</a><a class="issuecard__go" href="${url}">Full page &rarr;</a></div>
      </article>`;
}

/** Until an editor publishes a weekly summary, show the week's facts so the summary slot is never empty. */
async function glanceBlock() {
  const brief = await require('../pipeline/editor-brief').cachedBrief();
  if (!brief || !brief.totals || !brief.totals.meetings) return '';
  const busiest = brief.national.filter((n) => n.thisWeek).sort((a, b) => b.thisWeek - a.thisWeek).slice(0, 3);
  const rising = brief.rising.filter((r) => !busiest.some((b) => b.slug === r.slug)).slice(0, 3);
  const items = busiest.map((n) => `<li><a href="/issues/${esc(n.slug)}">${esc(n.label)}</a>: ${n.thisWeek} meeting${n.thisWeek === 1 ? '' : 's'}` +
      (n.towns.length ? ` in ${esc(n.towns.slice(0, 3).join(', '))}${n.towns.length > 3 ? ' and more' : ''}` : '') + '</li>')
    .concat(rising.map((r) => `<li>${esc(r.label)}: ${r.thisWeek} meetings in ${r.towns} towns, busier than usual</li>`));
  return `<article class="weekview weekview--glance">
        <div class="weekview__kicker"><span class="weekview__label">This week at a glance</span>
          <span class="weekview__date">${esc(fmtDate(brief.period.from))} – ${esc(fmtDate(brief.period.to))}</span></div>
        <h3 class="weekview__headline">${num(brief.totals.meetings)} meetings from ${num(brief.totals.towns)} towns this week</h3>
        ${items.length ? `<ul class="weekview__list">${items.join('')}</ul>` : ''}
        <div class="issuecard__meta"><a class="issuecard__go" href="/#library">Watch the latest meetings &rarr;</a></div>
      </article>`;
}

async function homeStripHtml() {
  const ov = await overview.latestPublished().catch(() => null);
  const glance = ov ? '' : await glanceBlock().catch(() => '');
  const topics = (await nationalTopics())
    .filter((t) => t.meetings > 0 || (t.published && t.body))
    .sort((a, b) => ((b.published && b.body ? 1 : 0) - (a.published && a.body ? 1 : 0)) || (b.meetings - a.meetings))
    .slice(0, 6);
  if (!topics.length && !ov && !glance) return '';
  const card = (t) => {
    const written = t.published && t.body;
    const url = '/issues/' + t.slug;
    const headline = written && t.headline ? t.headline : `How ${num(t.towns)} towns are handling ${t.label.toLowerCase()}`;
    return `<article class="issuecard${written ? ' issuecard--written' : ''}" data-issue="${esc(t.slug)}">
        <span class="issuecard__label">${esc(t.label)}</span>
        <h3 class="issuecard__headline"><a href="${url}">${esc(headline)}</a></h3>
        <p class="issuecard__summary">${esc(written ? sentences(t.body, 2) : (t.description || ''))}</p>
        ${written ? `<details class="issuecard__more"><summary><span class="issuecard__open">Read more</span><span class="issuecard__close">Show less</span></summary>
          <div class="issuecard__body">${prose(t.body)}</div></details>` : ''}
        <div class="issuecard__meta"><span>${num(t.meetings)} meetings · ${num(t.towns)} towns</span>
          <a class="issuecard__go" href="${url}">Map &amp; meetings &rarr;</a></div>
      </article>`;
  };
  return `<section class="issuestrip" id="issueStrip" aria-label="Issue tracker">
    <div class="wrap">
      <div class="issuestrip__head">
        <div>
          <div class="section__eyebrow">Weekly overview</div>
          <h2 class="issuestrip__title">This week, and how towns are handling the big issues</h2>
        </div>
        <a class="issuestrip__all" href="/issues">All issues &rarr;</a>
      </div>
      ${ov ? overviewBlock(ov) : glance}
      <div class="issuestrip__row" id="issueRow">
      ${topics.map(card).join('\n      ')}
      </div>
    </div>
  </section>`;
}

let stripCache = { at: 0, html: '' };
/** Replace <!--ISSUES--> in a page with the issue strip (rebuilt at most once a minute). */
async function fillIssues(html) {
  if (!html.includes('<!--ISSUES-->')) return html;
  try {
    if (Date.now() - stripCache.at > 60000) stripCache = { at: Date.now(), html: await homeStripHtml() };
  } catch (err) { /* keep the last good copy, or nothing */ }
  return html.replace('<!--ISSUES-->', stripCache.html);
}
router.fillIssues = fillIssues;
router.resetIssueCache = () => { stripCache = { at: 0, html: '' }; };

/* ---------------- /api/issues (home page issue row and library banner) ---------------- */
router.get('/api/issues', async (req, res, next) => {
  try {
    const topics = await nationalTopics();
    res.set('cache-control', 'public, max-age=60');
    res.json({ issues: topics.map((t) => ({
      slug: t.slug, label: t.label, url: '/issues/' + t.slug,
      headline: t.published && t.body ? t.headline || '' : '',
      published: !!(t.published && t.body), meetings: t.meetings, towns: t.towns
    })) });
  } catch (err) { next(err); }
});

/* ---------------- /issues ---------------- */
router.get('/issues', async (req, res, next) => {
  try {
    const topics = await nationalTopics();
    const ov = await overview.latestPublished().catch(() => null);
    const body = `
  <div class="eyebrow">Issue tracker</div>
  <h1>How towns are handling the big local issues</h1>
  <p class="lede">The same debates are playing out in council chambers and county boards across the country. Each page
  below brings together every meeting on the site where a town took one up, with a map, a timeline and a short guide
  to the questions that keep coming up, so you can see how other places handled it before your town decides.</p>
  ${ov ? `<p class="cta" style="margin-top:0"><strong>${esc(overview.weekLabel(ov.week_of))}:</strong>
    <a href="/week/${esc(ov.week_of)}">${esc(ov.headline || 'The week in local government')}</a> · <a href="/week">Past weeks</a></p>` : ''}
  <ul class="issue-cards">${topics.map((t) => {
    const written = t.published && t.body;
    return `<li class="issue-card${written ? ' issue-card--written' : ''}">
    <h2><a href="/issues/${esc(t.slug)}">${esc(written && t.headline ? t.headline : t.label)}</a></h2>
    ${written && t.headline ? `<p class="meta" style="margin-top:-4px">${esc(t.label)}</p>` : ''}
    <p>${esc(written ? sentences(t.body, 2) : t.description || '')}</p>
    ${written ? `<details class="issue-card__more"><summary><span class="issuecard__open">Read more</span><span class="issuecard__close">Show less</span></summary>
      <div class="issue-card__body">${prose(t.body)}</div></details>` : ''}
    <p class="meta">${num(t.meetings)} meetings · ${num(t.towns)} towns${t.latest ? ' · latest ' + esc(fmtDate(t.latest)) : ''}
      · <a href="/issues/${esc(t.slug)}">Map &amp; meetings &rarr;</a></p>
  </li>`; }).join('')}</ul>
  <div class="cta"><strong>Get the week's meetings by email.</strong> The Weekly Rundown arrives every Monday.
  <a href="/newsletter.html">Subscribe free</a> · <a href="/newsletter/archive">Read past issues</a></div>`;
    res.set('cache-control', 'public, max-age=60');
    res.type('html').send(pages.page({
      title: 'Local issues tracker: how towns are handling data centers, housing, Flock cameras and more — Town Hall Meetings',
      description: 'See how city councils, county boards and school boards across the U.S. are handling data centers, housing and zoning, solar and wind siting, Flock cameras, policing and book challenges.',
      canonical: '/issues', wide: true, head: STYLE, body, crumbs: [['Home', '/'], ['Issues']],
      ld: { '@context': 'https://schema.org', '@type': 'CollectionPage', name: 'Local issues tracker', url: BASE + '/issues',
        isPartOf: { '@id': BASE + '/#site' } }
    }));
  } catch (err) { next(err); }
});

/* ---------------- /issues/:slug ---------------- */
router.get('/issues/:slug', async (req, res, next) => {
  try {
    const topic = await one(
      `SELECT t.slug, t.label, t.description, ip.headline, ip.body, ip.published, ip.updated_at, ip.published_at
         FROM topics t LEFT JOIN issue_pages ip ON ip.topic_slug = t.slug
        WHERE t.slug = $1 AND t.is_active AND t.topic_group = 'national'`, [req.params.slug]);
    if (!topic) return next();

    const rows = await many(
      `SELECT v.yt_video_id, v.title, v.published_at, c.municipality, c.state_code, c.state_name, c.gov_body
         FROM video_topics vt
         JOIN topics t ON t.id = vt.topic_id
         JOIN videos v ON v.id = vt.video_id
         JOIN channels c ON c.id = v.channel_id
        WHERE t.slug = $1 AND NOT v.is_hidden AND c.is_active
        ORDER BY v.published_at DESC NULLS LAST LIMIT 2000`, [topic.slug]);
    const allTowns = await many(
      `SELECT c.state_code, c.municipality FROM channels c
        WHERE c.is_active AND EXISTS (SELECT 1 FROM videos v WHERE v.channel_id = c.id AND NOT v.is_hidden)
        GROUP BY c.state_code, c.municipality`);

    // Towns that took it up
    const towns = new Map();
    rows.forEach((r) => {
      const k = r.state_code + '|' + r.municipality;
      if (!towns.has(k)) towns.set(k, { state: r.state_code, stateName: r.state_name, name: r.municipality, n: 0, latest: r, bodies: new Set() });
      const t = towns.get(k); t.n++; t.bodies.add(r.gov_body);
    });
    const townList = [...towns.values()];
    const states = new Set(townList.map((t) => t.state));

    // Month-by-month, last 12 months (New York time)
    const months = [];
    const now = new Date();
    for (let i = 11; i >= 0; i--) {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
      months.push({ key: d.toISOString().slice(0, 7), label: d.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' }), n: 0 });
    }
    const byKey = Object.fromEntries(months.map((m) => [m.key, m]));
    rows.forEach((r) => { if (r.published_at) { const m = byKey[new Date(r.published_at).toISOString().slice(0, 7)]; if (m) m.n++; } });
    const maxN = Math.max(1, ...months.map((m) => m.n));
    const W = 600, H = 150, bw = W / 12;
    const chart = `<svg viewBox="0 0 ${W} ${H + 18}" role="img" aria-label="Meetings per month, last 12 months">${months.map((m, i) => {
      const h = Math.round((m.n / maxN) * (H - 14));
      return `<g><rect x="${(i * bw + 4).toFixed(1)}" y="${H - h}" width="${(bw - 8).toFixed(1)}" height="${Math.max(h, m.n ? 2 : 0)}" rx="2"><title>${esc(m.label)} ${m.key.slice(0, 4)}: ${m.n} meeting${m.n === 1 ? '' : 's'}</title></rect>` +
        (m.n ? `<text x="${(i * bw + bw / 2).toFixed(1)}" y="${H - h - 3}" text-anchor="middle">${m.n}</text>` : '') +
        `<text x="${(i * bw + bw / 2).toFixed(1)}" y="${H + 13}" text-anchor="middle">${esc(m.label)}</text></g>`;
    }).join('')}</svg>`;

    // Map data: every town on the site (grey) and the ones that took this up (red)
    const mapData = {
      on: townList.map((t) => {
        const c = coordsFor(t.state, t.name);
        return c && { id: slugify(t.state + '-' + t.name), name: `${t.name}, ${t.state}`, n: t.n,
          latest: fmtDate(t.latest.published_at), lat: c[0], lon: c[1] };
      }).filter(Boolean),
      off: allTowns.filter((t) => !towns.has(t.state_code + '|' + t.municipality)).map((t) => {
        const c = coordsFor(t.state_code, t.municipality);
        return c && { name: `${t.municipality}, ${t.state_code}`, lat: c[0], lon: c[1] };
      }).filter(Boolean)
    };

    const written = topic.published && topic.body;
    const h1 = written && topic.headline ? topic.headline : `${topic.label}: how towns are handling it`;
    const lede = written ? prose(topic.body) : `<p>${esc(topic.description || '')} Below: every meeting on the site where a town took this up.</p>`;
    const sortedTowns = townList.sort((a, b) => new Date(b.latest.published_at || 0) - new Date(a.latest.published_at || 0));

    const body = `
  <div class="eyebrow"><a href="/issues" style="color:inherit;text-decoration:none">Issue tracker</a> · ${esc(topic.label)}</div>
  <h1>${esc(h1)}</h1>
  <div class="writeup">${lede}
    ${written ? `<p class="byline">From the editors of Town Hall Meetings · Updated ${esc(fmtDate(topic.updated_at))}</p>` : ''}</div>
  <ul class="stats-row">
    <li><b>${num(rows.length)}</b><span>meetings</span></li>
    <li><b>${num(townList.length)}</b><span>towns and counties</span></li>
    <li><b>${num(states.size)}</b><span>states</span></li>
  </ul>
  <div class="issue-grid">
    <div>
      <div class="mapbox" id="map" aria-label="Map of towns that discussed ${esc(topic.label)}">
        <noscript>Turn on JavaScript to see the map.</noscript>
      </div>
      <div class="maplegend"><span><i style="background:var(--live)"></i>Took up ${esc(topic.label.toLowerCase())} (bigger = more meetings)</span>
        <span><i style="background:var(--text-faint);opacity:.5"></i>Other towns on the site</span></div>
      <div class="chart"><h3>Meetings per month</h3>${chart}</div>
    </div>
    <div>
      <h2 style="margin-top:0">Towns that took it up</h2>
      ${townList.length ? `<div class="tscroll"><table class="ttable" id="towns">
        <thead><tr><th><button type="button" data-sort="name">Town</button></th><th class="n"><button type="button" data-sort="n">Meetings</button></th><th class="n"><button type="button" data-sort="latest">Latest</button></th></tr></thead>
        <tbody>${sortedTowns.map((t) => `<tr id="t-${esc(slugify(t.state + '-' + t.name))}" data-name="${esc(t.name)}" data-n="${t.n}" data-latest="${t.latest.published_at ? new Date(t.latest.published_at).getTime() : 0}">
          <td><a href="${esc(townPath(t.state, t.name))}">${esc(t.name)}</a>, ${esc(t.state)}<br><span class="towns-n">${esc([...t.bodies].join(', '))}</span></td>
          <td class="n">${t.n}</td>
          <td class="n"><a href="/meeting/${esc(t.latest.yt_video_id)}">${esc(fmtDate(t.latest.published_at))}</a></td></tr>`).join('')}</tbody>
      </table></div>` : '<p>No meetings tagged yet. Check back soon.</p>'}
    </div>
  </div>
  <h2>Latest meetings</h2>
  <ul class="mlist">${rows.slice(0, 20).map((r) => `<li><a href="/meeting/${esc(r.yt_video_id)}">${esc(r.title)}</a><br>
    <span class="where">${esc(r.gov_body)}, <a href="${esc(townPath(r.state_code, r.municipality))}">${esc(r.municipality)}</a>, ${esc(r.state_code)} · ${esc(fmtDate(r.published_at))}</span></li>`).join('')}</ul>
  ${rows.length > 20 ? `<p><a href="/?topic=${esc(topic.slug)}#library">Watch all ${num(rows.length)} in the library &rarr;</a></p>` : ''}
  <p class="towns-n">Meetings are tagged only when the meeting's own title, description or agenda names the issue, so some
  discussions will be missing. See <a href="/about">how tagging works</a>.</p>
  <div class="cta"><strong>Follow this issue every week.</strong> The Weekly Rundown is a free Monday email of the past
  week's meetings. <a href="/newsletter.html">Subscribe</a> · <a href="/issues">All issues</a></div>
  <script type="application/json" id="mapdata">${ldJson(mapData)}</script>
  <script src="https://cdn.jsdelivr.net/npm/d3@7/dist/d3.min.js"></script>
  <script src="https://cdn.jsdelivr.net/npm/topojson-client@3/dist/topojson-client.min.js"></script>
  <script>${MAP_JS}</script>`;

    const ld = {
      '@context': 'https://schema.org',
      '@graph': [
        Object.assign({ '@type': written ? 'Article' : 'CollectionPage', headline: h1, name: h1, url: `${BASE}/issues/${topic.slug}`,
          about: topic.label, isPartOf: { '@id': BASE + '/#site' } },
          written ? { dateModified: new Date(topic.updated_at).toISOString(),
            datePublished: new Date(topic.published_at || topic.updated_at).toISOString(),
            author: { '@type': 'Organization', name: 'Town Hall Meetings', url: BASE } } : {}),
        { '@type': 'BreadcrumbList', itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Town Hall Meetings', item: BASE + '/' },
          { '@type': 'ListItem', position: 2, name: 'Issues', item: BASE + '/issues' },
          { '@type': 'ListItem', position: 3, name: topic.label, item: `${BASE}/issues/${topic.slug}` }] }
      ]
    };
    res.set('cache-control', 'public, max-age=60');
    res.type('html').send(pages.page({
      title: `${h1} — Town Hall Meetings`,
      description: (written ? firstParagraph(topic.body) : `${topic.label} in local government meetings: ${rows.length} meetings from ${townList.length} towns in ${states.size} states.`).slice(0, 158),
      canonical: `/issues/${topic.slug}`, wide: true, head: STYLE, body, ld, crumbs: [['Home', '/'], ['Issues', '/issues'], [topic.label]]
    }));
  } catch (err) { next(err); }
});

/** Browser code for the map and the sortable towns table (runs on the issue page). */
const MAP_JS = `
(function () {
  var data = JSON.parse(document.getElementById('mapdata').textContent);
  var box = document.getElementById('map');
  // Sortable table
  var table = document.getElementById('towns');
  if (table) table.querySelectorAll('th button').forEach(function (b) {
    var k = b.getAttribute('data-sort');
    var asc = k !== 'name';   // first click: names A-Z, numbers and dates biggest/newest first
    b.addEventListener('click', function () {
      asc = !asc;
      var rows = Array.prototype.slice.call(table.tBodies[0].rows);
      rows.sort(function (x, y) {
        var a = x.getAttribute('data-' + k), c = y.getAttribute('data-' + k);
        var r = k === 'name' ? a.localeCompare(c) : Number(a) - Number(c);
        return asc ? r : -r;
      });
      rows.forEach(function (r) { table.tBodies[0].appendChild(r); });
    });
  });
  if (!window.d3 || !window.topojson || !box) return;
  d3.json('https://cdn.jsdelivr.net/npm/us-atlas@3/states-albers-10m.json').then(function (us) {
    var W = 975, H = 610;
    var proj = d3.geoAlbersUsa().scale(1300).translate([487.5, 305]);
    var svg = d3.select(box).append('svg').attr('viewBox', '0 0 ' + W + ' ' + H).attr('role', 'img');
    svg.append('g').selectAll('path').data(topojson.feature(us, us.objects.states).features)
      .join('path').attr('class', 'state').attr('d', d3.geoPath());
    var tip = d3.select(box).append('div').attr('class', 'maptip').style('display', 'none');
    function place(d) { var p = proj([d.lon, d.lat]); return p ? p : null; }
    function show(ev, html) {
      var r = box.getBoundingClientRect();
      tip.style('display', 'block').html(html).style('left', (ev.clientX - r.left) + 'px').style('top', (ev.clientY - r.top) + 'px');
    }
    svg.append('g').selectAll('circle').data(data.off.filter(place)).join('circle')
      .attr('class', 'dot dot--off').attr('r', 3)
      .attr('cx', function (d) { return place(d)[0]; }).attr('cy', function (d) { return place(d)[1]; })
      .on('mousemove', function (ev, d) { show(ev, d.name + '<br>No meetings tagged yet'); })
      .on('mouseleave', function () { tip.style('display', 'none'); });
    var on = data.on.filter(place).sort(function (a, b) { return b.n - a.n; });
    svg.append('g').selectAll('circle').data(on).join('circle')
      .attr('class', 'dot dot--on').attr('r', function (d) { return 4 + Math.sqrt(d.n) * 3; })
      .attr('cx', function (d) { return place(d)[0]; }).attr('cy', function (d) { return place(d)[1]; })
      .attr('tabindex', 0).attr('aria-label', function (d) { return d.name + ', ' + d.n + ' meetings'; })
      .on('mousemove focus', function (ev, d) { show(ev.clientX ? ev : { clientX: box.getBoundingClientRect().left + 20, clientY: box.getBoundingClientRect().top + 20 }, '<b>' + d.name + '</b><br>' + d.n + ' meeting' + (d.n === 1 ? '' : 's') + ' · latest ' + d.latest); })
      .on('mouseleave blur', function () { tip.style('display', 'none'); })
      .on('click keydown', function (ev, d) {
        if (ev.type === 'keydown' && ev.key !== 'Enter') return;
        var row = document.getElementById('t-' + d.id);
        if (!row) return;
        document.querySelectorAll('.ttable tr.is-hot').forEach(function (r) { r.classList.remove('is-hot'); });
        row.classList.add('is-hot');
        row.scrollIntoView({ behavior: 'smooth', block: 'center' });
        try { if (window.gtag) window.gtag('event', 'issue_map_click', { town: d.name }); } catch (e) {}
      });
  }).catch(function () { box.textContent = 'The map could not load.'; });
})();`;

/* ---------------- /week (archive) and /week/<monday> ---------------- */
router.get('/week', async (req, res, next) => {
  try {
    const weeks = await overview.listPublished(200);
    const body = `
  <div class="eyebrow">The week in local government</div>
  <h1>Weekly overviews</h1>
  <p class="lede">Each week, a short guide to what city councils, county boards and school boards across the site took
  up: the threads that connect different towns, and the meetings worth watching.</p>
  ${weeks.length ? `<ul class="mlist">${weeks.map((w) => `<li><a href="/week/${esc(w.week_of)}">${esc(w.headline || 'The week in local government')}</a>
    <br><span class="where">${esc(overview.weekLabel(w.week_of))} · ${esc(sentences(w.body, 1))}</span></li>`).join('')}</ul>`
    : '<p>The first weekly overview will appear here soon.</p>'}
  <div class="cta"><strong>Get it by email.</strong> The Weekly Rundown arrives every Monday.
  <a href="/newsletter.html">Subscribe free</a> · <a href="/issues">The issue tracker</a></div>`;
    res.set('cache-control', 'public, max-age=60');
    res.type('html').send(pages.page({
      title: 'The week in local government: weekly overviews — Town Hall Meetings',
      description: 'Weekly overviews of what city councils, county boards and school boards across the U.S. took up, with links to the meetings.',
      canonical: '/week', head: STYLE, body, crumbs: [['Home', '/'], ['Weekly overview']],
      ld: { '@context': 'https://schema.org', '@type': 'CollectionPage', name: 'Weekly overviews', url: BASE + '/week',
        isPartOf: { '@id': BASE + '/#site' } }
    }));
  } catch (err) { next(err); }
});

router.get('/week/:date', async (req, res, next) => {
  try {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(req.params.date)) return next();
    const ov = await overview.getWeek(req.params.date);
    if (!ov || !ov.body) return next();
    const h1 = ov.headline || 'The week in local government';
    const all = await overview.listPublished(200);
    const i = all.findIndex((w) => w.week_of === ov.week_of);
    const newer = i > 0 ? all[i - 1] : null;
    const older = i >= 0 && i < all.length - 1 ? all[i + 1] : null;
    const body = `
  <div class="eyebrow"><a href="/week" style="color:inherit;text-decoration:none">The week in local government</a> · ${esc(overview.weekLabel(ov.week_of))}</div>
  <h1>${esc(h1)}</h1>
  <div class="writeup">${prose(ov.body)}
    <p class="byline">From the editors of Town Hall Meetings · Updated ${esc(fmtDate(ov.updated_at))}</p></div>
  <p>${older ? `<a href="/week/${esc(older.week_of)}">&larr; ${esc(overview.weekLabel(older.week_of))}</a>` : ''}
     ${older && newer ? ' · ' : ''}${newer ? `<a href="/week/${esc(newer.week_of)}">${esc(overview.weekLabel(newer.week_of))} &rarr;</a>` : ''}</p>
  <div class="cta"><strong>Follow the issues behind the week.</strong> <a href="/issues">The issue tracker</a> shows how towns are
  handling data centers, housing, Flock cameras and more. <a href="/newsletter.html">Get the Weekly Rundown by email</a>.</div>`;
    res.set('cache-control', 'public, max-age=60');
    res.type('html').send(pages.page({
      title: `${h1} — The week in local government`,
      description: sentences(ov.body, 2).slice(0, 158),
      canonical: '/week/' + ov.week_of, head: STYLE, body, crumbs: [['Home', '/'], ['Weekly overview', '/week'], [overview.weekLabel(ov.week_of)]],
      ld: { '@context': 'https://schema.org', '@type': 'Article', headline: h1, url: `${BASE}/week/${ov.week_of}`,
        datePublished: new Date(ov.published_at || ov.updated_at).toISOString(), dateModified: new Date(ov.updated_at).toISOString(),
        author: { '@type': 'Organization', name: 'Town Hall Meetings', url: BASE },
        publisher: { '@type': 'Organization', name: 'Town Hall Meetings', url: BASE }, isPartOf: { '@id': BASE + '/#site' } }
    }));
  } catch (err) { next(err); }
});

/* ---------------- /newsletter/archive ---------------- */
router.get('/newsletter/archive', async (req, res, next) => {
  try {
    archive.maybeSync();
    const issues = await archive.listIssues(200);
    const body = `
  <div class="eyebrow">The Weekly Rundown</div>
  <h1>Newsletter archive</h1>
  <p class="lede">Every issue of the Weekly Rundown, our free Monday email of the past week's local government meetings.
  <a href="/newsletter.html">Subscribe free</a>.</p>
  ${issues.length ? `<ul class="mlist">${issues.map((i) => `<li><a href="/newsletter/${esc(i.slug)}">${esc(i.subject)}</a>
    <br><span class="where">${esc(fmtDate(i.sent_at))}</span></li>`).join('')}</ul>`
    : '<p>The first issues will appear here soon after they are sent.</p>'}`;
    res.set('cache-control', 'public, max-age=900');
    res.type('html').send(pages.page({
      title: 'Weekly Rundown newsletter archive — Town Hall Meetings',
      description: 'Past issues of the Weekly Rundown: a free Monday email of the week\'s city council, county and school board meetings.',
      canonical: '/newsletter/archive', head: STYLE, body, crumbs: [['Home', '/'], ['Newsletter', '/newsletter.html'], ['Archive']],
      ld: { '@context': 'https://schema.org', '@type': 'CollectionPage', name: 'Weekly Rundown archive',
        url: BASE + '/newsletter/archive', isPartOf: { '@id': BASE + '/#site' } }
    }));
  } catch (err) { next(err); }
});

/* ---------------- /newsletter/:slug ---------------- */
router.get('/newsletter/:slug', async (req, res, next) => {
  try {
    if (!/^[a-z0-9-]{3,120}$/.test(req.params.slug)) return next();
    const issue = await archive.getIssue(req.params.slug);
    if (!issue) return next();
    const body = `
  <div class="eyebrow"><a href="/newsletter/archive" style="color:inherit;text-decoration:none">The Weekly Rundown</a> · ${esc(fmtDate(issue.sent_at))}</div>
  <h1>${esc(issue.subject)}</h1>
  <div class="nl-body">${archive.cleanBody(issue.body)}</div>
  <div class="cta"><strong>Get the next issue by email.</strong> Free, every Monday.
  <a href="/newsletter.html">Subscribe</a> · <a href="/newsletter/archive">All past issues</a></div>`;
    res.set('cache-control', 'public, max-age=3600');
    res.type('html').send(pages.page({
      title: `${issue.subject} — The Weekly Rundown`,
      description: `The Weekly Rundown for ${fmtDate(issue.sent_at)}: the week's local government meetings from Town Hall Meetings.`,
      canonical: `/newsletter/${issue.slug}`, head: STYLE, body, crumbs: [['Home', '/'], ['Newsletter archive', '/newsletter/archive'], [fmtDate(issue.sent_at) || 'Issue']],
      ld: { '@context': 'https://schema.org', '@type': 'NewsArticle', headline: issue.subject,
        datePublished: issue.sent_at ? new Date(issue.sent_at).toISOString() : undefined,
        url: `${BASE}/newsletter/${issue.slug}`, author: { '@type': 'Organization', name: 'Town Hall Meetings', url: BASE },
        publisher: { '@type': 'Organization', name: 'Town Hall Meetings', url: BASE } }
    }));
  } catch (err) { next(err); }
});

module.exports = router;
