ALTER TABLE "garden_care_events" ADD COLUMN "done_by" uuid;--> statement-breakpoint
ALTER TABLE "garden_scout_events" ADD COLUMN "done_by" uuid;--> statement-breakpoint
ALTER TABLE "garden_beds" ADD COLUMN "assignee_id" uuid;--> statement-breakpoint
ALTER TABLE "garden_care_events" ADD CONSTRAINT "garden_care_events_done_by_users_id_fk" FOREIGN KEY ("done_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "garden_scout_events" ADD CONSTRAINT "garden_scout_events_done_by_users_id_fk" FOREIGN KEY ("done_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "garden_beds" ADD CONSTRAINT "garden_beds_assignee_id_users_id_fk" FOREIGN KEY ("assignee_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;