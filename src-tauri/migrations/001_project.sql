CREATE TABLE project (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
    id TEXT NOT NULL,
    title TEXT NOT NULL
) STRICT;

CREATE TABLE sections (
    id TEXT PRIMARY KEY,
    parent_id TEXT REFERENCES sections(id),
    title TEXT NOT NULL,
    objective TEXT NOT NULL,
    revision INTEGER NOT NULL DEFAULT 1 CHECK (revision > 0)
) STRICT;

CREATE UNIQUE INDEX one_root ON sections ((1)) WHERE parent_id IS NULL;
PRAGMA user_version = 1;
