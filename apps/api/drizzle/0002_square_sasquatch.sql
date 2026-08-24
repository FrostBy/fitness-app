CREATE TABLE "booking" (
	"id" text PRIMARY KEY NOT NULL,
	"trainer_id" text NOT NULL,
	"gym_id" text,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"status" text DEFAULT 'scheduled' NOT NULL,
	"draft" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "booking_participant" (
	"id" text PRIMARY KEY NOT NULL,
	"booking_id" text NOT NULL,
	"client_id" text NOT NULL,
	"status" text DEFAULT 'booked' NOT NULL,
	"canceled_at" timestamp,
	CONSTRAINT "booking_participant_pair_unique" UNIQUE("booking_id","client_id")
);
--> statement-breakpoint
CREATE TABLE "gym" (
	"id" text PRIMARY KEY NOT NULL,
	"trainer_id" text NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "trainer_week_override" (
	"id" text PRIMARY KEY NOT NULL,
	"trainer_id" text NOT NULL,
	"week_start" date NOT NULL,
	"slots" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "trainer_week_override_unique" UNIQUE("trainer_id","week_start")
);
--> statement-breakpoint
ALTER TABLE "trainer_settings" ADD COLUMN "work_template" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "booking" ADD CONSTRAINT "booking_trainer_id_user_id_fk" FOREIGN KEY ("trainer_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking" ADD CONSTRAINT "booking_gym_id_gym_id_fk" FOREIGN KEY ("gym_id") REFERENCES "public"."gym"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_participant" ADD CONSTRAINT "booking_participant_booking_id_booking_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."booking"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_participant" ADD CONSTRAINT "booking_participant_client_id_user_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gym" ADD CONSTRAINT "gym_trainer_id_user_id_fk" FOREIGN KEY ("trainer_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trainer_week_override" ADD CONSTRAINT "trainer_week_override_trainer_id_user_id_fk" FOREIGN KEY ("trainer_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "booking_trainer_starts_idx" ON "booking" USING btree ("trainer_id","starts_at");--> statement-breakpoint
CREATE INDEX "booking_participant_client_idx" ON "booking_participant" USING btree ("client_id");--> statement-breakpoint
CREATE INDEX "gym_trainer_id_idx" ON "gym" USING btree ("trainer_id");