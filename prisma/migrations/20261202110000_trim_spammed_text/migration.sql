-- Free text now refuses spam: no character other than a digit repeated more
-- than 3 times in a row, and no unbroken number longer than 7 digits in a
-- performance indicator (11 elsewhere). Bring already-saved text in line,
-- e.g. "schools 1000000000000000000" becomes "schools 1000000".

-- Performance indicator: digit runs to 7, repeated characters to 3.
UPDATE "activities"
SET "performanceIndicator" = regexp_replace(
      regexp_replace("performanceIndicator", '([0-9]{7})[0-9]+', '\1', 'g'),
      '([^0-9])\1{3,}', '\1\1\1', 'g')
WHERE "performanceIndicator" ~ '[0-9]{8}' OR "performanceIndicator" ~ '([^0-9])\1{3}';

-- Other activity text: digit runs to 11, repeated characters to 3.
UPDATE "activities"
SET "title" = regexp_replace(regexp_replace("title", '([0-9]{11})[0-9]+', '\1', 'g'), '([^0-9])\1{3,}', '\1\1\1', 'g')
WHERE "title" ~ '[0-9]{12}' OR "title" ~ '([^0-9])\1{3}';

UPDATE "activities"
SET "sourceOfFundOther" = regexp_replace(regexp_replace("sourceOfFundOther", '([0-9]{11})[0-9]+', '\1', 'g'), '([^0-9])\1{3,}', '\1\1\1', 'g')
WHERE "sourceOfFundOther" ~ '[0-9]{12}' OR "sourceOfFundOther" ~ '([^0-9])\1{3}';

UPDATE "activities"
SET "reasonForDropping" = regexp_replace(regexp_replace("reasonForDropping", '([0-9]{11})[0-9]+', '\1', 'g'), '([^0-9])\1{3,}', '\1\1\1', 'g')
WHERE "reasonForDropping" ~ '[0-9]{12}' OR "reasonForDropping" ~ '([^0-9])\1{3}';

UPDATE "activities"
SET "physicalNotablePractice" = regexp_replace(regexp_replace("physicalNotablePractice", '([0-9]{11})[0-9]+', '\1', 'g'), '([^0-9])\1{3,}', '\1\1\1', 'g')
WHERE "physicalNotablePractice" ~ '[0-9]{12}' OR "physicalNotablePractice" ~ '([^0-9])\1{3}';

UPDATE "activities"
SET "physicalJustification" = regexp_replace(regexp_replace("physicalJustification", '([0-9]{11})[0-9]+', '\1', 'g'), '([^0-9])\1{3,}', '\1\1\1', 'g')
WHERE "physicalJustification" ~ '[0-9]{12}' OR "physicalJustification" ~ '([^0-9])\1{3}';

UPDATE "activities"
SET "financialNotablePractice" = regexp_replace(regexp_replace("financialNotablePractice", '([0-9]{11})[0-9]+', '\1', 'g'), '([^0-9])\1{3,}', '\1\1\1', 'g')
WHERE "financialNotablePractice" ~ '[0-9]{12}' OR "financialNotablePractice" ~ '([^0-9])\1{3}';

UPDATE "activities"
SET "financialJustification" = regexp_replace(regexp_replace("financialJustification", '([0-9]{11})[0-9]+', '\1', 'g'), '([^0-9])\1{3,}', '\1\1\1', 'g')
WHERE "financialJustification" ~ '[0-9]{12}' OR "financialJustification" ~ '([^0-9])\1{3}';

UPDATE "reschedule_records"
SET "reasonForPostponement" = regexp_replace(regexp_replace("reasonForPostponement", '([0-9]{11})[0-9]+', '\1', 'g'), '([^0-9])\1{3,}', '\1\1\1', 'g')
WHERE "reasonForPostponement" ~ '[0-9]{12}' OR "reasonForPostponement" ~ '([^0-9])\1{3}';
