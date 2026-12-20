-- Clears from a copy of the live database what could sign someone in, open a private link or
-- post to Discord, before the copy leaves the host (task db:pull). It runs on the copy, in one
-- transaction, with foreign keys off, so a row deleted here takes nothing else with it.

-- Accounts keep their names and permissions and lose every way in. app-suite admin sets a
-- password on the one to look around with.
UPDATE users SET password_hash = '';
DELETE FROM sessions;
DELETE FROM user_tokens;
DELETE FROM user_passkeys;
DELETE FROM user_discord;
DELETE FROM discord_invites;

-- Where Discord messages go. They are sealed with the live server's key, so a copy couldn't use
-- them, but it has no need to hold them either.
UPDATE announcement_types SET webhook_sealed = '';
UPDATE ema_windows SET webhook_sealed = '';
UPDATE gpose_booths SET webhook_sealed = '';

-- The webhooks, the Google Fonts key and the key font links are made with.
DELETE FROM settings
WHERE key IN ('affiliate_webhook_url', 'tearoom_webhook_url', 'google_fonts_api_key', 'font_url_secret')
  OR key LIKE 'discord\_webhook\_url\_%' ESCAPE '\';

-- Links given to visitors and players. Each stays with what it opens; no token or hash is ever
-- one of these values.
UPDATE garapon_players SET token_hash = 'blanked-' || id, token_sealed = '';
UPDATE stamp_rally_cards SET token = 'blanked-' || id;
UPDATE forms SET link_hash = NULL, link_sealed = '';
UPDATE mcdf_links SET token_hash = 'blanked-' || id, token_sealed = '';
UPDATE mcdf_folders SET share_sealed = '';
UPDATE gpose_signups SET photo_token = '', photo_type = '', photo_expires_at = NULL;

-- The library's OneDrive, and the uploads on their way to it.
UPDATE onedrive SET token = NULL;
DELETE FROM mcdf_uploads;
