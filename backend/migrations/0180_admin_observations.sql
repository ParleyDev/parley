-- Instance admins viewing a server read-only without joining it. Never a guild_members row: observers are invisible to
-- the server (no member list entry, presence, typing, read state or server audit entry). Each session is time-boxed and
-- every start, extension, end and channel read is in admin_access_log.
CREATE TABLE admin_observations (
    id UUID PRIMARY KEY,
    admin_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    guild_id UUID NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
    note TEXT NOT NULL DEFAULT '',
    started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ NOT NULL,
    ended_at TIMESTAMPTZ
);
CREATE INDEX admin_observations_live ON admin_observations (guild_id) WHERE ended_at IS NULL;
CREATE INDEX admin_observations_admin ON admin_observations (admin_id) WHERE ended_at IS NULL;
