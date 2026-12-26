ALTER TABLE "users" ADD COLUMN "time_zone" text;--> statement-breakpoint
-- An IANA name such as America/Argentina/ComodRivadavia is under 40 characters.
ALTER TABLE "users" ADD CONSTRAINT "users_time_zone_length" CHECK (char_length("users"."time_zone") <= 64);
