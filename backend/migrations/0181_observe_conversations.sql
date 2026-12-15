-- Instance admins can also observe a DM or group chat (channel_id) read-only, on the same terms as a server: never a
-- channel_members row, time-boxed, and every start, extension, end and read is in admin_access_log.
ALTER TABLE admin_observations ALTER COLUMN guild_id DROP NOT NULL;
ALTER TABLE admin_observations ADD COLUMN channel_id UUID REFERENCES channels(id) ON DELETE CASCADE;
ALTER TABLE admin_observations ADD CONSTRAINT admin_observations_one_target CHECK ((guild_id IS NULL) <> (channel_id IS NULL));
CREATE INDEX admin_observations_live_channel ON admin_observations (channel_id) WHERE ended_at IS NULL AND channel_id IS NOT NULL;
