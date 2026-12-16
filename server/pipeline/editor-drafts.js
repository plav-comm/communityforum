/**
 * "Draft with Claude" for the admin page's Editor's desk.
 *
 *   draftIssue(slug)       an updated write-up for an issue page, built from the
 *                          meetings tagged with it (returns { headline, body })
 *   draftNewsletterLead()  a short editor's note for the top of Monday's issue
 *
 * Drafts are never saved or published here: they land in the admin page's
 * editor for a person to check, rewrite and publish.
 */
const { many, one } = require('../db');
const claude = require('../lib/anthropic');
const { buildBrief } = require('./editor-brief');

const SYSTEM = `You are the editor of Town Hall Meetings (townhallmeetings.org), a free, independent, nonpartisan site
that collects unedited recordings of U.S. local government meetings. You write short, plain-English pieces that help
readers see how different towns are handling the same issue.

Rules you always follow:
- Strictly neutral and nonpartisan. Describe what was discussed and the arguments people make on each side; never take a side.
- Only state facts that the meeting titles and descriptions you are given support. Do not invent votes, outcomes,
  numbers, quotes or company names. If the material only shows an item was on the agenda, say it was taken up or
  discussed, not decided.
- Name specific towns and link to meetings using the exact links given, written as [link text](/meeting/ID).
- Short paragraphs, warm and clear, no jargon, no hype, no emojis, no headings, no bullet lists.`;

/**
 * Read Claude's reply. We ask for plain labelled sections ("HEADLINE:" then
 * "BODY:"), which survive long text far better than JSON; JSON replies and a
 * plain "first line is the headline" reply are accepted too.
 */
