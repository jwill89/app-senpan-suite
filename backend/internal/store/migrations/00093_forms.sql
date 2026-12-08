-- +goose Up
-- Forms (Atelier Yao -> Forms): staff build a form, share it by a secret link and read
-- its responses.
--
-- A form's questions are a JSON definition (internal/forms) held in a revision; every
-- saved change makes a new revision, and each response keeps the revision it was
-- answered under, so editing a form never changes what an old response meant.
-- revision_id is the current one.
--
-- status 'draft' takes no responses and shows nothing; 'open' takes them inside its
-- window (available_from/available_to, NULL for no limit that end) until it holds
-- max_responses (0 = no limit); 'closed' takes none.
--
-- The link (/f/<token>) is kept as its SHA-256 (link_hash, for the lookup) and sealed
-- under the host's seal key (link_sealed, so staff can copy it again). Each new link,
-- or its removal, moves link_generation on, which ends the access of everyone who
-- opened the old one (their session grants name the generation).
CREATE TABLE forms (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  confirmation TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'open', 'closed')),
  available_from DATETIME CHECK (available_from IS strftime('%Y-%m-%dT%H:%M:%SZ', available_from)),
  available_to DATETIME CHECK (available_to IS strftime('%Y-%m-%dT%H:%M:%SZ', available_to)),
  max_responses INTEGER NOT NULL DEFAULT 0 CHECK (max_responses >= 0),
  revision_id INTEGER REFERENCES form_revisions(id),
  link_generation INTEGER NOT NULL DEFAULT 0 CHECK (link_generation >= 0),
  link_hash TEXT,
  link_sealed TEXT NOT NULL DEFAULT '',
  created_at DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')) CHECK (created_at IS strftime('%Y-%m-%dT%H:%M:%SZ', created_at)),
  updated_at DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')) CHECK (updated_at IS strftime('%Y-%m-%dT%H:%M:%SZ', updated_at)),
  CHECK ((link_hash IS NULL) = (link_sealed = ''))
);
CREATE UNIQUE INDEX idx_forms_link ON forms(link_hash) WHERE link_hash IS NOT NULL;

-- A form's questions as saved, numbered from 1 within the form.
CREATE TABLE form_revisions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  form_id INTEGER NOT NULL REFERENCES forms(id) ON DELETE CASCADE,
  number INTEGER NOT NULL CHECK (number >= 1),
  definition TEXT NOT NULL CHECK (json_valid(definition)),
  created_at DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')) CHECK (created_at IS strftime('%Y-%m-%dT%H:%M:%SZ', created_at)),
  UNIQUE (form_id, number)
);

-- A response: the answers to the questions that showed, keyed by question key, under
-- the revision it was answered on.
CREATE TABLE form_responses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  form_id INTEGER NOT NULL REFERENCES forms(id) ON DELETE CASCADE,
  revision_id INTEGER NOT NULL REFERENCES form_revisions(id),
  answers TEXT NOT NULL CHECK (json_valid(answers) AND json_type(answers) = 'object'),
  submitted_at DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')) CHECK (submitted_at IS strftime('%Y-%m-%dT%H:%M:%SZ', submitted_at))
);
CREATE INDEX idx_form_responses_form ON form_responses(form_id, submitted_at);
CREATE INDEX idx_form_responses_revision ON form_responses(revision_id);
PRAGMA user_version = 93;
