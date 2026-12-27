CREATE TABLE "garden_journal_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"garden_id" uuid NOT NULL,
	"bed_id" uuid,
	"planting_id" uuid,
	"written_on" date NOT NULL,
	"note" text NOT NULL,
	"author_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "garden_journal_entries_note_len" CHECK (char_length("garden_journal_entries"."note") between 1 and 4000)
);
--> statement-breakpoint
CREATE TABLE "garden_journal_photos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"entry_id" uuid NOT NULL,
	"garden_id" uuid NOT NULL,
	"content_type" text NOT NULL,
	"byte_size" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "journal_photo_blobs" (
	"photo_id" uuid PRIMARY KEY NOT NULL,
	"data" "bytea" NOT NULL
);
--> statement-breakpoint
CREATE TABLE "journal_photo_deletions" (
	"photo_id" uuid PRIMARY KEY NOT NULL,
	"garden_id" uuid NOT NULL,
	"deleted_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "garden_journal_entries" ADD CONSTRAINT "garden_journal_entries_garden_id_gardens_id_fk" FOREIGN KEY ("garden_id") REFERENCES "public"."gardens"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "garden_journal_entries" ADD CONSTRAINT "garden_journal_entries_bed_id_garden_beds_id_fk" FOREIGN KEY ("bed_id") REFERENCES "public"."garden_beds"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "garden_journal_entries" ADD CONSTRAINT "garden_journal_entries_planting_id_garden_plantings_id_fk" FOREIGN KEY ("planting_id") REFERENCES "public"."garden_plantings"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "garden_journal_entries" ADD CONSTRAINT "garden_journal_entries_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "garden_journal_photos" ADD CONSTRAINT "garden_journal_photos_entry_id_garden_journal_entries_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."garden_journal_entries"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "garden_journal_photos" ADD CONSTRAINT "garden_journal_photos_garden_id_gardens_id_fk" FOREIGN KEY ("garden_id") REFERENCES "public"."gardens"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journal_photo_blobs" ADD CONSTRAINT "journal_photo_blobs_photo_id_garden_journal_photos_id_fk" FOREIGN KEY ("photo_id") REFERENCES "public"."garden_journal_photos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "garden_journal_entries_garden_day_idx" ON "garden_journal_entries" USING btree ("garden_id","written_on");--> statement-breakpoint
CREATE INDEX "garden_journal_photos_entry_id_idx" ON "garden_journal_photos" USING btree ("entry_id");--> statement-breakpoint
-- Every photo row deleted, by a request or by a cascade from its entry, property,
-- or owner's account, leaves its id for the API to delete from the photo store
-- (ADR 0063). The trigger is not in the Drizzle schema, which has no triggers.
CREATE FUNCTION journal_photo_deleted() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO journal_photo_deletions (photo_id, garden_id) VALUES (OLD.id, OLD.garden_id)
  ON CONFLICT (photo_id) DO NOTHING;
  RETURN OLD;
END;
$$;--> statement-breakpoint
CREATE TRIGGER garden_journal_photos_deleted AFTER DELETE ON garden_journal_photos
FOR EACH ROW EXECUTE FUNCTION journal_photo_deleted();
