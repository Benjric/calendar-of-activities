-- Booking no longer asks for the activity type (L&D / Non-L&D), so new
-- activities have none. Existing rows keep the type they were booked with.
ALTER TABLE "activities" ALTER COLUMN "type" DROP NOT NULL;
