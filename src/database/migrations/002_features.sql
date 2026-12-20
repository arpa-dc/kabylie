-- Colonnes complémentaires pour les giveaways et les tickets.
ALTER TABLE giveaways ADD COLUMN announced BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE ticket_categories ADD COLUMN member_can_close BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE ticket_categories ADD COLUMN close_message TEXT;
