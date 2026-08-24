ALTER TABLE "client_exercise_override" DROP CONSTRAINT "client_exercise_override_unique";--> statement-breakpoint
ALTER TABLE "client_exercise_override" ADD COLUMN "trainer_id" text;--> statement-breakpoint
-- Backfill: attribute each adaptation to the trainer of the most recent booking
-- whose plan contains this exercise with this client as a participant.
UPDATE "client_exercise_override" ceo SET "trainer_id" = sub.trainer_id FROM (
  SELECT DISTINCT ON (c.id) c.id, b.trainer_id
  FROM "client_exercise_override" c
  JOIN "session_plan_item" spi ON spi.exercise_id = c.exercise_id
  JOIN "booking" b ON b.id = spi.booking_id
  JOIN "booking_participant" bp ON bp.booking_id = b.id AND bp.client_id = c.client_id
  ORDER BY c.id, b.starts_at DESC
) sub WHERE sub.id = ceo.id;--> statement-breakpoint
-- Fallback: a client linked to exactly one trainer gets that trainer.
UPDATE "client_exercise_override" ceo SET "trainer_id" = tc.trainer_id
FROM "trainer_client" tc
WHERE ceo."trainer_id" IS NULL AND tc.client_id = ceo.client_id
  AND (SELECT count(*) FROM "trainer_client" t2 WHERE t2.client_id = ceo.client_id) = 1;--> statement-breakpoint
-- Unattributable rows can't be scoped safely — drop them (dev data only).
DELETE FROM "client_exercise_override" WHERE "trainer_id" IS NULL;--> statement-breakpoint
ALTER TABLE "client_exercise_override" ALTER COLUMN "trainer_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "client_exercise_override" ADD CONSTRAINT "client_exercise_override_trainer_id_user_id_fk" FOREIGN KEY ("trainer_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_exercise_override" ADD CONSTRAINT "client_exercise_override_unique" UNIQUE("trainer_id","client_id","exercise_id");
