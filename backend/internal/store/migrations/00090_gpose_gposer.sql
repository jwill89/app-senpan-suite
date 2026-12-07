-- +goose Up
-- A gpose booth's gposer: the name its pages give the person taking the gposes ('Yao
-- Shi' unless staff name another), whether they are away for now, which the booth's
-- pages say while it lasts, and the Markdown a visitor is shown once their turn comes,
-- until their sign-up is finished ('' for none).
ALTER TABLE gpose_booths ADD COLUMN gposer_name TEXT NOT NULL DEFAULT 'Yao Shi';
ALTER TABLE gpose_booths ADD COLUMN gposer_away INTEGER NOT NULL DEFAULT 0 CHECK (gposer_away IN (0, 1));
ALTER TABLE gpose_booths ADD COLUMN turn_details TEXT NOT NULL DEFAULT '';
PRAGMA user_version = 90;
