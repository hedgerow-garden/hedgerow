CREATE TABLE "garden_varieties" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"garden_id" uuid NOT NULL,
	"plant_id" uuid NOT NULL,
	"name" text NOT NULL,
	"name_normalized" text NOT NULL,
	"note" text,
	"days_to_maturity" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "garden_varieties_name_len" CHECK (char_length("garden_varieties"."name") BETWEEN 1 AND 80),
	CONSTRAINT "garden_varieties_note_len" CHECK (char_length("garden_varieties"."note") <= 500),
	CONSTRAINT "garden_varieties_days" CHECK ("garden_varieties"."days_to_maturity" BETWEEN 1 AND 730)
);
--> statement-breakpoint
ALTER TABLE "garden_plantings" ADD COLUMN "variety_id" uuid;--> statement-breakpoint
ALTER TABLE "garden_seed_packets" ADD COLUMN "variety_id" uuid;--> statement-breakpoint
ALTER TABLE "garden_varieties" ADD CONSTRAINT "garden_varieties_garden_id_gardens_id_fk" FOREIGN KEY ("garden_id") REFERENCES "public"."gardens"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "garden_varieties" ADD CONSTRAINT "garden_varieties_plant_id_plants_id_fk" FOREIGN KEY ("plant_id") REFERENCES "public"."plants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "garden_varieties_garden_plant_name_uidx" ON "garden_varieties" USING btree ("garden_id","plant_id","name_normalized");--> statement-breakpoint
CREATE INDEX "garden_varieties_plant_id_idx" ON "garden_varieties" USING btree ("plant_id");--> statement-breakpoint
ALTER TABLE "garden_plantings" ADD CONSTRAINT "garden_plantings_variety_id_garden_varieties_id_fk" FOREIGN KEY ("variety_id") REFERENCES "public"."garden_varieties"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "garden_seed_packets" ADD CONSTRAINT "garden_seed_packets_variety_id_garden_varieties_id_fk" FOREIGN KEY ("variety_id") REFERENCES "public"."garden_varieties"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "garden_plantings_variety_id_idx" ON "garden_plantings" USING btree ("variety_id");--> statement-breakpoint
CREATE INDEX "garden_seed_packets_variety_id_idx" ON "garden_seed_packets" USING btree ("variety_id");