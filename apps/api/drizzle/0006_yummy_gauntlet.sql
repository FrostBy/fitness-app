CREATE TABLE "client_exercise_override" (
	"id" text PRIMARY KEY NOT NULL,
	"client_id" text NOT NULL,
	"exercise_id" text NOT NULL,
	"sets" integer NOT NULL,
	"reps" integer NOT NULL,
	"weight_kg_x10" integer,
	"note" text,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "client_exercise_override_unique" UNIQUE("client_id","exercise_id")
);
--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN "group_comment" text;--> statement-breakpoint
ALTER TABLE "exercise" ADD COLUMN "base_sets" integer DEFAULT 3 NOT NULL;--> statement-breakpoint
ALTER TABLE "exercise" ADD COLUMN "base_reps" integer DEFAULT 12 NOT NULL;--> statement-breakpoint
ALTER TABLE "exercise" ADD COLUMN "base_weight_kg_x10" integer;--> statement-breakpoint
ALTER TABLE "client_exercise_override" ADD CONSTRAINT "client_exercise_override_client_id_user_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_exercise_override" ADD CONSTRAINT "client_exercise_override_exercise_id_exercise_id_fk" FOREIGN KEY ("exercise_id") REFERENCES "public"."exercise"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session_plan_item" DROP COLUMN "sets";--> statement-breakpoint
ALTER TABLE "session_plan_item" DROP COLUMN "reps";--> statement-breakpoint
ALTER TABLE "session_plan_item" DROP COLUMN "weight_kg_x10";