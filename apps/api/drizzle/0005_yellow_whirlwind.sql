CREATE TABLE "exercise" (
	"id" text PRIMARY KEY NOT NULL,
	"source_id" text,
	"owner_trainer_id" text,
	"name" text NOT NULL,
	"body_part" text,
	"equipment" text,
	"target" text,
	"secondary_muscles" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"instructions" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"image_url" text,
	"gif_url" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "exercise_source_id_unique" UNIQUE("source_id")
);
--> statement-breakpoint
CREATE TABLE "session_plan_item" (
	"id" text PRIMARY KEY NOT NULL,
	"booking_id" text NOT NULL,
	"exercise_id" text NOT NULL,
	"position" integer NOT NULL,
	"sets" integer DEFAULT 3 NOT NULL,
	"reps" integer DEFAULT 12 NOT NULL,
	"weight_kg_x10" integer,
	"rest_sec" integer DEFAULT 90 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "set_fact" (
	"id" text PRIMARY KEY NOT NULL,
	"plan_item_id" text NOT NULL,
	"client_id" text NOT NULL,
	"set_index" integer NOT NULL,
	"weight_kg_x10" integer,
	"reps" integer,
	CONSTRAINT "set_fact_unique" UNIQUE("plan_item_id","client_id","set_index")
);
--> statement-breakpoint
ALTER TABLE "exercise" ADD CONSTRAINT "exercise_owner_trainer_id_user_id_fk" FOREIGN KEY ("owner_trainer_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session_plan_item" ADD CONSTRAINT "session_plan_item_booking_id_booking_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."booking"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session_plan_item" ADD CONSTRAINT "session_plan_item_exercise_id_exercise_id_fk" FOREIGN KEY ("exercise_id") REFERENCES "public"."exercise"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "set_fact" ADD CONSTRAINT "set_fact_plan_item_id_session_plan_item_id_fk" FOREIGN KEY ("plan_item_id") REFERENCES "public"."session_plan_item"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "set_fact" ADD CONSTRAINT "set_fact_client_id_user_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "exercise_owner_idx" ON "exercise" USING btree ("owner_trainer_id");--> statement-breakpoint
CREATE INDEX "exercise_body_part_idx" ON "exercise" USING btree ("body_part");--> statement-breakpoint
CREATE INDEX "session_plan_item_booking_idx" ON "session_plan_item" USING btree ("booking_id","position");--> statement-breakpoint
CREATE INDEX "set_fact_plan_item_idx" ON "set_fact" USING btree ("plan_item_id","client_id");