-- One row for each season on this site.
CREATE TABLE seasons (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  version INTEGER NOT NULL,
  published_at INTEGER NOT NULL,
  first_published_at INTEGER NOT NULL,
  saved_at INTEGER NOT NULL,
  progress TEXT NOT NULL
) STRICT, WITHOUT ROWID;

-- One row for each publish. The key stops two publishes from taking the same version.
CREATE TABLE publishes (
  season_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  published_at INTEGER NOT NULL,
  results INTEGER NOT NULL,
  PRIMARY KEY (season_id, version)
) STRICT, WITHOUT ROWID;

-- The published copy of each season is the page 'data'. The other pages are finished answers made from it.
-- They are made on the first visit and removed with every publish.
CREATE TABLE pages (
  season_id TEXT NOT NULL,
  path TEXT NOT NULL,
  json TEXT NOT NULL,
  PRIMARY KEY (season_id, path)
) STRICT, WITHOUT ROWID;
