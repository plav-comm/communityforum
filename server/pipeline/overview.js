/**
 * Weekly overview ("The week in local government"): one piece per week,
 * keyed by the Monday that starts it (America/New_York).
 */
const { many, one } = require('../db');

/** Monday (YYYY-MM-DD, New York time) of the week containing `date`. */
function weekOf(date = new Date()) {
  const ny = new Date(new Date(date).toLocaleString('en-US', { timeZone: 'America/New_York' }));
  const back = (ny.getDay() + 6) % 7;          // Monday = 0
  ny.setDate(ny.getDate() - back);
  const p = (n) => String(n).padStart(2, '0');
  return `${ny.getFullYear()}-${p(ny.getMonth() + 1)}-${p(ny.getDate())}`;
}

const iso = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10));
const norm = (r) => r && Object.assign({}, r, { week_of: iso(r.week_of) });

async function latestPublished() {
  return norm(await one(
    `SELECT week_of, headline, body, updated_at, published_at FROM weekly_overviews
      WHERE published AND length(body) > 0 ORDER BY week_of DESC LIMIT 1`));
}

async function getWeek(week, { publishedOnly = true } = {}) {
  return norm(await one(
    `SELECT week_of, headline, body, published, updated_at, published_at FROM weekly_overviews
      WHERE week_of = $1 ${publishedOnly ? 'AND published' : ''}`, [week]));
}

async function listPublished(limit = 200) {
  return (await many(
    `SELECT week_of, headline, body FROM weekly_overviews WHERE published AND length(body) > 0
      ORDER BY week_of DESC LIMIT $1`, [limit])).map(norm);
}

async function listAll(limit = 12) {
  return (await many(
    `SELECT week_of, headline, published, updated_at FROM weekly_overviews ORDER BY week_of DESC LIMIT $1`, [limit])).map(norm);
}

async function save({ week, headline, body, published }) {
  return norm(await one(
    `INSERT INTO weekly_overviews (week_of, headline, body, published, updated_at, published_at)
     VALUES ($1, $2, $3, $4, now(), CASE WHEN $4 THEN now() END)
     ON CONFLICT (week_of) DO UPDATE
       SET headline = EXCLUDED.headline, body = EXCLUDED.body, published = EXCLUDED.published, updated_at = now(),
           published_at = CASE WHEN EXCLUDED.published THEN COALESCE(weekly_overviews.published_at, now())
                               ELSE weekly_overviews.published_at END
     RETURNING week_of, headline, body, published, updated_at, published_at`,
    [week, headline, body, published]));
}

/** "Week of Dec 14, 2026" */
function weekLabel(week) {
  const d = new Date(week + 'T12:00:00Z');
  return 'Week of ' + d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}

module.exports = { weekOf, latestPublished, getWeek, listPublished, listAll, save, weekLabel };
