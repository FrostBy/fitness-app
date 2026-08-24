ALTER TABLE "exercise" ADD COLUMN "name_i18n" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "exercise" ADD COLUMN "category" text;--> statement-breakpoint
ALTER TABLE "exercise" ADD COLUMN "muscle_group" text;--> statement-breakpoint
ALTER TABLE "exercise" ADD COLUMN "measure" text DEFAULT 'reps' NOT NULL;--> statement-breakpoint
ALTER TABLE "exercise" ADD COLUMN "instructions_i18n" jsonb DEFAULT '{}'::jsonb NOT NULL;