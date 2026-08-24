CREATE TABLE "measurement" (
	"id" text PRIMARY KEY NOT NULL,
	"client_id" text NOT NULL,
	"weight_kg_x10" integer NOT NULL,
	"measured_at" date NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "trainer_client" ALTER COLUMN "status" SET DEFAULT 'new';--> statement-breakpoint
ALTER TABLE "trainer_client" ADD COLUMN "plan_per_week" integer DEFAULT 2 NOT NULL;--> statement-breakpoint
ALTER TABLE "trainer_client" ADD COLUMN "session_duration_min" integer DEFAULT 60 NOT NULL;--> statement-breakpoint
ALTER TABLE "trainer_client" ADD COLUMN "pack_remaining" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "trainer_client" ADD COLUMN "goal" text;--> statement-breakpoint
ALTER TABLE "measurement" ADD CONSTRAINT "measurement_client_id_user_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "measurement_client_idx" ON "measurement" USING btree ("client_id","measured_at");