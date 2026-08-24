CREATE TABLE "availability_week_override" (
	"id" text PRIMARY KEY NOT NULL,
	"client_id" text NOT NULL,
	"week_start" date NOT NULL,
	"slots" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "availability_week_override_unique" UNIQUE("client_id","week_start")
);
--> statement-breakpoint
ALTER TABLE "availability_week_override" ADD CONSTRAINT "availability_week_override_client_id_user_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;