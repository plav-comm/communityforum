/**
 * The editor's brief: what happened in the past week's meetings, worked out
 * from the site's own data. Used by the admin page's Editor's desk and the
 * public /api/editor-brief feed (which Claude's weekly brief reads).
 *
 *   rising     topics with more meetings this week than their recent average
 *   national   this week's meetings for each national issue
 *   emerging   phrases showing up in several towns' meetings at once that no
 *              topic covers yet: candidates for a new issue page
 *   notable    the longest and most-watched meetings of the week
 *
 * Everything here is public information already on the site.
 */
const { many } = require('../db');

const DAY = 86400000;
const STOP = new Set(('a an and are as at be by for from has have in into is it its of on or that the this to was were ' +
  'will with without our your their his her we you they i me my us not no yes all any per via re vs pm am ' +
  'jan feb mar apr may jun jul aug sep sept oct nov dec january february march april june july august september ' +
  'october november december monday tuesday wednesday thursday friday saturday sunday today tonight item items ' +
  'part day week year new old one two three first second third update updates presentation discussion ' +
  'approval approve consider consideration action review report reports request requests').split(' '));
const GENERIC = new Set(('meeting meetings council city county board commission commissioners commissioner regular special ' +
  'session sessions work public hearing hearings agenda minutes live stream streamed streaming zoom committee committees ' +
  'township village town school schools district planning supervisors trustees aldermen alderpersons common mayor ' +
  'legislative business called adjourned adjourn call order roll pledge allegiance invocation comment comments ' +
  'video recording youtube channel watch government gov official community state citizens residents').split(' '));

