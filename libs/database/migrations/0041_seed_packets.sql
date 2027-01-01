CREATE TABLE "garden_seed_packets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"garden_id" uuid NOT NULL,
	"plant_id" uuid NOT NULL,
	"packed_for_year" integer,
	"grams" real,
	"seeds" integer,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "garden_seed_packets_amounts" CHECK ("garden_seed_packets"."grams" >= 0 AND "garden_seed_packets"."seeds" >= 0 AND "garden_seed_packets"."packed_for_year" BETWEEN 1900 AND 2500),
	CONSTRAINT "garden_seed_packets_note_len" CHECK (char_length("garden_seed_packets"."note") <= 500)
);
--> statement-breakpoint
ALTER TABLE "garden_seed_packets" ADD CONSTRAINT "garden_seed_packets_garden_id_gardens_id_fk" FOREIGN KEY ("garden_id") REFERENCES "public"."gardens"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "garden_seed_packets" ADD CONSTRAINT "garden_seed_packets_plant_id_plants_id_fk" FOREIGN KEY ("plant_id") REFERENCES "public"."plants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "garden_seed_packets_garden_id_idx" ON "garden_seed_packets" USING btree ("garden_id");