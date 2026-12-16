/**
 * Newsletter archive: copies the issues actually SENT from Buttondown into the
 * newsletter_archive table, so each one gets a page at /newsletter/<slug>.
 *
 * Because it reads the sent email, any edits made in Buttondown before
 * sending are what appear on the site. Drafts never appear.
 *
 *   sync()        fetch sent issues now (daily job, admin button)
 *   maybeSync()   sync in the background if the last one was over 6 hours ago
 *   cleanBody()   make an email body safe and tidy for a web page
 */
const { many, one, query } = require('../db');
const buttondown = require('../lib/buttondown');
const log = require('../lib/log');

const slugify = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
  .replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);

async function sync() {
  if (!buttondown.isConfigured()) return { synced: 0, skipped: 'BUTTONDOWN_API_KEY is not set' };
  const emails = await buttondown.listSentEmails();
  let synced = 0;
  for (const e of emails) {
    if (!e.id || !e.subject || !e.body) continue;
    const sentAt = e.publish_date || e.creation_date || null;
    const base = slugify(e.slug || e.subject) || 'issue';
    const datePart = sentAt ? new Date(sentAt).toISOString().slice(0, 10) : '';
    const slug = (datePart && !base.includes(datePart) ? datePart + '-' : '') + base;
    await query(
      `INSERT INTO newsletter_archive (buttondown_id, slug, subject, body, sent_at, synced_at)
       VALUES ($1, $2, $3, $4, $5, now())
       ON CONFLICT (buttondown_id) DO UPDATE
         SET subject = EXCLUDED.subject, body = EXCLUDED.body, sent_at = EXCLUDED.sent_at, synced_at = now()`,
      [String(e.id), slug, e.subject, e.body, sentAt]);
    synced++;
  }
  // Remember when we last checked, even when nothing new was sent.
  await query(
    `INSERT INTO job_runs (job_name, started_at, finished_at, ok, details)
     VALUES ('newsletter-archive', now(), now(), TRUE, $1)`,
    [JSON.stringify({ synced })]).catch(() => {});
  return { synced };
}

let running = null;
async function maybeSync() {
  if (running || !buttondown.isConfigured()) return;
  try {
    const last = await one(
      `SELECT max(finished_at) AS at FROM job_runs WHERE job_name = 'newsletter-archive'`).catch(() => null);
    if (last && last.at && Date.now() - new Date(last.at).getTime() < 6 * 3600 * 1000) return;
    running = sync().catch((err) => log.warn('newsletter archive sync failed', { error: err.message }))
      .finally(() => { running = null; });
  } catch (err) { /* never block a page on this */ }
}

/** Strip anything unsafe or email-only (scripts, template tags, tracking pixels). */
function cleanBody(body) {
  let html = String(body || '');
  html = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|iframe|object|embed|form)[\s\S]*?<\/\1>/gi, '')
    .replace(/<(script|iframe|object|embed|form|meta|link)[^>]*>/gi, '')
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|src)\s*=\s*(["'])\s*javascript:[^"']*\2/gi, '$1="#"')
    .replace(/\{\{[\s\S]*?\}\}|\{%[\s\S]*?%\}/g, '')
    .replace(/<img[^>]*(width|height)=["']?1["']?[^>]*>/gi, '');
  // A plain-markdown body (no tags): turn paragraphs, headings and links into HTML.
  if (!/<[a-z][\s\S]*>/i.test(html)) {
    const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    html = html.split(/\n{2,}/).map((block) => {
      let b = esc(block.trim());
      if (!b) return '';
      b = b.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
        .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2">$1</a>');
      const h = b.match(/^(#{1,3})\s+(.*)$/);
      if (h) return `<h${h[1].length + 1}>${h[2]}</h${h[1].length + 1}>`;
      if (/^[-*]\s/m.test(b)) return '<ul>' + b.split('\n').map((l) => `<li>${l.replace(/^[-*]\s+/, '')}</li>`).join('') + '</ul>';
      return `<p>${b.replace(/\n/g, '<br>')}</p>`;
    }).join('\n');
  }
  return html;
}

async function listIssues(limit = 100) {
  return many(`SELECT slug, subject, sent_at FROM newsletter_archive
                ORDER BY sent_at DESC NULLS LAST LIMIT $1`, [limit]);
}

async function getIssue(slug) {
  return one('SELECT slug, subject, body, sent_at FROM newsletter_archive WHERE slug = $1', [slug]);
}

module.exports = { sync, maybeSync, cleanBody, listIssues, getIssue };
