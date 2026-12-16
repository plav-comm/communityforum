-- ============================================================
-- Migration 013: issue pages and newsletter archive
--
--   issue_pages         the editor's write-up for each national issue page
--                       (/issues/<topic>). Starts as an unpublished DRAFT:
--                       nothing appears on the site until it is edited and
--                       published from the admin page.
--   newsletter_archive  copies of the newsletter issues actually SENT from
--                       Buttondown (with any edits made there), shown at
--                       /newsletter/archive
-- ============================================================

CREATE TABLE IF NOT EXISTS issue_pages (
  topic_slug   TEXT PRIMARY KEY REFERENCES topics(slug) ON UPDATE CASCADE ON DELETE CASCADE,
  headline     TEXT NOT NULL DEFAULT '',
  body         TEXT NOT NULL DEFAULT '',      -- paragraphs separated by a blank line; [text](url) links; **bold**
  published    BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  published_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS newsletter_archive (
  buttondown_id TEXT PRIMARY KEY,
  slug          TEXT NOT NULL UNIQUE,
  subject       TEXT NOT NULL,
  body          TEXT NOT NULL,
  sent_at       TIMESTAMPTZ,
  synced_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS newsletter_archive_sent_idx ON newsletter_archive (sent_at DESC);

-- Starting drafts. Written to be neutral; edit them into your own words before publishing.
INSERT INTO issue_pages (topic_slug, headline, body)
SELECT t.slug, d.headline, d.body
FROM (VALUES
  ('data-centers',
   'Data centers: who decides, and what towns are asking for',
   E'Proposals for large data centers have reached city councils, county commissions and planning boards across the country. The decisions are usually local ones: rezoning farmland or industrial land, approving site plans, and deciding whether to offer tax abatements.\n\nThe questions that come up are strikingly similar from place to place. How much water and electricity will the site use, and who pays for new power lines? How many permanent jobs will there be after construction ends? What will it add to the tax base, and what will the noise and lighting be like for neighbors?\n\nSome communities have welcomed projects for the tax revenue; others have paused them with moratoriums while they write new rules. The meetings below show how each place worked through it, in the officials'' and residents'' own words.'),
  ('housing-reform',
   'Housing and zoning: how towns are changing the rules',
   E'Many towns are rewriting their zoning codes to allow more kinds of housing: accessory dwelling units (backyard cottages and garage apartments), duplexes and townhouses on lots once reserved for single houses, and apartments near transit and downtowns. Others are adding inclusionary rules that set aside a share of new homes as affordable.\n\nSupporters argue these changes lower costs and let younger families and older residents stay in town. Critics raise concerns about traffic, parking, school crowding and neighborhood character. Much of the debate happens in planning commission and council meetings, line by line in the code.\n\nThe meetings below show what different communities decided, and why.'),
  ('energy-siting',
   'Solar, wind and battery storage: siting decisions close to home',
   E'Utility-scale solar farms, wind turbines, battery storage facilities and new transmission lines all need local land-use approval, and those decisions increasingly come before county boards and township trustees.\n\nThe issues tend to repeat: setbacks from homes, fire safety for battery storage, effects on farmland and views, decommissioning bonds for when a project ends, and the lease payments and tax revenue a project brings. Some places have adopted detailed ordinances; others have passed moratoriums while they study the question.\n\nThe meetings below show how each community weighed it.'),
  ('books-curriculum',
   'Books and curriculum: school and library boards at the center',
   E'School boards and library boards are handling more challenges to books and curriculum than they used to. The debates cover which titles belong in school libraries, how parents can review course materials, and what process a board should follow when someone objects to a book.\n\nMany boards have adopted written review policies, with committees, timelines and appeals. The discussions are often long and well attended, with parents, students, teachers and librarians all speaking.\n\nThe meetings below let you hear the arguments in full and see how each board decided.'),
  ('policing-oversight',
   'Policing and homelessness: budgets, oversight and encampments',
   E'Councils make many of the decisions that shape local policing and the response to homelessness: police budgets and staffing, civilian oversight boards, mental-health response teams, and ordinances on camping in public places and where shelters can go.\n\nThese are among the most heavily attended meetings on the site, and the trade-offs are hard ones: public safety, the cost of services, the rights and needs of people without housing, and the concerns of neighbors and business owners.\n\nThe meetings below show how communities of different sizes are approaching it.'),
  ('flock-cameras',
   'Flock cameras and license plate readers: contracts and privacy rules',
   E'Automated license plate reader cameras, many of them from the company Flock Safety, are being approved by city councils and county boards across the country, usually as a contract for a set number of cameras.\n\nThe discussions tend to turn on a few questions: how long the data is kept, who it can be shared with (including other agencies and states), what audits and public reports will show, and how well the cameras help solve crimes. Some communities have approved contracts with added privacy limits; others have paused or ended them.\n\nThe meetings below show what each community decided, and the conditions they set.')
) AS d(slug, headline, body)
JOIN topics t ON t.slug = d.slug
ON CONFLICT (topic_slug) DO NOTHING;
