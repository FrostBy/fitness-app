/**
 * Demo seed: a complete world for manual testing of EVERY trainer and client flow.
 * Idempotent — wipes all *@seed.aquafit users (cascade) and rebuilds from scratch.
 * Requires the exercise library seed (`pnpm db:seed`) to have run at least once.
 *
 * Run: pnpm --filter @fitness/api db:seed:demo
 */
import { resolve } from 'node:path';
import { config } from 'dotenv';
import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { and, asc, eq, isNull, like, sql } from 'drizzle-orm';
import { validateEnv } from '../config/env';
import { createAuth } from '../auth/auth';
import * as schema from './schema';
import {
  availabilityRecurring,
  booking,
  bookingParticipant,
  cancelRequest,
  clientExerciseOverride,
  clientIntake,
  event,
  exercise,
  gym,
  invite,
  measurement,
  sessionPlanItem,
  setFact,
  trainerClient,
  trainerNote,
  trainerSettings,
  user,
  type WorkSlot,
} from './schema';

config({ path: resolve(__dirname, '../../../../.env') });

const env = validateEnv(process.env as Record<string, unknown>);
const pool = new Pool({ connectionString: env.DATABASE_URL });
const db = drizzle(pool, { schema });
const auth = createAuth(db, env);

// --- time helpers (bookings are absolute instants in the machine's local time;
// --- slots are stored in UTC per the API convention) ---

const LOCAL_OFFSET_MIN = -new Date().getTimezoneOffset();

/** Local wall-clock weekday+hours → UTC WorkSlot (handles day wrap). */
function utcSlot(weekday: number, startHour: number, endHour: number): WorkSlot {
  let startMin = startHour * 60 - LOCAL_OFFSET_MIN;
  let endMin = endHour * 60 - LOCAL_OFFSET_MIN;
  let day = weekday;
  if (startMin < 0) {
    day = (weekday + 6) % 7;
    startMin += 1440;
    endMin += 1440;
  }
  return { weekday: day, startMin, endMin };
}

/** Local date at `daysFromToday`, `hour:minute` local wall-clock. */
function at(daysFromToday: number, hour: number, minute = 0): Date {
  const date = new Date();
  date.setDate(date.getDate() + daysFromToday);
  date.setHours(hour, minute, 0, 0);
  return date;
}

/** Monday of the local week `weeksAgo` weeks back. */
function mondayWeeksAgo(weeksAgo: number): Date {
  const now = new Date();
  const monday = new Date(now);
  monday.setDate(now.getDate() - ((now.getDay() + 6) % 7) - weeksAgo * 7);
  monday.setHours(0, 0, 0, 0);
  return monday;
}

