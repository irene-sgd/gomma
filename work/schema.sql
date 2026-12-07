-- Portfolio CMS draft for SQLite/D1. Use a portfolio database.
PRAGMA foreign_keys = ON;

CREATE TABLE clients (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL CHECK (length(trim(name)) > 0)
);

CREATE TABLE assets (
    id INTEGER PRIMARY KEY,
    kind TEXT NOT NULL,
    source TEXT NOT NULL,
    alt TEXT NOT NULL,
    width INTEGER CHECK (width > 0),
    height INTEGER CHECK (height > 0),
    poster_asset_id INTEGER REFERENCES assets(id) ON DELETE SET NULL,
    focal_point TEXT,
    credit TEXT,
    status TEXT NOT NULL DEFAULT 'draft'
        CHECK (status IN ('draft', 'review', 'published', 'archived'))
);

CREATE TABLE works (
    id INTEGER PRIMARY KEY,
    slug TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    short_title TEXT,
    client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL,
    summary TEXT,
    details_url TEXT,
    cover_asset_id INTEGER REFERENCES assets(id),
    card_layout TEXT NOT NULL DEFAULT 'visual',
    status TEXT NOT NULL DEFAULT 'draft'
        CHECK (status IN ('draft', 'review', 'published', 'archived')),
    published_at TEXT,
    sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE work_types (
    id INTEGER PRIMARY KEY,
    slug TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'draft'
        CHECK (status IN ('draft', 'review', 'published', 'archived'))
);

CREATE TABLE work_type_memberships (
    work_id INTEGER NOT NULL REFERENCES works(id) ON DELETE CASCADE,
    type_id INTEGER NOT NULL REFERENCES work_types(id) ON DELETE CASCADE,
    sort_order INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (work_id, type_id)
);

CREATE INDEX work_type_memberships_type_order
    ON work_type_memberships (type_id, sort_order, work_id);

CREATE TABLE work_blocks (
    id INTEGER PRIMARY KEY,
    work_id INTEGER NOT NULL REFERENCES works(id) ON DELETE CASCADE,
    sort_order INTEGER NOT NULL DEFAULT 0,
    kind TEXT NOT NULL,
    asset_id INTEGER REFERENCES assets(id),
    text TEXT,
    layout_variant TEXT,
    aspect_ratio TEXT
);

CREATE INDEX work_blocks_work_order ON work_blocks (work_id, sort_order);
