import {
  type AnyPgColumn,
  pgTable,
  text,
  timestamp,
  boolean,
  integer,
  index,
  primaryKey,
  unique,
  jsonb,
  date,
} from 'drizzle-orm/pg-core';
import { createId } from '@paralleldrive/cuid2';

export interface WorkSlot {
  /** 0 = Monday … 6 = Sunday */
  weekday: number;
  startMin: number;
  endMin: number;
}

/** 'both' = one account acting as trainer AND client (a trainer with their own coach). */
export const USER_ROLES = ['trainer', 'client', 'both'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const user = pgTable(
  'user',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    email: text('email').notNull().unique(),
    emailVerified: boolean('email_verified').default(false).notNull(),
    image: text('image'),
    role: text('role', { enum: USER_ROLES }).default('client').notNull(),
    /**
     * Set on the fake people created for someone's onboarding tour: they belong to
     * that account and die with it. Never set for real users; such a user has no
     * `account` row either, so nobody can sign in as them.
     */
    demoOwnerId: text('demo_owner_id').references((): AnyPgColumn => user.id, {
      onDelete: 'cascade',
    }),
    // Reserved for the phone-number plugin (hidden from UI for now)
    phoneNumber: text('phone_number').unique(),
    phoneNumberVerified: boolean('phone_number_verified'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at')
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [index('user_demo_owner_idx').on(table.demoOwnerId)],
);

export const session = pgTable(
  'session',
  {
    id: text('id').primaryKey(),
    expiresAt: timestamp('expires_at').notNull(),
    token: text('token').notNull().unique(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at')
      .$onUpdate(() => new Date())
      .notNull(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
  },
  (table) => [index('session_user_id_idx').on(table.userId)],
);

export const account = pgTable(
  'account',
  {
    id: text('id').primaryKey(),
    accountId: text('account_id').notNull(),
    providerId: text('provider_id').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    idToken: text('id_token'),
    accessTokenExpiresAt: timestamp('access_token_expires_at'),
    refreshTokenExpiresAt: timestamp('refresh_token_expires_at'),
    scope: text('scope'),
    password: text('password'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at')
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [index('account_user_id_idx').on(table.userId)],
);

export const trainerSettings = pgTable('trainer_settings', {
  trainerId: text('trainer_id')
    .primaryKey()
    .references(() => user.id, { onDelete: 'cascade' }),
  cancellationWindowHours: integer('cancellation_window_hours').default(12).notNull(),
  defaultSessionDurationMin: integer('default_session_duration_min').default(60).notNull(),
  /** Trainer's specialization shown to clients, e.g. "Силовой тренинг · реабилитация". */
  spec: text('spec'),
  workTemplate: jsonb('work_template').$type<WorkSlot[]>().default([]).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at')
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
});

export const trainerWeekOverride = pgTable(
  'trainer_week_override',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => createId()),
    trainerId: text('trainer_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    weekStart: date('week_start').notNull(),
    slots: jsonb('slots').$type<WorkSlot[]>().default([]).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at')
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [unique('trainer_week_override_unique').on(table.trainerId, table.weekStart)],
);

export const gym = pgTable(
  'gym',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => createId()),
    trainerId: text('trainer_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    address: text('address'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('gym_trainer_id_idx').on(table.trainerId)],
);

export const BOOKING_STATUSES = ['scheduled', 'completed', 'canceled'] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

export const booking = pgTable(
  'booking',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => createId()),
    trainerId: text('trainer_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    gymId: text('gym_id').references(() => gym.id, { onDelete: 'set null' }),
    startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
    endsAt: timestamp('ends_at', { withTimezone: true }).notNull(),
    status: text('status', { enum: BOOKING_STATUSES }).default('scheduled').notNull(),
    draft: boolean('draft').default(false).notNull(),
    /** One-off session paid separately: no pack debit, not counted against the weekly plan. */
    oneOff: boolean('one_off').default(false).notNull(),
    /** Set when the trainer moved this session to a different gym (client badge). */
    gymChanged: boolean('gym_changed').default(false).notNull(),
    /** Common comment for group (3+) sessions; per-user tracking is disabled there. */
    groupComment: text('group_comment'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at')
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [index('booking_trainer_starts_idx').on(table.trainerId, table.startsAt)],
);

export const PARTICIPANT_STATUSES = ['booked', 'attended', 'late_canceled', 'canceled'] as const;
export type ParticipantStatus = (typeof PARTICIPANT_STATUSES)[number];

export const bookingParticipant = pgTable(
  'booking_participant',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => createId()),
    bookingId: text('booking_id')
      .notNull()
      .references(() => booking.id, { onDelete: 'cascade' }),
    clientId: text('client_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    status: text('status', { enum: PARTICIPANT_STATUSES }).default('booked').notNull(),
    canceledAt: timestamp('canceled_at'),
  },
  (table) => [
    unique('booking_participant_pair_unique').on(table.bookingId, table.clientId),
    index('booking_participant_client_idx').on(table.clientId),
  ],
);

export const INVITE_STATUSES = ['pending', 'accepted', 'revoked'] as const;
export type InviteStatus = (typeof INVITE_STATUSES)[number];

export const invite = pgTable(
  'invite',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => createId()),
    trainerId: text('trainer_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    token: text('token').notNull().unique(),
    /** Optional contact binding (email); only this contact may accept the invite. */
    contactEmail: text('contact_email'),
    status: text('status', { enum: INVITE_STATUSES }).default('pending').notNull(),
    expiresAt: timestamp('expires_at').notNull(),
    acceptedByUserId: text('accepted_by_user_id').references(() => user.id, {
      onDelete: 'set null',
    }),
    acceptedAt: timestamp('accepted_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('invite_trainer_id_idx').on(table.trainerId)],
);

export const TRAINER_CLIENT_STATUSES = ['new', 'active', 'ended', 'removed'] as const;
export type TrainerClientStatus = (typeof TRAINER_CLIENT_STATUSES)[number];

export const trainerClient = pgTable(
  'trainer_client',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => createId()),
    trainerId: text('trainer_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    clientId: text('client_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    status: text('status', { enum: TRAINER_CLIENT_STATUSES }).default('new').notNull(),
    planPerWeek: integer('plan_per_week').default(2).notNull(),
    sessionDurationMin: integer('session_duration_min').default(60).notNull(),
    /** Size of the current abonement (sessions bought). */
    packTotal: integer('pack_total').default(0).notNull(),
    packRemaining: integer('pack_remaining').default(0).notNull(),
    /** Per-coach training goal (health/restrictions stay shared in client_intake). */
    goal: text('goal'),
    joinedAt: timestamp('joined_at').defaultNow().notNull(),
    removedAt: timestamp('removed_at'),
  },
  (table) => [
    unique('trainer_client_pair_unique').on(table.trainerId, table.clientId),
    index('trainer_client_trainer_id_idx').on(table.trainerId),
    index('trainer_client_client_id_idx').on(table.clientId),
  ],
);

export const availabilityRecurring = pgTable(
  'availability_recurring',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => createId()),
    clientId: text('client_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    weekday: integer('weekday').notNull(),
    startMin: integer('start_min').notNull(),
    endMin: integer('end_min').notNull(),
  },
  (table) => [index('availability_recurring_client_idx').on(table.clientId)],
);

/** Client's per-week availability override — "this week I'm busier than usual". */
export const availabilityWeekOverride = pgTable(
  'availability_week_override',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => createId()),
    clientId: text('client_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    weekStart: date('week_start').notNull(),
    slots: jsonb('slots').$type<WorkSlot[]>().default([]).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at')
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [unique('availability_week_override_unique').on(table.clientId, table.weekStart)],
);

export const CANCEL_REQUEST_STATUSES = [
  'pending',
  'approved',
  'rejected',
  'rescheduled',
] as const;
export type CancelRequestStatus = (typeof CANCEL_REQUEST_STATUSES)[number];

export const cancelRequest = pgTable(
  'cancel_request',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => createId()),
    bookingId: text('booking_id')
      .notNull()
      .references(() => booking.id, { onDelete: 'cascade' }),
    clientId: text('client_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    trainerId: text('trainer_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    withinWindow: boolean('within_window').notNull(),
    status: text('status', { enum: CANCEL_REQUEST_STATUSES }).default('pending').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    resolvedAt: timestamp('resolved_at'),
  },
  (table) => [
    index('cancel_request_trainer_idx').on(table.trainerId, table.status),
    index('cancel_request_client_idx').on(table.clientId),
  ],
);

export const EVENT_KINDS = [
  'rescheduled',
  'gym_changed',
  'cancel_approved',
  'cancel_rejected',
  'cancel_rescheduled',
  'availability_narrowed',
  'availability_marked',
  'client_canceled',
  'schedule_sent',
  'renew_requested',
  'pack_low',
] as const;
export type EventKind = (typeof EVENT_KINDS)[number];

export const event = pgTable(
  'event',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => createId()),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: EVENT_KINDS }).notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().default({}).notNull(),
    read: boolean('read').default(false).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('event_user_idx').on(table.userId, table.createdAt)],
);

