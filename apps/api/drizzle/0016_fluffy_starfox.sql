CREATE TABLE "onboarding_run" (
	"user_id" text NOT NULL,
	"flow" text NOT NULL,
	"step" text,
	"started_at" timestamp,
	"finished_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "onboarding_run_user_id_flow_pk" PRIMARY KEY("user_id","flow")
);
--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "demo_owner_id" text;--> statement-breakpoint
ALTER TABLE "onboarding_run" ADD CONSTRAINT "onboarding_run_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user" ADD CONSTRAINT "user_demo_owner_id_user_id_fk" FOREIGN KEY ("demo_owner_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "user_demo_owner_idx" ON "user" USING btree ("demo_owner_id");