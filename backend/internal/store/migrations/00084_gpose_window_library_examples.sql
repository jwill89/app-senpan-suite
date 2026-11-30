-- +goose Up
-- A gpose booth's open window: when visitors may sign up, as a raffle's and a gil
-- lottery's. NULL at either end is no limit there, how every booth behaved before.
ALTER TABLE gpose_booths ADD COLUMN available_from DATETIME CHECK (available_from IS strftime('%Y-%m-%dT%H:%M:%SZ', available_from));
ALTER TABLE gpose_booths ADD COLUMN available_to DATETIME CHECK (available_to IS strftime('%Y-%m-%dT%H:%M:%SZ', available_to));

-- A booth's example gposes become pictures from the image library, picked as every
-- other page picks one: image is the library path (images/<category>/<file>), and the
-- same picture may serve several booths, though one booth shows it once. The files
-- uploaded before stay in images/gpose_examples/, which the server makes a library
-- category of at start, so each row keeps its picture under that path.
CREATE TABLE new_gpose_booth_examples (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  booth_id INTEGER NOT NULL REFERENCES gpose_booths(id) ON DELETE CASCADE,
  image TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  UNIQUE (booth_id, image)
);
INSERT INTO new_gpose_booth_examples (id, booth_id, image, sort_order)
  SELECT id, booth_id, 'images/gpose_examples/' || file, id FROM gpose_booth_examples;
DROP TABLE gpose_booth_examples;
ALTER TABLE new_gpose_booth_examples RENAME TO gpose_booth_examples;
PRAGMA user_version = 84;