// Body metric kinds (mirrors BODY_METRIC_TYPES in @fitness/shared). Units are implied by type.
export const BODY_METRIC_TYPES = [
  'weight',
  'body_fat_pct',
  'muscle_mass_kg',
  'visceral_fat',
  'waist_cm',
] as const;
export const MEASUREMENT_SOURCES = ['manual', 'bioimpedance'] as const;

/** A single typed body measurement (weight, % fat, muscle mass, …). Value stored x10. */
export const measurement = pgTable(
  'measurement',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => createId()),
    clientId: text('client_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    type: text('type', { enum: BODY_METRIC_TYPES }).notNull().default('weight'),
    // Value stored x10. DB column keeps its legacy name (was weight-only) to avoid a data-losing rename.
    valueX10: integer('weight_kg_x10').notNull(),
    measuredAt: date('measured_at').notNull(),
    source: text('source', { enum: MEASUREMENT_SOURCES }).notNull().default('manual'),
    /** Who entered it — trainer or the client themselves. */
    enteredBy: text('entered_by').references(() => user.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('measurement_client_idx').on(table.clientId, table.type, table.measuredAt)],
);

export const exercise = pgTable(
  'exercise',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => createId()),
    /** Dataset id for global exercises; null for trainer's custom. */
    sourceId: text('source_id').unique(),
    /** null = global library; set = trainer's private "Моё". */
    ownerTrainerId: text('owner_trainer_id').references(() => user.id, { onDelete: 'cascade' }),
    /** When set, this is a trainer's private override of a global exercise (hides the original for them). */
    overrideOfId: text('override_of_id'),
    name: text('name').notNull(),
    /** Localized display names per language, e.g. { en, ru }. Falls back to `name`. */
    nameI18n: jsonb('name_i18n').$type<Record<string, string>>().default({}).notNull(),
    bodyPart: text('body_part'),
    category: text('category'),
    equipment: text('equipment'),
    target: text('target'),
    muscleGroup: text('muscle_group'),
    secondaryMuscles: jsonb('secondary_muscles').$type<string[]>().default([]).notNull(),
    /** How the work is measured — drives the plan controls. */
    measure: text('measure', { enum: ['reps', 'seconds', 'meters'] })
      .default('reps')
      .notNull(),
    instructions: jsonb('instructions').$type<string[]>().default([]).notNull(),
    /** Localized technique steps per language, e.g. { en:[…], ru:[…] }. */
    instructionsI18n: jsonb('instructions_i18n').$type<Record<string, string[]>>().default({}).notNull(),
    imageUrl: text('image_url'),
    gifUrl: text('gif_url'),
    // Base structural params (library defaults); per-client adaptation overrides these.
    baseSets: integer('base_sets').default(3).notNull(),
    baseReps: integer('base_reps').default(12).notNull(),
    baseWeightKg: integer('base_weight_kg_x10'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('exercise_owner_idx').on(table.ownerTrainerId),
    index('exercise_body_part_idx').on(table.bodyPart),
  ],
);