const words = (s) => String(s || '').toLowerCase().replace(/https?:\/\/\S+/g, ' ')
  .replace(/[^a-z\s'-]/g, ' ').split(/\s+/).map((w) => w.replace(/^['-]+|['-]+$/g, '')).filter(Boolean);

function phrases(text) {
  const out = new Set();
  // Phrases never cross punctuation ("rentals. Department of ..." is two thoughts).
  String(text || '').split(/[.;:,!?|()\[\]"\u2013\u2014\n]+|\s-\s/).forEach((seg) => segment(words(seg), out));
  return out;
}

function segment(w, out) {
  for (let n = 2; n <= 3; n++) {
    for (let i = 0; i + n <= w.length; i++) {
      const g = w.slice(i, i + n);
      const edge = [g[0], g[n - 1]];
      if (edge.some((x) => STOP.has(x) || GENERIC.has(x) || x.length < 3)) continue;   // both ends are real subject words
      if (g.some((x, j) => STOP.has(x) && !(j === 1 && x === 'of'))) continue;          // "board of", "rezoning and ice": no
      if (g.filter((x) => !GENERIC.has(x)).every((x) => x.length < 4)) continue;
      out.add(g.join(' '));
    }
  }
}

async function buildBrief({ now = new Date() } = {}) {
  const since = new Date(now.getTime() - 63 * DAY);
  const weekStart = new Date(now.getTime() - 7 * DAY);
  const rows = await many(
    `SELECT v.id, v.yt_video_id, v.title, left(coalesce(v.description, ''), 600) AS description, v.published_at,
            v.duration_seconds, v.view_count, c.municipality, c.state_code, c.state_name, c.gov_body,
            COALESCE((SELECT jsonb_agg(jsonb_build_object('slug', t.slug, 'label', t.label, 'group', t.topic_group,
                        'terms', vt.matched_terms)) FROM video_topics vt JOIN topics t ON t.id = vt.topic_id
                       WHERE vt.video_id = v.id), '[]'::jsonb) AS topics
       FROM videos v JOIN channels c ON c.id = v.channel_id
      WHERE NOT v.is_hidden AND c.is_active AND v.published_at >= $1 AND v.published_at <= $2
      ORDER BY v.published_at DESC`, [since, now]);
  const topics = await many(
    `SELECT slug, label, topic_group FROM topics WHERE is_active ORDER BY sort_order`);
  const ruleTerms = (await many(`SELECT lower(term) AS term FROM topic_rules WHERE is_active`)).map((r) => r.term);
  const sitetowns = await many(
    `SELECT state_code, municipality FROM channels c WHERE c.is_active
        AND EXISTS (SELECT 1 FROM videos v WHERE v.channel_id = c.id AND NOT v.is_hidden)
      GROUP BY state_code, municipality ORDER BY state_code, municipality`);

  const meeting = (r) => ({
    title: r.title, town: `${r.municipality}, ${r.state_code}`, body: r.gov_body,
    date: r.published_at ? new Date(r.published_at).toISOString().slice(0, 10) : null,
    url: `https://townhallmeetings.org/meeting/${r.yt_video_id}`,
    minutes: r.duration_seconds ? Math.round(r.duration_seconds / 60) : null,
    views: r.view_count == null ? null : Number(r.view_count)
  });
  const week = rows.filter((r) => r.published_at && new Date(r.published_at) >= weekStart);
  const before = rows.filter((r) => r.published_at && new Date(r.published_at) < weekStart);
  const priorWeeks = Math.max(1, Math.round((weekStart - since) / (7 * DAY)));

  // ---- topics: this week vs the average of the previous weeks ----
  const tally = (list) => {
    const m = {};
    list.forEach((r) => (r.topics || []).forEach((t) => {
      if (!m[t.slug]) m[t.slug] = { n: 0, towns: new Set() };
      m[t.slug].n++; m[t.slug].towns.add(r.state_code + '|' + r.municipality);
    }));
    return m;
  };
  const tw = tally(week); const tb = tally(before);
  const topicStats = topics.map((t) => {
    const n = (tw[t.slug] || {}).n || 0;
    const avg = ((tb[t.slug] || {}).n || 0) / priorWeeks;
    return { slug: t.slug, label: t.label, group: t.topic_group, thisWeek: n,
      towns: (tw[t.slug] ? tw[t.slug].towns.size : 0), weeklyAverage: Math.round(avg * 10) / 10,
      change: avg ? Math.round((n / avg) * 100) / 100 : (n ? null : 0) };
  });
  const rising = topicStats
    .filter((t) => t.thisWeek >= 2 && (t.change === null || t.change >= 1.4))
    .sort((a, b) => (b.thisWeek - b.weeklyAverage) - (a.thisWeek - a.weeklyAverage)).slice(0, 10);

  // ---- national issues: this week's meetings ----
  const national = topics.filter((t) => t.topic_group === 'national').map((t) => {
    const list = week.filter((r) => (r.topics || []).some((x) => x.slug === t.slug));
    const s = topicStats.find((x) => x.slug === t.slug);
    return { slug: t.slug, label: t.label, thisWeek: list.length, weeklyAverage: s.weeklyAverage,
      towns: [...new Set(list.map((r) => `${r.municipality}, ${r.state_code}`))],
      meetings: list.slice(0, 12).map((r) => Object.assign(meeting(r), { description: r.description.slice(0, 300) })) };
  });

  // ---- emerging: phrases in several towns this week that no topic rule covers ----
  const covered = (p) => ruleTerms.some((t) => t.length > 3 && (p.includes(t) || t.includes(p)));
  const index = (list) => {
    const m = new Map();
    list.forEach((r) => {
      const town = r.state_code + '|' + r.municipality;
      phrases(r.title + ' . ' + r.description).forEach((p) => {
        if (!m.has(p)) m.set(p, { towns: new Set(), rows: [] });
        const e = m.get(p); e.towns.add(town); if (e.rows.length < 4) e.rows.push(r);
      });
    });
    return m;
  };
  const pw = index(week); const pb = index(before);
  let emerging = [...pw.entries()]
    .filter(([p, e]) => e.towns.size >= 3 && !covered(p))
    .map(([p, e]) => {
      const base = pb.has(p) ? pb.get(p).towns.size / priorWeeks : 0;
      return { phrase: p, towns: e.towns.size, weeklyAverageTowns: Math.round(base * 10) / 10,
        score: e.towns.size - base, examples: e.rows.slice(0, 3).map(meeting) };
    })
    .filter((e) => e.score >= 2)
    .sort((a, b) => b.score - a.score || b.phrase.split(' ').length - a.phrase.split(' ').length);
  // drop a 2-word phrase when a 3-word phrase containing it scores the same
  emerging = emerging.filter((e) => !emerging.some((o) => o !== e && o.phrase.includes(e.phrase) && o.score >= e.score))
    .slice(0, 15).map(({ score, ...rest }) => rest);

  // ---- notable meetings ----
  const longest = week.filter((r) => r.duration_seconds).sort((a, b) => b.duration_seconds - a.duration_seconds).slice(0, 5).map(meeting);
  const watched = week.filter((r) => r.view_count != null).sort((a, b) => Number(b.view_count) - Number(a.view_count)).slice(0, 5).map(meeting);

  return {
    generatedAt: now.toISOString(),
    period: { from: weekStart.toISOString().slice(0, 10), to: now.toISOString().slice(0, 10) },
    totals: { meetings: week.length, towns: new Set(week.map((r) => r.state_code + '|' + r.municipality)).size,
      weeklyAverageMeetings: Math.round((before.length / priorWeeks) * 10) / 10 },
    rising, national, emerging, notable: { longest, mostWatched: watched },
    townsOnSite: sitetowns.map((t) => `${t.municipality}, ${t.state_code}`)
  };
}

let cache = null;
/** Same brief, reused for an hour so the public feed is cheap. */
async function cachedBrief() {
  if (cache && Date.now() - cache.at < 3600 * 1000) return cache.brief;
  const brief = await buildBrief();
  cache = { at: Date.now(), brief };
  return brief;
}

module.exports = { buildBrief, cachedBrief, phrases };
