-- Suivi des invitations.
-- invite_codes : dernier nombre d'utilisations connu de chaque invitation (conservé même si l'invitation disparaît).
-- invite_joins : chaque arrivée rattachée à une invitation, pour savoir qui est encore sur le serveur.
CREATE TABLE invite_codes (
  guild_id   TEXT        NOT NULL,
  code       TEXT        NOT NULL,
  inviter_id TEXT,
  uses       INTEGER     NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (guild_id, code)
);
CREATE INDEX invite_codes_inviter_idx ON invite_codes (guild_id, inviter_id);

CREATE TABLE invite_joins (
  id         BIGSERIAL   PRIMARY KEY,
  guild_id   TEXT        NOT NULL,
  member_id  TEXT        NOT NULL,
  inviter_id TEXT,
  code       TEXT,
  joined_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  left_at    TIMESTAMPTZ
);
CREATE INDEX invite_joins_inviter_idx ON invite_joins (guild_id, inviter_id) WHERE left_at IS NULL;
CREATE INDEX invite_joins_member_idx ON invite_joins (guild_id, member_id) WHERE left_at IS NULL;
