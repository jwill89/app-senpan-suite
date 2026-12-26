-- +goose Up
-- The theme editor gives up the two hover colors, which nothing has read since every
-- button works out its own, so each saved theme lets go of them.
UPDATE styles
SET tokens = json_remove(tokens, '$."accent-hover"', '$."accent-2-hover"')
WHERE CASE WHEN json_valid(tokens)
  THEN json_type(tokens, '$."accent-hover"') IS NOT NULL OR json_type(tokens, '$."accent-2-hover"') IS NOT NULL
  ELSE 0 END;
-- Toji's text and panel sat too close for WCAG's AAA under a button's hover (6.77:1 of 7),
-- so its text is a little lighter: only while both are the colors measured, since an admin
-- may have changed either in the editor.
UPDATE styles
SET tokens = json_set(tokens, '$.text', '#ede9e2')
WHERE name = 'Toji' AND CASE WHEN json_valid(tokens)
  THEN lower(json_extract(tokens, '$.text')) = '#e8e3db' AND lower(json_extract(tokens, '$."panel-bg"')) = '#34302d'
  ELSE 0 END;
PRAGMA user_version = 97;
