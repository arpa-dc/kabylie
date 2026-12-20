-- Schéma initial du bot /kabylie.
-- Les identifiants Discord (snowflakes) sont stockés en TEXT pour éviter toute perte de précision.

CREATE TABLE guild_settings (
  guild_id   TEXT        NOT NULL,
  key        TEXT        NOT NULL,
  value      JSONB       NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (guild_id, key)
);

CREATE TABLE persistent_messages (
  guild_id   TEXT        NOT NULL,
  key        TEXT        NOT NULL,
  channel_id TEXT        NOT NULL,
  message_id TEXT        NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (guild_id, key)
);

-- Tâches planifiées persistantes (panneau de statistiques toutes les 48 h, etc.).
CREATE TABLE scheduled_tasks (
  name        TEXT        PRIMARY KEY,
  last_run_at TIMESTAMPTZ,
  next_run_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE permission_settings (
  guild_id TEXT NOT NULL,
  command  TEXT NOT NULL,
  role_id  TEXT NOT NULL,
  PRIMARY KEY (guild_id, command, role_id)
);

CREATE TABLE booster_roles (
  guild_id   TEXT        NOT NULL,
  user_id    TEXT        NOT NULL,
  role_id    TEXT        NOT NULL UNIQUE,
  name       TEXT        NOT NULL,
  color      TEXT        NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (guild_id, user_id)
);

CREATE TABLE giveaways (
  id           BIGSERIAL   PRIMARY KEY,
  guild_id     TEXT        NOT NULL,
  channel_id   TEXT        NOT NULL,
  message_id   TEXT,
  host_id      TEXT        NOT NULL,
  prize        TEXT        NOT NULL,
  description  TEXT,
  winner_count INTEGER     NOT NULL CHECK (winner_count > 0),
  ends_at      TIMESTAMPTZ NOT NULL,
  status       TEXT        NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'ended', 'cancelled')),
  winners      TEXT[]      NOT NULL DEFAULT '{}',
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ended_at     TIMESTAMPTZ
);
CREATE INDEX giveaways_status_ends_idx ON giveaways (status, ends_at);
CREATE INDEX giveaways_guild_idx ON giveaways (guild_id, status);

CREATE TABLE giveaway_entries (
  giveaway_id BIGINT      NOT NULL REFERENCES giveaways (id) ON DELETE CASCADE,
  user_id     TEXT        NOT NULL,
  joined_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (giveaway_id, user_id)
);

CREATE TABLE ticket_panels (
  id            BIGSERIAL   PRIMARY KEY,
  guild_id      TEXT        NOT NULL,
  channel_id    TEXT,
  message_id    TEXT,
  title         TEXT        NOT NULL DEFAULT 'Support',
  description   TEXT        NOT NULL DEFAULT 'Sélectionnez une catégorie pour ouvrir un ticket.',
  footer        TEXT,
  image_url     TEXT,
  thumbnail_url TEXT,
  color         INTEGER     NOT NULL DEFAULT 16777215,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX ticket_panels_guild_idx ON ticket_panels (guild_id);

CREATE TABLE ticket_categories (
  id                    BIGSERIAL   PRIMARY KEY,
  panel_id              BIGINT      NOT NULL REFERENCES ticket_panels (id) ON DELETE CASCADE,
  name                  TEXT        NOT NULL,
  button_label          TEXT        NOT NULL,
  button_emoji          TEXT,
  button_style          TEXT        NOT NULL DEFAULT 'secondary',
  discord_category_id   TEXT,
  staff_role_ids        TEXT[]      NOT NULL DEFAULT '{}',
  welcome_title         TEXT,
  welcome_message       TEXT,
  channel_name_template TEXT        NOT NULL DEFAULT 'ticket-{user}',
  position              INTEGER     NOT NULL DEFAULT 0,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX ticket_categories_panel_idx ON ticket_categories (panel_id, position);

CREATE TABLE tickets (
  id          BIGSERIAL   PRIMARY KEY,
  guild_id    TEXT        NOT NULL,
  channel_id  TEXT        NOT NULL UNIQUE,
  owner_id    TEXT        NOT NULL,
  category_id BIGINT      REFERENCES ticket_categories (id) ON DELETE SET NULL,
  status      TEXT        NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed', 'deleted')),
  claimed_by  TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  closed_at   TIMESTAMPTZ,
  closed_by   TEXT
);
CREATE INDEX tickets_owner_idx ON tickets (guild_id, owner_id, status);
-- Un seul ticket ouvert par membre et par catégorie, garanti par la base même en cas de clics simultanés.
CREATE UNIQUE INDEX tickets_one_open_per_category_idx ON tickets (owner_id, category_id) WHERE status = 'open';

CREATE TABLE ticket_transcripts (
  id         BIGSERIAL   PRIMARY KEY,
  ticket_id  BIGINT      NOT NULL REFERENCES tickets (id) ON DELETE CASCADE,
  format     TEXT        NOT NULL CHECK (format IN ('html', 'txt')),
  content    TEXT        NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX ticket_transcripts_ticket_idx ON ticket_transcripts (ticket_id);

CREATE TABLE blacklist (
  guild_id   TEXT        NOT NULL,
  user_id    TEXT        NOT NULL,
  reason     TEXT,
  author_id  TEXT        NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (guild_id, user_id)
);

CREATE TABLE temp_voice_channels (
  channel_id       TEXT        PRIMARY KEY,
  guild_id         TEXT        NOT NULL,
  owner_id         TEXT        NOT NULL,
  panel_message_id TEXT,
  locked           BOOLEAN     NOT NULL DEFAULT FALSE,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX temp_voice_owner_idx ON temp_voice_channels (guild_id, owner_id);

CREATE TABLE temp_voice_access (
  channel_id TEXT NOT NULL REFERENCES temp_voice_channels (channel_id) ON DELETE CASCADE,
  user_id    TEXT NOT NULL,
  type       TEXT NOT NULL CHECK (type IN ('allow', 'ban')),
  PRIMARY KEY (channel_id, user_id)
);

CREATE TABLE antilinks_config (
  guild_id          TEXT        PRIMARY KEY,
  enabled           BOOLEAN     NOT NULL DEFAULT TRUE,
  whitelist_domains TEXT[]      NOT NULL DEFAULT '{}',
  whitelist_channels TEXT[]     NOT NULL DEFAULT '{}',
  whitelist_roles   TEXT[]      NOT NULL DEFAULT '{}',
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE locked_channels (
  channel_id         TEXT        PRIMARY KEY,
  guild_id           TEXT        NOT NULL,
  previous_overwrite JSONB,
  locked_by          TEXT        NOT NULL,
  locked_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE action_logs (
  id         BIGSERIAL   PRIMARY KEY,
  guild_id   TEXT        NOT NULL,
  action     TEXT        NOT NULL,
  author_id  TEXT,
  target_id  TEXT,
  reason     TEXT,
  metadata   JSONB       NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX action_logs_guild_created_idx ON action_logs (guild_id, created_at DESC);
CREATE INDEX action_logs_target_idx ON action_logs (guild_id, target_id);
