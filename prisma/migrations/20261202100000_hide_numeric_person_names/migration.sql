-- Focal person names may no longer contain digits. Any already saved (for
-- example a run of numbers typed into the field) are deactivated so they stop
-- being suggested; activities that name them keep the link.
UPDATE "people"
SET "isActive" = false
WHERE "isActive" = true
  AND "fullName" ~ '[0-9]';
