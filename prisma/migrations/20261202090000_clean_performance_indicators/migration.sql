-- A performance indicator names what is measured ("No. of school heads
-- trained"). Values with no letters at all (e.g. a run of digits typed into
-- the field) carry no meaning and break the layout; clear them. Long values
-- are cut to the new 150-character limit enforced by the form.
UPDATE "activities"
SET "performanceIndicator" = NULL
WHERE "performanceIndicator" IS NOT NULL
  AND "performanceIndicator" !~ '[[:alpha:]]';

UPDATE "activities"
SET "performanceIndicator" = LEFT("performanceIndicator", 150)
WHERE LENGTH("performanceIndicator") > 150;
