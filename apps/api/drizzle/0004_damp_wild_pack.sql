CREATE TABLE "availability_recurring" (
	"id" text PRIMARY KEY NOT NULL,
	"client_id" text NOT NULL,
	"weekday" integer NOT NULL,
	"start_min" integer NOT NULL,
	"end_min" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "cancel_request" (
	"id" text PRIMARY KEY NOT NULL,
	"booking_id" text NOT NULL,
	"client_id" text NOT NULL,
	"trainer_id" text NOT NULL,
	"within_window" boolean NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"resolved_at" timestamp
);
--> statement-breakpoint
CREATE TABLE "event" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"kind" text NOT NULL,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"read" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "availability_recurring" ADD CONSTRAINT "availability_recurring_client_id_user_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cancel_request" ADD CONSTRAINT "cancel_request_booking_id_booking_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."booking"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cancel_request" ADD CONSTRAINT "cancel_request_client_id_user_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cancel_request" ADD CONSTRAINT "cancel_request_trainer_id_user_id_fk" FOREIGN KEY ("trainer_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event" ADD CONSTRAINT "event_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "availability_recurring_client_idx" ON "availability_recurring" USING btree ("client_id");--> statement-breakpoint
CREATE INDEX "cancel_request_trainer_idx" ON "cancel_request" USING btree ("trainer_id","status");--> statement-breakpoint
CREATE INDEX "cancel_request_client_idx" ON "cancel_request" USING btree ("client_id");--> statement-breakpoint
CREATE INDEX "event_user_idx" ON "event" USING btree ("user_id","created_at");