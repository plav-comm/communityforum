-- ============================================================
-- Migration 014: weekly overview ("The week in local government")
--
-- One editor-written piece per week that sits above the individual issue
-- pages: what towns across the site took up that week. Shown at the top of
-- the home page's issue tracker (the latest published one, with its date)
-- and at /week/<monday's date>, with an archive at /week.
-- ============================================================

CREATE TABLE IF NOT EXISTS weekly_overviews (
  week_of      DATE PRIMARY KEY,                -- the Monday that starts the week (America/New_York)
  headline     TEXT NOT NULL DEFAULT '',
  body         TEXT NOT NULL DEFAULT '',        -- blank-line paragraphs; [text](url) links; **bold**
  published    BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  published_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS weekly_overviews_published_idx ON weekly_overviews (published, week_of DESC);