/**
 * Per-client structural adaptation of an exercise; inherited by all future plans.
 * Scoped per trainer: two trainers sharing a client keep independent adaptations
 * (sets/reps/weight and especially the private note never leak across trainers).
 */
export const clientExerciseOverride = pgTable(
  'client_exercise_override',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => createId()),
    trainerId: text('trainer_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    clientId: text('client_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    exerciseId: text('exercise_id')
      .notNull()
      .references(() => exercise.id, { onDelete: 'cascade' }),
    sets: integer('sets').notNull(),
    reps: integer('reps').notNull(),
    weightKg: integer('weight_kg_x10'),
    note: text('note'),
    updatedAt: timestamp('updated_at')
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    unique('client_exercise_override_unique').on(table.trainerId, table.clientId, table.exerciseId),
  ],
);

export const sessionPlanItem = pgTable(
  'session_plan_item',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => createId()),
    bookingId: text('booking_id')
      .notNull()
      .references(() => booking.id, { onDelete: 'cascade' }),
    exerciseId: text('exercise_id')
      .notNull()
      .references(() => exercise.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    restSec: integer('rest_sec').default(90).notNull(),
  },
  (table) => [index('session_plan_item_booking_idx').on(table.bookingId, table.position)],
);

export const setFact = pgTable(
  'set_fact',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => createId()),
    planItemId: text('plan_item_id')
      .notNull()
      .references(() => sessionPlanItem.id, { onDelete: 'cascade' }),
    clientId: text('client_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    setIndex: integer('set_index').notNull(),
    weightKg: integer('weight_kg_x10'),
    reps: integer('reps'),
  },
  (table) => [
    unique('set_fact_unique').on(table.planItemId, table.clientId, table.setIndex),
    index('set_fact_plan_item_idx').on(table.planItemId, table.clientId),
  ],
);

