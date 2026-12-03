CREATE TABLE "garden_pest_sightings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"garden_id" uuid NOT NULL,
	"bed_id" uuid NOT NULL,
	"planting_id" uuid,
	"catalog_pest_id" text,
	"garden_pest_id" uuid,
	"seen_on" date NOT NULL,
	"severity" text NOT NULL,
	"note" text,
	"recorded_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "garden_pest_sightings_one_pest" CHECK (num_nonnulls("garden_pest_sightings"."catalog_pest_id", "garden_pest_sightings"."garden_pest_id") = 1),
	CONSTRAINT "garden_pest_sightings_severity" CHECK ("garden_pest_sightings"."severity" in ('few', 'spreading', 'damaging'))
);
--> statement-breakpoint
CREATE TABLE "garden_pests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"garden_id" uuid NOT NULL,
	"name" text NOT NULL,
	"crops" text[] NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "garden_pest_sightings" ADD CONSTRAINT "garden_pest_sightings_garden_id_gardens_id_fk" FOREIGN KEY ("garden_id") REFERENCES "public"."gardens"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "garden_pest_sightings" ADD CONSTRAINT "garden_pest_sightings_bed_id_garden_beds_id_fk" FOREIGN KEY ("bed_id") REFERENCES "public"."garden_beds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "garden_pest_sightings" ADD CONSTRAINT "garden_pest_sightings_planting_id_garden_plantings_id_fk" FOREIGN KEY ("planting_id") REFERENCES "public"."garden_plantings"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "garden_pest_sightings" ADD CONSTRAINT "garden_pest_sightings_garden_pest_id_garden_pests_id_fk" FOREIGN KEY ("garden_pest_id") REFERENCES "public"."garden_pests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "garden_pest_sightings" ADD CONSTRAINT "garden_pest_sightings_recorded_by_users_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "garden_pests" ADD CONSTRAINT "garden_pests_garden_id_gardens_id_fk" FOREIGN KEY ("garden_id") REFERENCES "public"."gardens"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "garden_pests" ADD CONSTRAINT "garden_pests_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "garden_pest_sightings_garden_id_idx" ON "garden_pest_sightings" USING btree ("garden_id");--> statement-breakpoint
CREATE INDEX "garden_pest_sightings_bed_id_idx" ON "garden_pest_sightings" USING btree ("bed_id");--> statement-breakpoint
CREATE INDEX "garden_pest_sightings_garden_pest_id_idx" ON "garden_pest_sightings" USING btree ("garden_pest_id");--> statement-breakpoint
CREATE UNIQUE INDEX "garden_pests_name_uidx" ON "garden_pests" USING btree ("garden_id",lower("name"));