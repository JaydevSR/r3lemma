-- Version 1 has one root only. The caller reads it before applying this
-- migration and writes the equivalent item in the same transaction.
DROP TABLE sections;
ALTER TABLE project ADD COLUMN revision INTEGER NOT NULL DEFAULT 1 CHECK (revision > 0);
ALTER TABLE project ADD COLUMN color TEXT NOT NULL DEFAULT '#70dec0';
ALTER TABLE project ADD COLUMN updated TEXT NOT NULL DEFAULT '';
ALTER TABLE project ADD COLUMN last_run_id TEXT;

-- Each row retains the browser record, including nested annotations, tasks
-- and history. The primary key preserves sibling order through a round trip.
CREATE TABLE items (
    position INTEGER PRIMARY KEY,
    record TEXT NOT NULL CHECK (json_valid(record)),
    id TEXT AS (record ->> 'id') UNIQUE NOT NULL,
    kind TEXT AS (record ->> 'kind') NOT NULL,
    parent TEXT AS (record ->> 'parentId') REFERENCES items(id) DEFERRABLE INITIALLY DEFERRED
) STRICT;
CREATE UNIQUE INDEX one_root ON items ((1)) WHERE kind = 'Section' AND parent IS NULL;

CREATE TABLE links (
    position INTEGER PRIMARY KEY,
    record TEXT NOT NULL CHECK (json_valid(record)),
    id TEXT AS (record ->> 'id') UNIQUE NOT NULL,
    source TEXT AS (record ->> 'from') NOT NULL REFERENCES items(id),
    target TEXT AS (record ->> 'to') NOT NULL REFERENCES items(id)
) STRICT;
PRAGMA user_version = 2;
