-- Reason a platform is still unfinished (nullable, added after the first release).
--
-- Databases that already had this column are baselined at version 2 by both
-- clients, so this ALTER never runs twice against the same database.

ALTER TABLE platforms ADD COLUMN blocker TEXT;
