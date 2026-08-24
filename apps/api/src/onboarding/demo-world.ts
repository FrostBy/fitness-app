/**
 * The fake world a tour runs on. Everything here is inserted directly, because
 * the product has no API for it on purpose: a trainer cannot conjure a client
 * (only `acceptInvite` creates a link), and a client cannot conjure a trainer.
 * The tour itself then drives the REAL endpoints — this file only sets the stage.
 *
 * Every person created here carries `demoOwnerId`, which is the one and only
 * handle the wipe uses.
 */
import { createId } from '@paralleldrive/cuid2';
import type { OnboardingFlow } from '@fitness/shared';
import type { Database } from '../database/database.module';
import {
  availabilityRecurring,
  booking,
  bookingParticipant,
  cancelRequest,
  clientExerciseOverride,
  clientIntake,
  exercise,
  gym,
  measurement,
  sessionPlanItem,
  setFact,
  trainerClient,
  trainerSettings,
  user,
  type WorkSlot,
} from '../database/schema';
import { and, asc, isNull } from 'drizzle-orm';

type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];

/** Demo people get a reserved namespace and no `account` row — nobody can sign in as them. */
const DEMO_EMAIL_DOMAIN = 'demo.aquafit';

/** Weekday+hours (UTC, per the project-wide slot convention) → WorkSlot. */
function slot(weekday: number, startHour: number, endHour: number): WorkSlot {
  return { weekday, startMin: startHour * 60, endMin: endHour * 60 };
}

/** Today at `hour` UTC, shifted by `days`. */
function at(days: number, hour: number): Date {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + days);
  date.setUTCHours(hour, 0, 0, 0);
  return date;
}

function isoDaysAgo(days: number): string {
  return new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
}

async function createDemoUser(
  tx: Tx,
  ownerId: string,
  name: string,
  handle: string,
  role: 'trainer' | 'client',
): Promise<string> {
  const id = createId();
  await tx.insert(user).values({
    id,
    name,
    // Readable, because the client card shows it: `irina-x7k2@demo.aquafit`, not
    // a wall of cuid. The suffix keeps it unique across concurrent tours.
    email: `${handle}-${id.slice(-4)}@${DEMO_EMAIL_DOMAIN}`,
    role,
    demoOwnerId: ownerId,
  });
  return id;
}

/** Two global exercises to build demo plans on; the library seed must have run. */
async function pickExercises(tx: Tx): Promise<string[]> {
  const rows = await tx
    .select({ id: exercise.id })
    .from(exercise)
    .where(and(isNull(exercise.ownerTrainerId), isNull(exercise.overrideOfId)))
    .orderBy(asc(exercise.name))
    .limit(2);
  return rows.map((row) => row.id);
}

interface SessionSpec {
  trainerId: string;
  clientId: string;
  startsAt: Date;
  gymId?: string | null;
  exerciseIds: string[];
  /** Logged sets make the session count as done and feed the progress charts. */
  facts?: { weightKgX10: number; reps: number }[];
}

async function createSession(tx: Tx, spec: SessionSpec): Promise<string> {
  const [row] = await tx
    .insert(booking)
    .values({
      trainerId: spec.trainerId,
      gymId: spec.gymId ?? null,
      startsAt: spec.startsAt,
      endsAt: new Date(spec.startsAt.getTime() + 60 * 60_000),
    })
    .returning({ id: booking.id });
  // Deliberately left `booked` even for past sessions: the client's schedule only
  // lists `booked` participants, so marking attendance would hide the very session
  // the tour asks them to open. Everything that matters — tonnage, consistency,
  // last visit — is derived from the session being in the past, not from this flag.
  await tx.insert(bookingParticipant).values({ bookingId: row.id, clientId: spec.clientId });

  const items = await tx
    .insert(sessionPlanItem)
    .values(
      spec.exerciseIds.map((exerciseId, position) => ({
        bookingId: row.id,
        exerciseId,
        position,
        restSec: 90,
      })),
    )
    .returning({ id: sessionPlanItem.id });

  if (spec.facts) {
    await tx.insert(setFact).values(
      spec.facts.map((fact, setIndex) => ({
        planItemId: items[0].id,
        clientId: spec.clientId,
        setIndex,
        weightKg: fact.weightKgX10,
        reps: fact.reps,
      })),
    );
  }
  return row.id;
}

export async function provisionDemo(
  tx: Tx,
  ownerId: string,
  flow: OnboardingFlow,
): Promise<void> {
  const exercises = await pickExercises(tx);
  if (exercises.length < 2) return;
  if (flow === 'trainer') await provisionForTrainer(tx, ownerId, exercises);
  else await provisionForClient(tx, ownerId, exercises);
}

/**
 * Two demo clients, because one cannot be in two states at once:
 * — «новый» arrives unapproved, so the trainer walks the approve → book → plan →
 *   log results chain on a client whose history is legitimately empty;
 * — «опытный» carries a month of sessions, so the progress charts have something
 *   to draw, and a late cancel request so that screen isn't hypothetical either.
 */