function isoDaysAgo(days: number): string {
  const date = new Date(Date.now() - days * 86_400_000);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

// --- account roster ---

interface Account {
  key: string;
  email: string;
  password: string;
  name: string;
  role: 'trainer' | 'client';
  note: string;
}

const ACCOUNTS: Account[] = [
  { key: 'coach', email: 'coach@seed.aquafit', password: 'trainer1234', name: 'Дмитрий Коваль', role: 'trainer', note: 'main trainer — full workspace' },
  { key: 'coach2', email: 'coach2@seed.aquafit', password: 'trainer1234', name: 'Алина Соколова', role: 'trainer', note: 'second trainer — shares Иван with coach' },
  { key: 'both', email: 'both@seed.aquafit', password: 'trainer1234', name: 'Сергей Ланцов', role: 'trainer', note: "dual role: trains Даша, trains WITH Дмитрий (role 'both')" },
  { key: 'client', email: 'client@seed.aquafit', password: 'client1234', name: 'Иван Морозов', role: 'client', note: 'main client — history, progress, two trainers' },
  { key: 'newbie', email: 'newbie@seed.aquafit', password: 'client1234', name: 'Пётр Новиков', role: 'client', note: 'status NEW — waiting for approval wizard' },
  { key: 'noavail', email: 'noavail@seed.aquafit', password: 'client1234', name: 'Мария Ветрова', role: 'client', note: 'active, NO availability marked' },
  { key: 'lowpack', email: 'lowpack@seed.aquafit', password: 'client1234', name: 'Олег Козлов', role: 'client', note: 'pack 2 of 8 — "last sessions" warnings' },
  { key: 'ended', email: 'ended@seed.aquafit', password: 'client1234', name: 'Тамара Юдина', role: 'client', note: 'pack 0 — ended, «Продлить» flow' },
  { key: 'group2', email: 'group2@seed.aquafit', password: 'client1234', name: 'Света Волкова', role: 'client', note: 'split partner + pending cancel request' },
  { key: 'group3', email: 'group3@seed.aquafit', password: 'client1234', name: 'Даша Ермолова', role: 'client', note: "group member, also client of Сергей (both)" },
];

async function main(): Promise<void> {
  // 1. Wipe previous seed users (FK cascade removes everything they own).
  const wiped = await db.delete(user).where(like(user.email, '%@seed.aquafit')).returning({ id: user.id });
  console.log(`wiped ${wiped.length} previous seed users`);

  // 2. Global library must exist (plans reference it).
  const globals = await db
    .select({ id: exercise.id, name: exercise.name })
    .from(exercise)
    .where(and(isNull(exercise.ownerTrainerId), isNull(exercise.overrideOfId)))
    .orderBy(asc(exercise.name))
    .limit(4);
  if (globals.length < 2) {
    console.error('Exercise library is empty — run `pnpm --filter @fitness/api db:seed` first.');
    process.exit(1);
  }
  const [ex1, ex2] = globals;

  // 3. Accounts via the real Better Auth signup (passwords work for manual login).
  const ids = new Map<string, string>();
  for (const account of ACCOUNTS) {
    const result = await auth.api.signUpEmail({
      body: { email: account.email, password: account.password, name: account.name, role: account.role },
    });
    ids.set(account.key, result.user.id);
  }
  const id = (key: string): string => ids.get(key)!;
  // Сергей is a trainer with his own coach → dual role.
  await db.update(user).set({ role: 'both' }).where(eq(user.id, id('both')));

  console.log('accounts created');
  await seedWorld(id, ex1.id, ex2.id);

  console.log('\n=== Demo accounts (password: trainer1234 / client1234) ===');
  for (const account of ACCOUNTS) {
    console.log(`${account.email.padEnd(26)} ${account.name.padEnd(16)} — ${account.note}`);
  }
  console.log('\nNOTE: previous demo sessions were wiped — log in again in the browser.');
  await pool.end();
}

async function seedWorld(id: (key: string) => string, ex1: string, ex2: string): Promise<void> {
  // --- trainer settings + gyms + work hours (Mon-Sat 09:00-21:00 local) ---
  const workWeek: WorkSlot[] = [0, 1, 2, 3, 4, 5].map((d) => utcSlot(d, 9, 21));
  await db.insert(trainerSettings).values([
    { trainerId: id('coach'), cancellationWindowHours: 12, defaultSessionDurationMin: 60, spec: 'Силовой тренинг · реабилитация', workTemplate: workWeek },
    { trainerId: id('coach2'), cancellationWindowHours: 24, defaultSessionDurationMin: 90, spec: 'Бокс · выносливость', workTemplate: workWeek },
    { trainerId: id('both'), cancellationWindowHours: 12, defaultSessionDurationMin: 60, spec: 'Кроссфит', workTemplate: workWeek },
  ]);
  const [gymAqua] = await db.insert(gym).values({ trainerId: id('coach'), name: 'Зал «Аква»', address: 'Ленина, 12' }).returning({ id: gym.id });
  const [gymFit] = await db.insert(gym).values({ trainerId: id('coach'), name: 'FitHouse', address: 'Парковая, 3' }).returning({ id: gym.id });
  const [gymBox] = await db.insert(gym).values({ trainerId: id('coach2'), name: 'Ринг', address: 'Спортивная, 1' }).returning({ id: gym.id });

  // --- links (every client state) ---
  await db.insert(trainerClient).values([
    { trainerId: id('coach'), clientId: id('client'), status: 'active', planPerWeek: 2, sessionDurationMin: 60, packTotal: 12, packRemaining: 8, goal: 'Похудеть к лету и укрепить спину' },
    { trainerId: id('coach'), clientId: id('newbie'), status: 'new', goal: 'Набрать форму' },
    { trainerId: id('coach'), clientId: id('noavail'), status: 'active', planPerWeek: 2, sessionDurationMin: 60, packTotal: 8, packRemaining: 8, goal: 'Общий тонус' },
    { trainerId: id('coach'), clientId: id('lowpack'), status: 'active', planPerWeek: 2, sessionDurationMin: 60, packTotal: 8, packRemaining: 2, goal: 'Выносливость' },
    { trainerId: id('coach'), clientId: id('ended'), status: 'ended', planPerWeek: 2, sessionDurationMin: 60, packTotal: 8, packRemaining: 0, goal: 'Осанка' },
    { trainerId: id('coach'), clientId: id('group2'), status: 'active', planPerWeek: 2, sessionDurationMin: 60, packTotal: 8, packRemaining: 5, goal: 'Групповые тренировки' },
    { trainerId: id('coach'), clientId: id('group3'), status: 'active', planPerWeek: 2, sessionDurationMin: 60, packTotal: 8, packRemaining: 6, goal: 'Общий тонус' },
    { trainerId: id('coach'), clientId: id('both'), status: 'active', planPerWeek: 1, sessionDurationMin: 60, packTotal: 10, packRemaining: 9, goal: 'Жим 120 к декабрю' },
    { trainerId: id('coach2'), clientId: id('client'), status: 'active', planPerWeek: 1, sessionDurationMin: 90, packTotal: 10, packRemaining: 7, goal: 'Поставить джеб' },
    { trainerId: id('both'), clientId: id('group3'), status: 'active', planPerWeek: 1, sessionDurationMin: 60, packTotal: 6, packRemaining: 5, goal: 'Кроссфит-база' },
  ]);

  // --- intakes ---
  await db.insert(clientIntake).values([
    { clientId: id('client'), goals: 'Похудеть к лету', healthRestrictions: 'Колено — без осевой нагрузки на присед', experienceLevel: 'intermediate' },
    { clientId: id('newbie'), goals: 'Набрать форму', healthRestrictions: 'Без ограничений', experienceLevel: 'beginner' },
    { clientId: id('noavail'), goals: 'Общий тонус', healthRestrictions: null, experienceLevel: 'beginner' },
    { clientId: id('lowpack'), goals: 'Выносливость', healthRestrictions: 'Плоскостопие', experienceLevel: 'advanced' },
    { clientId: id('ended'), goals: 'Осанка', healthRestrictions: null, experienceLevel: 'intermediate' },
    { clientId: id('group2'), goals: 'Групповые тренировки', healthRestrictions: 'Болит правое плечо', experienceLevel: 'beginner' },
    { clientId: id('group3'), goals: 'Общий тонус', healthRestrictions: null, experienceLevel: 'intermediate' },
  ]);

  // --- availability (local wall-clock → UTC): everyone except Мария ---
  const weekdays = [0, 1, 2, 3, 4];
  const availOf = (clientKey: string, slots: WorkSlot[]) =>
    slots.map((slot) => ({ clientId: id(clientKey), ...slot }));
  await db.insert(availabilityRecurring).values([
    ...availOf('client', [...weekdays.map((d) => utcSlot(d, 9, 14)), ...weekdays.map((d) => utcSlot(d, 17, 21))]),
    ...availOf('lowpack', weekdays.map((d) => utcSlot(d, 18, 21))),
    ...availOf('group2', [3, 4, 5].map((d) => utcSlot(d, 10, 20))),
    ...availOf('group3', [0, 1, 2, 3, 4, 5].map((d) => utcSlot(d, 9, 21))),
    ...availOf('both', weekdays.map((d) => utcSlot(d, 9, 12))),
    ...availOf('newbie', [1, 3].map((d) => utcSlot(d, 18, 21))),
  ]);

  // --- helper: booking + participants (+ optional plan) ---
  async function makeBooking(opts: {
    trainerId: string;
    starts: Date;
    durationMin?: number;
    clients: string[];
    gymId?: string | null;
    oneOff?: boolean;
    gymChanged?: boolean;
    attended?: boolean;
    plan?: boolean;
  }): Promise<string> {
    const [row] = await db
      .insert(booking)
      .values({
        trainerId: opts.trainerId,
        gymId: opts.gymId ?? null,
        startsAt: opts.starts,
        endsAt: new Date(opts.starts.getTime() + (opts.durationMin ?? 60) * 60_000),
        oneOff: opts.oneOff ?? false,
        gymChanged: opts.gymChanged ?? false,
      })
      .returning({ id: booking.id });
    await db.insert(bookingParticipant).values(
      opts.clients.map((clientKey) => ({
        bookingId: row.id,
        clientId: id(clientKey),
        status: (opts.attended ? 'attended' : 'booked') as 'attended' | 'booked',
      })),
    );
    if (opts.plan) {
      await db.insert(sessionPlanItem).values([
        { bookingId: row.id, exerciseId: ex1, position: 0, restSec: 90 },
        { bookingId: row.id, exerciseId: ex2, position: 1, restSec: 60 },
      ]);
    }
    return row.id;
  }

  // --- PAST: 4 weeks of history for Иван (Mon+Thu 18:00) with progressing facts ---
  for (let week = 4; week >= 1; week--) {
    const monday = mondayWeeksAgo(week);
    for (const dayShift of [0, 3]) {
      const starts = new Date(monday);
      starts.setDate(monday.getDate() + dayShift);
      starts.setHours(18, 0, 0, 0);
      if (starts.getTime() > Date.now()) continue;
      const bookingId = await makeBooking({
        trainerId: id('coach'), starts, clients: ['client'], gymId: gymAqua.id, attended: true, plan: true,
      });
      const [item1, item2] = await db
        .select({ id: sessionPlanItem.id })
        .from(sessionPlanItem)
        .where(eq(sessionPlanItem.bookingId, bookingId))
        .orderBy(asc(sessionPlanItem.position));
      const topKgX10 = 500 + (4 - week) * 25; // 50 → 57.5 kg over the month
      await db.insert(setFact).values([
        { planItemId: item1.id, clientId: id('client'), setIndex: 0, weightKg: topKgX10 - 50, reps: 12 },
        { planItemId: item1.id, clientId: id('client'), setIndex: 1, weightKg: topKgX10, reps: 10 },
        { planItemId: item1.id, clientId: id('client'), setIndex: 2, weightKg: topKgX10, reps: 8 },
        { planItemId: item2.id, clientId: id('client'), setIndex: 0, weightKg: 200, reps: 15 },
        { planItemId: item2.id, clientId: id('client'), setIndex: 1, weightKg: 200, reps: 15 },
      ]);
    }
  }

  // --- FUTURE bookings covering every badge/flow ---
  await makeBooking({ trainerId: id('coach'), starts: at(0, new Date().getHours() + 3), clients: ['client'], gymId: gymAqua.id, plan: true }); // today, outside 12h window → cancel becomes a request
  await makeBooking({ trainerId: id('coach'), starts: at(1, 10), clients: ['client'], gymId: gymAqua.id, plan: true }); // tomorrow, free cancel
  await makeBooking({ trainerId: id('coach'), starts: at(1, 12), clients: ['client', 'group2'], gymId: gymFit.id, plan: true }); // split
  const groupBookingId = await makeBooking({ trainerId: id('coach'), starts: at(2, 18), clients: ['group2', 'group3', 'lowpack'], gymId: gymAqua.id, gymChanged: true, plan: true }); // group + «зал изменился»
  await db.update(booking).set({ groupComment: 'Круговая на 8 станций' }).where(eq(booking.id, groupBookingId));
  await makeBooking({ trainerId: id('coach'), starts: at(2, 7), clients: ['noavail'], gymId: gymAqua.id }); // 07:00 — outside work hours → red block
  await makeBooking({ trainerId: id('coach'), starts: at(4, 8), clients: ['client'], gymId: gymAqua.id }); // 08:00 — outside Иван's availability → «вне слота»
  await makeBooking({ trainerId: id('coach'), starts: at(2, 20), clients: ['lowpack'], gymId: gymFit.id, oneOff: true }); // one-off
  await makeBooking({ trainerId: id('coach'), starts: at(1, 11), clients: ['both'], gymId: gymAqua.id, plan: true }); // Сергей trains as a client
  await makeBooking({ trainerId: id('coach2'), starts: at(3, 19), durationMin: 90, clients: ['client'], gymId: gymBox.id, plan: true }); // shared client at trainer #2
  await makeBooking({ trainerId: id('both'), starts: at(3, 10), clients: ['group3'] }); // Сергей as a trainer

  // --- per-trainer adaptations on the SAME exercise for the shared client ---
  await db.insert(clientExerciseOverride).values([
    { trainerId: id('coach'), clientId: id('client'), exerciseId: ex1, sets: 5, reps: 5, weightKg: 800, note: 'Колено: без глубокого приседа' },
    { trainerId: id('coach2'), clientId: id('client'), exerciseId: ex1, sets: 3, reps: 15, weightKg: 400, note: 'Лёгкий вес, работаем над техникой' },
  ]);

  // --- pending cancel request (late) from Света on the group session ---
  await db.insert(cancelRequest).values({ bookingId: groupBookingId, clientId: id('group2'), trainerId: id('coach'), withinWindow: false });

  // --- body measurements for Иван (both authors, several metric types) ---
  const weights = [820, 815, 812, 808, 805, 800, 797, 794]; // 82.0 → 79.4
  await db.insert(measurement).values([
    ...weights.map((valueX10, index) => ({
      clientId: id('client'), type: 'weight' as const, valueX10,
      measuredAt: isoDaysAgo((weights.length - 1 - index) * 7),
      enteredBy: index % 2 === 0 ? id('client') : id('coach'),
    })),
    ...[240, 228, 221, 215].map((valueX10, index) => ({
      clientId: id('client'), type: 'body_fat_pct' as const, valueX10,
      measuredAt: isoDaysAgo((3 - index) * 14), enteredBy: id('coach'),
    })),
    ...[341, 346, 350].map((valueX10, index) => ({
      clientId: id('client'), type: 'muscle_mass_kg' as const, valueX10,
      measuredAt: isoDaysAgo((2 - index) * 14), enteredBy: id('coach'),
    })),
    ...[920, 900, 885].map((valueX10, index) => ({
      clientId: id('client'), type: 'waist_cm' as const, valueX10,
      measuredAt: isoDaysAgo((2 - index) * 14), enteredBy: id('client'),
    })),
  ]);

  // --- private notes (each trainer sees only their own) ---
  await db.insert(trainerNote).values([
    { trainerId: id('coach'), clientId: id('client'), category: 'health', body: 'Колено: заменяем выпады на жим ногами' },
    { trainerId: id('coach'), clientId: id('client'), category: 'nutrition', body: 'Считает белок, цель 110 г/день' },
    { trainerId: id('coach2'), clientId: id('client'), category: 'other', body: 'Хочет спарринг через месяц' },
  ]);

  // --- invites: open, contact-bound, expired ---
  await db.insert(invite).values([
    { trainerId: id('coach'), token: 'demo-open-invite', expiresAt: new Date(Date.now() + 7 * 86_400_000) },
    { trainerId: id('coach'), token: 'demo-bound-invite', contactEmail: 'friend@example.com', expiresAt: new Date(Date.now() + 7 * 86_400_000) },
    { trainerId: id('coach'), token: 'demo-expired-invite', expiresAt: new Date(Date.now() - 86_400_000) },
  ]);

  // --- event feed tiles for both sides ---
  await db.insert(event).values([
    { userId: id('client'), kind: 'rescheduled', payload: { from: at(1, 10).toISOString(), to: at(1, 12).toISOString(), gymChanged: false } },
    { userId: id('lowpack'), kind: 'pack_low', payload: { remaining: 2 } },
    { userId: id('coach'), kind: 'renew_requested', payload: { clientName: 'Тамара Юдина' } },
    { userId: id('coach'), kind: 'availability_marked', payload: { clientName: 'Даша Ермолова' } },
  ]);

  // --- coach's custom exercise + a private fork of a global one ---
  await db.insert(exercise).values({
    ownerTrainerId: id('coach'), name: 'Тяга резины к поясу', nameI18n: { ru: 'Тяга резины к поясу' },
    bodyPart: 'back', equipment: 'band', baseSets: 3, baseReps: 15,
  });
  const [global] = await db.select().from(exercise).where(eq(exercise.id, ex1));
  await db.insert(exercise).values({
    ownerTrainerId: id('coach'), overrideOfId: ex1,
    name: `${global.name} (моя версия)`, nameI18n: { ru: `${global.name} (моя версия)` },
    bodyPart: global.bodyPart, category: global.category, equipment: global.equipment,
    target: global.target, muscleGroup: global.muscleGroup, secondaryMuscles: global.secondaryMuscles,
    measure: global.measure, instructions: global.instructions, instructionsI18n: global.instructionsI18n,
    imageUrl: global.imageUrl, gifUrl: global.gifUrl,
    baseSets: 4, baseReps: 8, baseWeightKg: global.baseWeightKg,
  });

  const [{ bookings }] = await db.select({ bookings: sql<number>`count(*)::int` }).from(booking);
  console.log(`world ready: ${bookings} bookings, adaptations, measurements, notes, invites, events`);
}

void main();

