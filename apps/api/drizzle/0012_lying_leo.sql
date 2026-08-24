DROP INDEX "measurement_client_idx";--> statement-breakpoint
ALTER TABLE "measurement" ADD COLUMN "type" text DEFAULT 'weight' NOT NULL;--> statement-breakpoint
ALTER TABLE "measurement" ADD COLUMN "source" text DEFAULT 'manual' NOT NULL;--> statement-breakpoint
ALTER TABLE "measurement" ADD COLUMN "entered_by" text;--> statement-breakpoint
ALTER TABLE "measurement" ADD CONSTRAINT "measurement_entered_by_user_id_fk" FOREIGN KEY ("entered_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "measurement_client_idx" ON "measurement" USING btree ("client_id","type","measured_at");