export const EXPERIENCE_LEVELS = ['beginner', 'intermediate', 'advanced'] as const;
export type ExperienceLevel = (typeof EXPERIENCE_LEVELS)[number];

export const clientIntake = pgTable('client_intake', {
  clientId: text('client_id')
    .primaryKey()
    .references(() => user.id, { onDelete: 'cascade' }),
  goals: text('goals'),
  healthRestrictions: text('health_restrictions'),
  experienceLevel: text('experience_level', { enum: EXPERIENCE_LEVELS }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at')
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
});

export const NOTE_CATEGORIES = ['health', 'nutrition', 'other'] as const;
export type NoteCategory = (typeof NOTE_CATEGORIES)[number];

export const trainerNote = pgTable(
  'trainer_note',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => createId()),
    trainerId: text('trainer_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    clientId: text('client_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    category: text('category', { enum: NOTE_CATEGORIES }).default('other').notNull(),
    body: text('body').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at')
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [index('trainer_note_trainer_client_idx').on(table.trainerId, table.clientId)],
);

/** Onboarding is per capability, not per account: a `both` user walks both tours. */
export const ONBOARDING_FLOWS = ['trainer', 'client'] as const;
export type OnboardingFlow = (typeof ONBOARDING_FLOWS)[number];

/**
 * Where someone is in their guided tour. The row is created when the capability
 * appears (signup for a trainer, invite accept for a client) — accounts that
 * predate the feature have no row and are never dragged into a tour.
 * `step` is an opaque id owned by the frontend scenario; null = done or canceled.
 */
export const onboardingRun = pgTable(
  'onboarding_run',
  {
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    flow: text('flow', { enum: ONBOARDING_FLOWS }).notNull(),
    step: text('step'),
    /** Set by the first `start`; the wipe uses it to scope the owner's own events. */
    startedAt: timestamp('started_at'),
    finishedAt: timestamp('finished_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.flow] })],
);

export const verification = pgTable(
  'verification',
  {
    id: text('id').primaryKey(),
    identifier: text('identifier').notNull(),
    value: text('value').notNull(),
    expiresAt: timestamp('expires_at').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at')
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [index('verification_identifier_idx').on(table.identifier)],
);