async function provisionForTrainer(
  tx: Tx,
  trainerId: string,
  exercises: string[],
): Promise<void> {
  const rookieId = await createDemoUser(tx, trainerId, 'Артём Дубов', 'artem', 'client');
  const veteranId = await createDemoUser(tx, trainerId, 'Ольга Реброва', 'olga', 'client');

  await tx.insert(trainerClient).values([
    { trainerId, clientId: rookieId, status: 'new', goal: 'Набрать форму к отпуску' },
    {
      trainerId,
      clientId: veteranId,
      status: 'active',
      planPerWeek: 2,
      sessionDurationMin: 60,
      packTotal: 8,
      packRemaining: 3,
      goal: 'Укрепить спину',
    },
  ]);

  await tx.insert(clientIntake).values([
    {
      clientId: rookieId,
      goals: 'Набрать форму к отпуску',
      healthRestrictions: 'Колено — без осевой нагрузки',
      experienceLevel: 'beginner',
    },
    { clientId: veteranId, goals: 'Укрепить спину', experienceLevel: 'intermediate' },
  ]);

  // Availability is what makes the booking step work: without it the time
  // suggestions come back empty and the trainer sees a dead screen.
  // Every day, not just weekdays: the tour may start on a Sunday, and a client
  // with no slots left in the week makes the booking screen look broken.
  const everyDay = [0, 1, 2, 3, 4, 5, 6];
  await tx.insert(availabilityRecurring).values([
    ...everyDay.map((day) => ({ clientId: rookieId, ...slot(day, 8, 20) })),
    ...everyDay.map((day) => ({ clientId: veteranId, ...slot(day, 6, 18) })),
  ]);

  // A month of history for the veteran: weight climbs 50 → 57.5 kg.
  for (let week = 4; week >= 1; week -= 1) {
    const topKgX10 = 500 + (4 - week) * 25;
    await createSession(tx, {
      trainerId,
      clientId: veteranId,
      startsAt: at(-week * 7, 10),
      exerciseIds: exercises,
      facts: [
        { weightKgX10: topKgX10 - 50, reps: 12 },
        { weightKgX10: topKgX10, reps: 10 },
        { weightKgX10: topKgX10, reps: 8 },
      ],
    });
  }

  // Body composition for the same client — the progress screen has two halves,
  // and a screen that is half empty reads as broken.
  await tx.insert(measurement).values(
    [742, 738, 733, 729].map((valueX10, index) => ({
      clientId: veteranId,
      type: 'weight' as const,
      valueX10,
      measuredAt: isoDaysAgo((3 - index) * 7),
      enteredBy: trainerId,
    })),
  );

  // An upcoming session for the veteran carries the pending cancel request.
  const upcomingId = await createSession(tx, {
    trainerId,
    clientId: veteranId,
    startsAt: at(1, 10),
    exerciseIds: exercises,
  });
  await tx.insert(cancelRequest).values({
    bookingId: upcomingId,
    clientId: veteranId,
    trainerId,
    withinWindow: false,
  });
}

/**
 * The mirror image: one demo trainer who has already done the work, so the client
 * walks in on a live account instead of an empty one. Their own availability and
 * weight entries are real and survive the wipe — the trainer benefits from them
 * on day one. What we never do is write measurements FOR them: `entered_by` is
 * `set null`, so such a row would outlive the demo trainer and pollute real data.
 */
async function provisionForClient(
  tx: Tx,
  clientId: string,
  exercises: string[],
): Promise<void> {
  const trainerId = await createDemoUser(tx, clientId, 'Марк Ильин', 'mark', 'trainer');

  await tx.insert(trainerSettings).values({
    trainerId,
    // The cancel step is built on this number; it must not be the silent default.
    cancellationWindowHours: 12,
    defaultSessionDurationMin: 60,
    spec: 'Силовой тренинг · реабилитация',
    workTemplate: [0, 1, 2, 3, 4].map((day) => slot(day, 17, 21)),
  });
  const [demoGym] = await tx
    .insert(gym)
    .values({ trainerId, name: 'Зал «Аква»', address: 'Ленина, 12' })
    .returning({ id: gym.id });

  await tx.insert(trainerClient).values({
    trainerId,
    clientId,
    status: 'active',
    planPerWeek: 2,
    sessionDurationMin: 60,
    packTotal: 8,
    packRemaining: 5,
    goal: 'Общий тонус',
  });

  // Two past sessions so «последняя прошедшая» has a predecessor — that is what
  // makes the tonnage chart a line instead of a dot.
  await createSession(tx, {
    trainerId,
    clientId,
    startsAt: at(-7, 18),
    gymId: demoGym.id,
    exerciseIds: exercises,
    facts: [
      { weightKgX10: 400, reps: 12 },
      { weightKgX10: 450, reps: 10 },
    ],
  });
  await createSession(tx, {
    trainerId,
    clientId,
    startsAt: at(-3, 18),
    gymId: demoGym.id,
    exerciseIds: exercises,
    facts: [
      { weightKgX10: 450, reps: 12 },
      { weightKgX10: 500, reps: 10 },
    ],
  });

  await createSession(tx, {
    trainerId,
    clientId,
    startsAt: at(1, 18),
    gymId: demoGym.id,
    exerciseIds: exercises,
  });

  // The point of the plan step: the intake wasn't filled in for nothing.
  await tx.insert(clientExerciseOverride).values({
    trainerId,
    clientId,
    exerciseId: exercises[0],
    sets: 3,
    reps: 12,
    weightKg: 400,
    note: 'Колено: без глубокого приседа, работаем в половину амплитуды',
  });
}
