-- Invites can point at a channel (text, voice, stage...): people who accept land there. And a server's default channel
-- for new members, used when an invite has none (or theirs is gone or hidden from them). Deleting the channel clears both.
ALTER TABLE invites ADD COLUMN channel_id UUID REFERENCES channels(id) ON DELETE SET NULL;
ALTER TABLE guilds ADD COLUMN landing_channel_id UUID REFERENCES channels(id) ON DELETE SET NULL;