function parseDraft(text, keys = ['headline', 'body']) {
  const raw = String(text || '').trim().replace(/^```(?:json|text)?\s*|\s*```$/g, '');
  if (!raw) throw new Error('Claude sent back an empty reply. Try again.');
  // 1) labelled sections
  const label = new RegExp('^\\s*\\**\\s*(' + keys.join('|') + ')\\s*\\**\\s*:\\s*', 'im');
  if (label.test(raw)) {
    const out = {};
    const re = new RegExp('^\\s*\\**\\s*(' + keys.join('|') + ')\\s*\\**\\s*:[ \\t]*', 'gim');
    const marks = [];
    let m;
    while ((m = re.exec(raw))) marks.push({ key: m[1].toLowerCase(), start: m.index, end: re.lastIndex });
    marks.forEach((mk, i) => {
      out[mk.key] = raw.slice(mk.end, i + 1 < marks.length ? marks[i + 1].start : raw.length)
        .replace(/^\s*\*\*\s*|\s*\*\*\s*$/g, '').trim();
    });
    if (out[keys[1]]) return out;
  }
  // 2) JSON
  const j = raw.match(/\{[\s\S]*\}/);
  if (j) {
    try { const o = JSON.parse(j[0]); if (o[keys[1]]) return o; } catch (e) {
      // JSON with raw line breaks inside the strings: pull the two values out by hand
      const loose = j[0].match(new RegExp('"' + keys[0] + '"\\s*:\\s*"([\\s\\S]*?)"\\s*,\\s*"' + keys[1] + '"\\s*:\\s*"([\\s\\S]*)"\\s*\\}\\s*$'));
      if (loose) {
        const un = (v) => v.replace(/\\n/g, '\n').replace(/\\"/g, '"').replace(/\\\\/g, '\\');
        return { [keys[0]]: un(loose[1]), [keys[1]]: un(loose[2]) };
      }
    }
  }
  // 3) first line = headline, the rest = body
  const lines = raw.split('\n');
  const first = lines.shift().replace(/^#+\s*|\*\*/g, '').trim();
  const rest = lines.join('\n').trim();
  if (rest.length > 100) return { [keys[0]]: first.slice(0, 200), [keys[1]]: rest };
  throw new Error('Claude did not return a draft in the expected shape. Try again.');
}

const FORMAT = (h, b) => `Reply in exactly this plain-text format, with nothing before or after it:
${h.toUpperCase()}: <one line>
${b.toUpperCase()}:
<the text, paragraphs separated by a blank line>`;

async function draftIssue(slug) {
  const topic = await one(
    `SELECT t.slug, t.label, t.description, ip.headline, ip.body, ip.published
       FROM topics t LEFT JOIN issue_pages ip ON ip.topic_slug = t.slug
      WHERE t.slug = $1 AND t.topic_group = 'national'`, [slug]);
  if (!topic) throw Object.assign(new Error('No such national issue'), { status: 404 });
  const rows = await many(
    `SELECT v.yt_video_id, v.title, left(coalesce(v.description, ''), 400) AS description, v.published_at,
            c.municipality, c.state_code, c.gov_body, vt.matched_terms
       FROM video_topics vt JOIN topics t ON t.id = vt.topic_id
       JOIN videos v ON v.id = vt.video_id JOIN channels c ON c.id = v.channel_id
      WHERE t.slug = $1 AND NOT v.is_hidden AND c.is_active
      ORDER BY v.published_at DESC NULLS LAST LIMIT 40`, [slug]);
  if (!rows.length) throw Object.assign(new Error('No meetings are tagged with this issue yet, so there is nothing to draft from.'), { status: 400 });
  const towns = new Set(rows.map((r) => r.municipality + ', ' + r.state_code));
  const material = rows.map((r, i) =>
    `${i + 1}. ${r.municipality}, ${r.state_code} — ${r.gov_body} — ${r.published_at ? new Date(r.published_at).toISOString().slice(0, 10) : 'date unknown'}
   Title: ${r.title}
   Link: /meeting/${r.yt_video_id}
   Matched words: ${(r.matched_terms || []).join(', ') || '—'}
   Description: ${(r.description || '').replace(/\s+/g, ' ').slice(0, 400) || '—'}`).join('\n');
  const prompt = `Write an updated introduction for the site's issue page on "${topic.label}" (${topic.description || ''}).

The page already shows a map, a chart and a list of meetings below your text, so your job is the guide at the top:
what local governments are deciding on this issue, the questions that keep coming up, and how a few specific
towns on the site have handled it, with links to those meetings.

${topic.body ? `The current text (keep anything still accurate and useful, improve the rest):\n"""\n${topic.body}\n"""\n` : ''}
Recent meetings tagged with this issue (${rows.length} shown, from ${towns.size} towns, newest first):
${material}

Write 3 to 5 short paragraphs (220 to 380 words in total) that mention at least three of these towns by name, each with
a link to one of its meetings. Then give a headline of at most 12 words.

${FORMAT('headline', 'body')}`;
  const out = parseDraft(await claude.complete({ system: SYSTEM, prompt, maxTokens: 4000 }));
  return { headline: String(out.headline || '').slice(0, 200), body: String(out.body || '').trim(), basedOn: rows.length };
}

async function draftNewsletterLead() {
  const brief = await buildBrief();
  const national = brief.national.filter((n) => n.thisWeek).map((n) =>
    `${n.label}: ${n.thisWeek} meetings this week (usually ${n.weeklyAverage}) in ${n.towns.join('; ')}\n` +
    n.meetings.slice(0, 5).map((m) => `   - ${m.town}: ${m.title} — link /meeting/${m.url.split('/').pop()}`).join('\n')).join('\n');
  const rising = brief.rising.map((t) => `${t.label}: ${t.thisWeek} this week vs ${t.weeklyAverage} usual, ${t.towns} towns`).join('\n');
  const emerging = brief.emerging.slice(0, 6).map((e) => `"${e.phrase}" in ${e.towns} towns, e.g. ` +
    e.examples.map((m) => `${m.town} (${m.title})`).join('; ')).join('\n');
  const prompt = `Write a short editor's note for the top of this Monday's Weekly Rundown email (the week ${brief.period.from} to ${brief.period.to}).
This week: ${brief.totals.meetings} meetings from ${brief.totals.towns} towns (a typical week: ${brief.totals.weeklyAverageMeetings}).

National issues this week:
${national || 'none tagged'}

Topics busier than usual:
${rising || 'none'}

Subjects showing up in several towns at once:
${emerging || 'none'}

Pick the one or two most interesting threads and write 90 to 140 words: what several towns took up, in plain words,
and why a reader might want to watch. Use full links in the form https://townhallmeetings.org/meeting/ID for any meeting you mention.
The subject line must be at most 9 words.
${FORMAT('subject', 'note')}`;
  const out = parseDraft(await claude.complete({ system: SYSTEM, prompt, maxTokens: 2000 }), ['subject', 'note']);
  out.subjectIdea = out.subject;
  return {
    subjectIdea: String(out.subjectIdea || ''),
    note: String(out.note || '').replace(/\]\(\/meeting\//g, '](https://townhallmeetings.org/meeting/')
  };
}

/** The week's overview across every town and topic (returns { headline, body }). */
async function draftOverview() {
  const brief = await buildBrief();
  const id = (m) => m.url.split('/').pop();
  const line = (m) => `${m.town} — ${m.body} — ${m.date}: "${m.title}" (link /meeting/${id(m)})`;
  const national = brief.national.filter((n) => n.thisWeek).map((n) =>
    `${n.label}: ${n.thisWeek} meetings this week (usually ${n.weeklyAverage})\n` +
    n.meetings.slice(0, 6).map((m) => '   - ' + line(m) + (m.description ? ` — ${m.description.replace(/\s+/g, ' ').slice(0, 200)}` : '')).join('\n')).join('\n');
  const rising = brief.rising.map((t) => `${t.label}: ${t.thisWeek} this week vs ${t.weeklyAverage} usual, in ${t.towns} towns`).join('\n');
  const emerging = brief.emerging.slice(0, 8).map((e) => `"${e.phrase}" in ${e.towns} towns:\n` +
    e.examples.map((m) => '   - ' + line(m)).join('\n')).join('\n');
  const notable = [...brief.notable.longest, ...brief.notable.mostWatched].slice(0, 8).map((m) => '   - ' + line(m) +
    (m.minutes ? `, ${m.minutes} min` : '') + (m.views != null ? `, ${m.views} views` : '')).join('\n');
  const prompt = `Write this week's overview for the site: "The week in local government", covering ${brief.period.from} to ${brief.period.to}.
It sits above the individual issue pages, so it should give a reader the big picture: what towns across the site
took up this week, the threads that connect different places, and a few meetings worth watching.

This week: ${brief.totals.meetings} meetings from ${brief.totals.towns} towns (a typical week: ${brief.totals.weeklyAverageMeetings}).

National issues with meetings this week:
${national || 'none'}

Topics busier than usual:
${rising || 'none'}

Subjects showing up in several towns at once:
${emerging || 'none'}

Notable meetings (longest and most watched):
${notable || 'none'}

Write 3 to 5 short paragraphs (250 to 420 words). Open with the week's main thread. Name at least four towns, each with
a link to one of its meetings. Close with one sentence pointing readers to the issue pages or the library.
Then a headline of at most 12 words that names the week's main thread (not just "This week in local government").

${FORMAT('headline', 'body')}`;
  const out = parseDraft(await claude.complete({ system: SYSTEM, prompt, maxTokens: 4000 }));
  return { headline: String(out.headline || '').slice(0, 200), body: String(out.body || '').trim(),
    basedOn: brief.totals.meetings };
}

module.exports = { draftIssue, draftNewsletterLead, draftOverview };
