CREATE TABLE "garden_frost_covers" (
	"bed_id" uuid NOT NULL,
	"covered_on" date NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "garden_frost_covers_bed_id_covered_on_pk" PRIMARY KEY("bed_id","covered_on")
);
--> statement-breakpoint
ALTER TABLE "garden_frost_covers" ADD CONSTRAINT "garden_frost_covers_bed_id_garden_beds_id_fk" FOREIGN KEY ("bed_id") REFERENCES "public"."garden_beds"("id") ON DELETE cascade ON UPDATE no action;