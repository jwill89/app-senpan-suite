-- Forms, the revisions of their questions and their responses. Times are the stored UTC
-- form or NULL; a definition and a response's answers are JSON.

-- name: ListForms :many
-- Every form, newest first, with its current revision's number and its responses counted.
SELECT f.id, f.title, f.description, f.confirmation, f.status, f.available_from, f.available_to, f.max_responses,
       CAST(f.link_hash IS NOT NULL AS INTEGER) AS has_link, f.created_at, f.updated_at,
       CAST(COALESCE(r.number, 0) AS INTEGER) AS revision,
       (SELECT COUNT(*) FROM form_responses fr WHERE fr.form_id = f.id) AS response_count
FROM forms f
LEFT JOIN form_revisions r ON r.id = f.revision_id
ORDER BY f.created_at DESC, f.id DESC;

-- name: GetForm :one
-- A form with its current revision and its responses counted.
SELECT f.id, f.title, f.description, f.confirmation, f.status, f.available_from, f.available_to, f.max_responses,
       CAST(f.link_hash IS NOT NULL AS INTEGER) AS has_link, f.link_sealed, f.link_generation, f.created_at, f.updated_at,
       CAST(COALESCE(f.revision_id, 0) AS INTEGER) AS revision_id, CAST(COALESCE(r.number, 0) AS INTEGER) AS revision,
       CAST(COALESCE(r.definition, '') AS TEXT) AS definition,
       (SELECT COUNT(*) FROM form_responses fr WHERE fr.form_id = f.id) AS response_count
FROM forms f
LEFT JOIN form_revisions r ON r.id = f.revision_id
WHERE f.id = ?;

-- name: CreateForm :one
INSERT INTO forms (title, description, confirmation, max_responses) VALUES (?, ?, ?, ?)
RETURNING id;

-- name: AddFormRevision :one
-- The form's next revision, numbered after its last.
INSERT INTO form_revisions (form_id, number, definition)
VALUES (sqlc.arg(form_id),
        (SELECT COALESCE(MAX(number), 0) + 1 FROM form_revisions WHERE form_id = sqlc.arg(form_id)),
        sqlc.arg(definition))
RETURNING id, number;

-- name: SetFormRevision :exec
UPDATE forms SET revision_id = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE id = ?;

-- name: UpdateForm :execrows
-- Everything a form's settings edit; its status, questions and link are not.
UPDATE forms
SET title = ?, description = ?, confirmation = ?, available_from = ?, available_to = ?, max_responses = ?,
    updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE id = ?;

-- name: SetFormStatus :execrows
UPDATE forms SET status = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE id = ?;

-- name: SetFormLink :execrows
-- A new link, which ends the old one's access with the generation it moves on.
UPDATE forms
SET link_hash = ?, link_sealed = ?, link_generation = link_generation + 1,
    updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE id = ?;

-- name: DeleteFormLink :execrows
-- No link, and the old one's access ended.
UPDATE forms
SET link_hash = NULL, link_sealed = '', link_generation = link_generation + 1,
    updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE id = ?;

-- name: FindFormLink :one
-- The form a link opens, by its token's hash, with the generation a grant names.
SELECT id, link_generation FROM forms WHERE link_hash = ?;

-- name: DeleteForm :execrows
-- Its revisions and responses go with it.
DELETE FROM forms WHERE id = ?;

-- name: ListFormRevisions :many
-- The revisions a table of the form's responses reads: each one a response was
-- answered on, and the current one, oldest first.
SELECT r.id, r.number, r.definition
FROM form_revisions r
WHERE r.form_id = sqlc.arg(form_id)
  AND (r.id IN (SELECT DISTINCT fr.revision_id FROM form_responses fr WHERE fr.form_id = sqlc.arg(form_id))
       OR r.id = (SELECT f.revision_id FROM forms f WHERE f.id = sqlc.arg(form_id)))
ORDER BY r.number;

-- name: ListFormResponses :many
-- A form's responses, newest first.
SELECT id, revision_id, answers, submitted_at FROM form_responses WHERE form_id = ?
ORDER BY submitted_at DESC, id DESC;

-- name: CountFormResponses :one
SELECT COUNT(*) FROM form_responses WHERE form_id = ?;

-- name: AddFormResponse :one
INSERT INTO form_responses (form_id, revision_id, answers) VALUES (?, ?, ?)
RETURNING id;

-- name: FormQuestionAnswered :one
-- Whether any of the form's responses answers the question whose key is named.
SELECT EXISTS (
  SELECT 1 FROM form_responses
  WHERE form_id = sqlc.arg(form_id) AND json_type(answers, '$.' || CAST(sqlc.arg(question_key) AS TEXT)) IS NOT NULL
) AS answered;

-- name: DeleteFormResponse :execrows
DELETE FROM form_responses WHERE id = ? AND form_id = ?;

-- name: DeleteFormResponses :execrows
DELETE FROM form_responses WHERE form_id = ?;
