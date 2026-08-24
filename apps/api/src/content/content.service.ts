import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, desc, eq, ilike, inArray, isNull, lt, notInArray, or, sql } from 'drizzle-orm';
import type {
  AdaptationPayload,
  AddPlanItemPayload,
  CreateExercisePayload,
  ExerciseFacetsResponse,
  ExerciseListResponse,
  ExerciseProgressPoint,
  ExerciseResponse,
  GroupCommentPayload,
  PlanItemResponse,
  ReorderPlanPayload,
  SessionPlanResponse,
  SetFactPayload,
  UpdateExercisePayload,
  UpdatePlanItemPayload,
} from '@fitness/shared';
import { DRIZZLE, type Database } from '../database/database.module';
import {
  booking,
  bookingParticipant,
  cancelRequest,
  clientExerciseOverride,
  exercise,
  sessionPlanItem,
  setFact,
  user,
} from '../database/schema';

interface ExerciseFilter {
  q?: string;
  bodyPart?: string;
  equipment?: string;
  /** Restrict to this trainer's own exercises (custom moves and private forks). */
  mine?: boolean;
  offset?: number;
}

/** Library page size for infinite scroll. */
const EXERCISE_PAGE_SIZE = 50;

function fromX10(value: number | null): number | null {
  return value === null ? null : value / 10;
}

function toX10(value: number | null): number | null {
  return value === null ? null : Math.round(value * 10);
}

@Injectable()
export class ContentService {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  // --- Library ---

  async listExercises(
    trainerId: string,
    filter: ExerciseFilter,
    lang: string,
  ): Promise<ExerciseListResponse> {
    // Global exercises this trainer has privately overridden — hide the originals, show the forks.
    const hiddenGlobalIds = await this.overriddenGlobalIds(trainerId);

    const visible = or(isNull(exercise.ownerTrainerId), eq(exercise.ownerTrainerId, trainerId));
    const conditions = [visible];
    if (hiddenGlobalIds.length > 0) conditions.push(notInArray(exercise.id, hiddenGlobalIds));
    if (filter.q) {
      // The UI shows localized names (nameI18n) while `name` is the canonical
      // dataset name — search must match either, or Russian queries find nothing.
      const pattern = `%${filter.q}%`;
      conditions.push(
        or(ilike(exercise.name, pattern), ilike(sql`${exercise.nameI18n}->>${lang}`, pattern)),
      );
    }
    if (filter.bodyPart) conditions.push(eq(exercise.bodyPart, filter.bodyPart));
    if (filter.equipment) conditions.push(eq(exercise.equipment, filter.equipment));
    if (filter.mine) conditions.push(eq(exercise.ownerTrainerId, trainerId));

    // Fetch one extra row to know whether another page exists.
    const rows = await this.db
      .select()
      .from(exercise)
      .where(and(...conditions))
      .orderBy(asc(exercise.name), asc(exercise.id))
      .limit(EXERCISE_PAGE_SIZE + 1)
      .offset(filter.offset ?? 0);
    return {
      items: rows
        .slice(0, EXERCISE_PAGE_SIZE)
        .map((row) => this.mapExercise(row, trainerId, lang)),
      hasMore: rows.length > EXERCISE_PAGE_SIZE,
    };
  }

  async getExercise(trainerId: string, id: string, lang: string): Promise<ExerciseResponse> {
    const [row] = await this.db.select().from(exercise).where(eq(exercise.id, id));
    // Visible = global library or owned by this trainer (custom / private override).
    if (!row || (row.ownerTrainerId != null && row.ownerTrainerId !== trainerId)) {
      throw new NotFoundException('EXERCISE_NOT_FOUND');
    }
    return this.mapExercise(row, trainerId, lang);
  }

  private async overriddenGlobalIds(trainerId: string): Promise<string[]> {
    const rows = await this.db
      .select({ target: exercise.overrideOfId })
      .from(exercise)
      .where(and(eq(exercise.ownerTrainerId, trainerId), sql`${exercise.overrideOfId} is not null`));
    return rows.map((row) => row.target).filter((id): id is string => id != null);
  }

  async getFacets(): Promise<ExerciseFacetsResponse> {
    const bodyParts = await this.db
      .selectDistinct({ value: exercise.bodyPart })
      .from(exercise)
      .where(sql`${exercise.bodyPart} is not null`)
      .orderBy(asc(exercise.bodyPart));
    const equipment = await this.db
      .selectDistinct({ value: exercise.equipment })
      .from(exercise)
      .where(sql`${exercise.equipment} is not null`)
      .orderBy(asc(exercise.equipment));
    const targets = await this.db
      .selectDistinct({ value: exercise.target })
      .from(exercise)
      .where(sql`${exercise.target} is not null`)
      .orderBy(asc(exercise.target));
    // Dataset hierarchy for gating the target select behind the body part.
    const pairs = await this.db
      .selectDistinct({ bodyPart: exercise.bodyPart, target: exercise.target })
      .from(exercise)
      .where(and(sql`${exercise.bodyPart} is not null`, sql`${exercise.target} is not null`))
      .orderBy(asc(exercise.target));
    const targetsByBodyPart: Record<string, string[]> = {};
    for (const pair of pairs) {
      (targetsByBodyPart[pair.bodyPart!] ??= []).push(pair.target!);
    }
    return {
      bodyParts: bodyParts.map((row) => row.value!).filter(Boolean),
      equipment: equipment.map((row) => row.value!).filter(Boolean),
      targets: targets.map((row) => row.value!).filter(Boolean),
      targetsByBodyPart,
    };
  }

  async createExercise(
    trainerId: string,
    payload: CreateExercisePayload,
    lang: string,
  ): Promise<ExerciseResponse> {
    const [row] = await this.db
      .insert(exercise)
      .values({
        ownerTrainerId: trainerId,
        name: payload.name,
        nameI18n: { [lang]: payload.name },
        bodyPart: payload.bodyPart ?? null,
        equipment: payload.equipment ?? null,
        target: payload.target ?? null,
        instructions: payload.instructions ?? [],
        instructionsI18n: payload.instructions ? { [lang]: payload.instructions } : {},
        ...(payload.measure != null && { measure: payload.measure }),
        ...(payload.baseSets != null && { baseSets: payload.baseSets }),
        ...(payload.baseReps != null && { baseReps: payload.baseReps }),
        baseWeightKg: toX10(payload.baseWeightKg ?? null),
      })
      .returning();
    return this.mapExercise(row, trainerId, lang);
  }

  /**
   * Edit an exercise. Own custom / existing override → update in place. A global library
   * exercise → create (or update) the trainer's PRIVATE override (a fork hidden from others).
   */
  async updateExercise(
    trainerId: string,
    id: string,
    payload: UpdateExercisePayload,
    lang: string,
  ): Promise<ExerciseResponse> {
    const [row] = await this.db.select().from(exercise).where(eq(exercise.id, id));
    if (!row || (row.ownerTrainerId != null && row.ownerTrainerId !== trainerId)) {
      throw new NotFoundException('EXERCISE_NOT_FOUND');
    }

    const fields: Partial<typeof exercise.$inferInsert> = {
      ...(payload.name != null && {
        name: payload.name,
        nameI18n: { ...(row.nameI18n ?? {}), [lang]: payload.name },
      }),
      ...(payload.bodyPart !== undefined && { bodyPart: payload.bodyPart }),
      ...(payload.equipment !== undefined && { equipment: payload.equipment }),
      ...(payload.target !== undefined && { target: payload.target }),
      ...(payload.instructions !== undefined && {
        instructions: payload.instructions,
        instructionsI18n: { ...(row.instructionsI18n ?? {}), [lang]: payload.instructions },
      }),
      ...(payload.measure != null && { measure: payload.measure }),
      ...(payload.baseSets != null && { baseSets: payload.baseSets }),
      ...(payload.baseReps != null && { baseReps: payload.baseReps }),
      ...(payload.baseWeightKg !== undefined && { baseWeightKg: toX10(payload.baseWeightKg) }),
    };

    // Owned by this trainer → edit directly.
    if (row.ownerTrainerId === trainerId) {
      const [updated] = await this.db
        .update(exercise)
        .set(fields)
        .where(eq(exercise.id, id))
        .returning();
      return this.mapExercise(updated, trainerId, lang);
    }

    // Global exercise → reuse an existing private override or fork a new one.
    const [existingFork] = await this.db
      .select()
      .from(exercise)
      .where(and(eq(exercise.ownerTrainerId, trainerId), eq(exercise.overrideOfId, id)));
    if (existingFork) {
      const [updated] = await this.db
        .update(exercise)
        .set(fields)
        .where(eq(exercise.id, existingFork.id))
        .returning();
      return this.mapExercise(updated, trainerId, lang);
    }

    const [fork] = await this.db
      .insert(exercise)
      .values({
        ownerTrainerId: trainerId,
        overrideOfId: id,
        name: row.name,
        nameI18n: row.nameI18n,
        bodyPart: row.bodyPart,
        category: row.category,
        equipment: row.equipment,
        target: row.target,
        muscleGroup: row.muscleGroup,
        secondaryMuscles: row.secondaryMuscles,
        measure: row.measure,
        instructions: row.instructions,
        instructionsI18n: row.instructionsI18n,
        imageUrl: row.imageUrl,
        gifUrl: row.gifUrl,
        baseSets: row.baseSets,
        baseReps: row.baseReps,
        baseWeightKg: row.baseWeightKg,
        ...fields,
      })
      .returning();
    return this.mapExercise(fork, trainerId, lang);
  }

  // --- Session plan ---

  async getPlan(
    userId: string,
    bookingId: string,
    isTrainer: boolean,
    lang: string,
  ): Promise<SessionPlanResponse> {
    const [row] = await this.db
      .select({
        id: booking.id,
        trainerId: booking.trainerId,
        startsAt: booking.startsAt,
        draft: booking.draft,
        status: booking.status,
        groupComment: booking.groupComment,
      })
      .from(booking)
      .where(eq(booking.id, bookingId));
    if (!row) throw new NotFoundException('BOOKING_NOT_FOUND');

    const participants = await this.db
      .select({ clientId: bookingParticipant.clientId, name: user.name })
      .from(bookingParticipant)
      .innerJoin(user, eq(user.id, bookingParticipant.clientId))
      .where(eq(bookingParticipant.bookingId, bookingId));

    const editable = isTrainer && row.trainerId === userId;
    const isParticipant = participants.some((participant) => participant.clientId === userId);
    if (!editable && !isParticipant) throw new NotFoundException('BOOKING_NOT_FOUND');

    const past = row.startsAt.getTime() < Date.now();
    const isGroup = participants.length >= 3;

    // The client keeps access to their MOST RECENT past session with this trainer:
    // between visits they should be able to repeat a fresh workout on their own.
    // Anything older closes, so the full program can't be carried to another gym.
    let latestPast = false;
    if (past && !editable && isParticipant) {
      const [latest] = await this.db
        .select({ id: booking.id })
        .from(booking)
        .innerJoin(bookingParticipant, eq(bookingParticipant.bookingId, booking.id))
        .where(
          and(
            eq(booking.trainerId, row.trainerId),
            eq(bookingParticipant.clientId, userId),
            eq(booking.draft, false),
            lt(booking.startsAt, new Date()),
          ),
        )
        .orderBy(desc(booking.startsAt))
        .limit(1);
      latestPast = latest?.id === bookingId;
    }

    // Client view: the viewer can cancel a future non-draft session from the plan
    // screen; `canceling` marks an already-pending request of theirs.
    let canceling = false;
    const cancelable =
      !editable && isParticipant && !past && !row.draft && row.status === 'scheduled';
    if (!editable && isParticipant) {
      const [pending] = await this.db
        .select({ id: cancelRequest.id })
        .from(cancelRequest)
        .where(
          and(
            eq(cancelRequest.bookingId, bookingId),
            eq(cancelRequest.clientId, userId),
            eq(cancelRequest.status, 'pending'),
          ),
        );
      canceling = Boolean(pending);
    }

    const items = await this.db
      .select()
      .from(sessionPlanItem)
      .where(eq(sessionPlanItem.bookingId, bookingId))
      .orderBy(asc(sessionPlanItem.position));

    const exerciseIds = items.map((item) => item.exerciseId);
    const clientIds = participants.map((participant) => participant.clientId);

    const [facts, overrides, exercises] =
      items.length > 0
        ? await Promise.all([
            this.db
              .select()
              .from(setFact)
              .where(inArray(setFact.planItemId, items.map((item) => item.id))),
            clientIds.length > 0
              ? this.db
                  .select()
                  .from(clientExerciseOverride)
                  .where(
                    and(
                      eq(clientExerciseOverride.trainerId, row.trainerId),
                      inArray(clientExerciseOverride.exerciseId, exerciseIds),
                      inArray(clientExerciseOverride.clientId, clientIds),
                    ),
                  )
              : Promise.resolve([]),
            this.db.select().from(exercise).where(inArray(exercise.id, exerciseIds)),
          ])
        : [[], [], []];

    const exerciseById = new Map(exercises.map((ex) => [ex.id, ex]));

    // A client participant sees only their own adaptations and facts — never
    // another participant's prescriptions, notes, or logged sets.
    const visibleOverrides = editable
      ? overrides
      : overrides.filter((override) => override.clientId === userId);
    const visibleFacts = editable ? facts : facts.filter((fact) => fact.clientId === userId);

    const planItems: PlanItemResponse[] = items.map((item) => {
      const ex = exerciseById.get(item.exerciseId);
      return {
        id: item.id,
        exerciseId: item.exerciseId,
        name: ex ? this.resolveName(ex, lang) : '',
        bodyPart: ex?.bodyPart ?? null,
        imageUrl: ex?.imageUrl ?? null,
        gifUrl: ex?.gifUrl ?? null,
        instructions: ex ? this.resolveInstructions(ex, lang) : [],
        measure: ex?.measure ?? 'reps',
        position: item.position,
        restSec: item.restSec,
        base: {
          sets: ex?.baseSets ?? 3,
          reps: ex?.baseReps ?? 12,
          weightKg: fromX10(ex?.baseWeightKg ?? null),
        },
        adaptations: visibleOverrides
          .filter((override) => override.exerciseId === item.exerciseId)
          .map((override) => ({
            clientId: override.clientId,
            sets: override.sets,
            reps: override.reps,
            weightKg: fromX10(override.weightKg),
            note: override.note,
          })),
        facts: visibleFacts
          .filter((fact) => fact.planItemId === item.id)
          .map((fact) => ({
            clientId: fact.clientId,
            setIndex: fact.setIndex,
            weightKg: fromX10(fact.weightKg),
            reps: fact.reps,
          })),
      };
    });

    return {
      bookingId,
      startsAt: row.startsAt.toISOString(),
      past,
      latestPast,
      isGroup,
      groupComment: row.groupComment,
      participants,
      items: planItems,
      editable,
      cancelable: cancelable && !canceling,
      canceling,
    };
  }

  async addPlanItem(
    trainerId: string,
    bookingId: string,
    payload: AddPlanItemPayload,
  ): Promise<void> {
    await this.requireOwnBooking(trainerId, bookingId);
    // Only exercises the trainer can see: global library or their own custom/fork.
    const [ex] = await this.db
      .select({ ownerTrainerId: exercise.ownerTrainerId })
      .from(exercise)
      .where(eq(exercise.id, payload.exerciseId));
    if (!ex || (ex.ownerTrainerId != null && ex.ownerTrainerId !== trainerId)) {
      throw new NotFoundException('EXERCISE_NOT_FOUND');
    }
    const [{ count }] = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(sessionPlanItem)
      .where(eq(sessionPlanItem.bookingId, bookingId));
    await this.db.insert(sessionPlanItem).values({
      bookingId,
      exerciseId: payload.exerciseId,
      position: count ?? 0,
    });
  }

  async updatePlanItem(
    trainerId: string,
    itemId: string,
    payload: UpdatePlanItemPayload,
  ): Promise<void> {
    await this.requireOwnPlanItem(trainerId, itemId);
    await this.db
      .update(sessionPlanItem)
      .set({ restSec: payload.restSec })
      .where(eq(sessionPlanItem.id, itemId));
  }

  async deletePlanItem(trainerId: string, itemId: string): Promise<void> {
    await this.requireOwnPlanItem(trainerId, itemId);
    await this.db.delete(sessionPlanItem).where(eq(sessionPlanItem.id, itemId));
  }

  async reorderPlan(
    trainerId: string,
    bookingId: string,
    payload: ReorderPlanPayload,
  ): Promise<void> {
    await this.requireOwnBooking(trainerId, bookingId);
    await this.db.transaction(async (tx) => {
      for (let index = 0; index < payload.itemIds.length; index++) {
        await tx
          .update(sessionPlanItem)
          .set({ position: index })
          .where(
            and(
              eq(sessionPlanItem.id, payload.itemIds[index]),
              eq(sessionPlanItem.bookingId, bookingId),
            ),
          );
      }
    });
  }

  /** Upsert a per-client adaptation; delete it when it equals the exercise base. */
  async setAdaptation(trainerId: string, itemId: string, payload: AdaptationPayload): Promise<void> {
    const [item] = await this.db
      .select({ exerciseId: sessionPlanItem.exerciseId, bookingId: sessionPlanItem.bookingId })
      .from(sessionPlanItem)
      .innerJoin(booking, eq(booking.id, sessionPlanItem.bookingId))
      .where(and(eq(sessionPlanItem.id, itemId), eq(booking.trainerId, trainerId)));
    if (!item) throw new NotFoundException('PLAN_ITEM_NOT_FOUND');
    await this.requireParticipant(item.bookingId, payload.clientId);

    const [ex] = await this.db
      .select({ baseSets: exercise.baseSets, baseReps: exercise.baseReps, baseWeightKg: exercise.baseWeightKg })
      .from(exercise)
      .where(eq(exercise.id, item.exerciseId));

    const matchesBase =
      ex &&
      payload.sets === ex.baseSets &&
      payload.reps === ex.baseReps &&
      toX10(payload.weightKg) === ex.baseWeightKg &&
      !payload.note;

    if (matchesBase) {
      await this.db
        .delete(clientExerciseOverride)
        .where(
          and(
            eq(clientExerciseOverride.trainerId, trainerId),
            eq(clientExerciseOverride.clientId, payload.clientId),
            eq(clientExerciseOverride.exerciseId, item.exerciseId),
          ),
        );
      return;
    }

    await this.db
      .insert(clientExerciseOverride)
      .values({
        trainerId,
        clientId: payload.clientId,
        exerciseId: item.exerciseId,
        sets: payload.sets,
        reps: payload.reps,
        weightKg: toX10(payload.weightKg),
        note: payload.note,
      })
      .onConflictDoUpdate({
        target: [
          clientExerciseOverride.trainerId,
          clientExerciseOverride.clientId,
          clientExerciseOverride.exerciseId,
        ],
        set: {
          sets: payload.sets,
          reps: payload.reps,
          weightKg: toX10(payload.weightKg),
          note: payload.note,
        },
      });
  }

  async resetAdaptation(trainerId: string, itemId: string, clientId: string): Promise<void> {
    const [item] = await this.db
      .select({ exerciseId: sessionPlanItem.exerciseId })
      .from(sessionPlanItem)
      .innerJoin(booking, eq(booking.id, sessionPlanItem.bookingId))
      .where(and(eq(sessionPlanItem.id, itemId), eq(booking.trainerId, trainerId)));
    if (!item) throw new NotFoundException('PLAN_ITEM_NOT_FOUND');
    await this.db
      .delete(clientExerciseOverride)
      .where(
        and(
          eq(clientExerciseOverride.trainerId, trainerId),
          eq(clientExerciseOverride.clientId, clientId),
          eq(clientExerciseOverride.exerciseId, item.exerciseId),
        ),
      );
  }

  async setGroupComment(
    trainerId: string,
    bookingId: string,
    payload: GroupCommentPayload,
  ): Promise<void> {
    await this.requireOwnBooking(trainerId, bookingId);
    await this.db
      .update(booking)
      .set({ groupComment: payload.comment })
      .where(eq(booking.id, bookingId));
  }

  /** Execution is recorded by the owning trainer only (clients don't log sets). */
  async recordFact(trainerId: string, itemId: string, payload: SetFactPayload): Promise<void> {
    const [item] = await this.db
      .select({ bookingId: sessionPlanItem.bookingId })
      .from(sessionPlanItem)
      .innerJoin(booking, eq(booking.id, sessionPlanItem.bookingId))
      .where(and(eq(sessionPlanItem.id, itemId), eq(booking.trainerId, trainerId)));
    if (!item) throw new NotFoundException('PLAN_ITEM_NOT_FOUND');
    await this.requireParticipant(item.bookingId, payload.clientId);

    await this.db
      .insert(setFact)
      .values({
        planItemId: itemId,
        clientId: payload.clientId,
        setIndex: payload.setIndex,
        weightKg: toX10(payload.weightKg),
        reps: payload.reps,
      })
      .onConflictDoUpdate({
        target: [setFact.planItemId, setFact.clientId, setFact.setIndex],
        set: { weightKg: toX10(payload.weightKg), reps: payload.reps },
      });
  }

  /** Progress for one exercise: top set (by weight) per session, chronological. */
  async getExerciseProgress(
    trainerId: string,
    clientId: string,
    exerciseId: string,
  ): Promise<ExerciseProgressPoint[]> {
    const rows = await this.db
      .select({
        startsAt: booking.startsAt,
        weightKg: sql<number | null>`max(${setFact.weightKg})`,
        reps: sql<number | null>`max(${setFact.reps})`,
      })
      .from(setFact)
      .innerJoin(sessionPlanItem, eq(sessionPlanItem.id, setFact.planItemId))
      .innerJoin(booking, eq(booking.id, sessionPlanItem.bookingId))
      .where(
        and(
          eq(setFact.clientId, clientId),
          eq(sessionPlanItem.exerciseId, exerciseId),
          eq(booking.trainerId, trainerId),
        ),
      )
      .groupBy(booking.id, booking.startsAt)
      .orderBy(asc(booking.startsAt));
    return rows.map((row) => ({
      date: row.startsAt.toISOString(),
      topWeightKg: fromX10(row.weightKg),
      topReps: row.reps,
    }));
  }

  /** Client's own progress for one exercise across all their trainers. */
  async getExerciseProgressForClient(
    clientId: string,
    exerciseId: string,
  ): Promise<ExerciseProgressPoint[]> {
    const rows = await this.db
      .select({
        startsAt: booking.startsAt,
        weightKg: sql<number | null>`max(${setFact.weightKg})`,
        reps: sql<number | null>`max(${setFact.reps})`,
      })
      .from(setFact)
      .innerJoin(sessionPlanItem, eq(sessionPlanItem.id, setFact.planItemId))
      .innerJoin(booking, eq(booking.id, sessionPlanItem.bookingId))
      .where(and(eq(setFact.clientId, clientId), eq(sessionPlanItem.exerciseId, exerciseId)))
      .groupBy(booking.id, booking.startsAt)
      .orderBy(asc(booking.startsAt));
    return rows.map((row) => ({
      date: row.startsAt.toISOString(),
      topWeightKg: fromX10(row.weightKg),
      topReps: row.reps,
    }));
  }

  // --- Helpers ---

  private async requireParticipant(bookingId: string, clientId: string): Promise<void> {
    const [row] = await this.db
      .select({ id: bookingParticipant.id })
      .from(bookingParticipant)
      .where(
        and(eq(bookingParticipant.bookingId, bookingId), eq(bookingParticipant.clientId, clientId)),
      );
    if (!row) throw new NotFoundException('PARTICIPANT_NOT_FOUND');
  }

  private async requireOwnBooking(trainerId: string, bookingId: string): Promise<void> {
    const [row] = await this.db
      .select({ id: booking.id })
      .from(booking)
      .where(and(eq(booking.id, bookingId), eq(booking.trainerId, trainerId)));
    if (!row) throw new NotFoundException('BOOKING_NOT_FOUND');
  }

  private async requireOwnPlanItem(trainerId: string, itemId: string): Promise<void> {
    const [row] = await this.db
      .select({ id: sessionPlanItem.id })
      .from(sessionPlanItem)
      .innerJoin(booking, eq(booking.id, sessionPlanItem.bookingId))
      .where(and(eq(sessionPlanItem.id, itemId), eq(booking.trainerId, trainerId)));
    if (!row) throw new NotFoundException('PLAN_ITEM_NOT_FOUND');
  }

  private resolveName(row: typeof exercise.$inferSelect, lang: string): string {
    return row.nameI18n?.[lang] ?? row.nameI18n?.en ?? row.name;
  }

  private resolveInstructions(row: typeof exercise.$inferSelect, lang: string): string[] {
    return row.instructionsI18n?.[lang] ?? row.instructionsI18n?.en ?? row.instructions ?? [];
  }

  private mapExercise(
    row: typeof exercise.$inferSelect,
    trainerId: string,
    lang: string,
  ): ExerciseResponse {
    return {
      id: row.id,
      name: this.resolveName(row, lang),
      bodyPart: row.bodyPart,
      category: row.category,
      equipment: row.equipment,
      target: row.target,
      muscleGroup: row.muscleGroup,
      secondaryMuscles: row.secondaryMuscles,
      measure: row.measure,
      instructions: this.resolveInstructions(row, lang),
      imageUrl: row.imageUrl,
      gifUrl: row.gifUrl,
      custom: row.ownerTrainerId === trainerId,
      isOverride: row.ownerTrainerId === trainerId && row.overrideOfId != null,
      baseSets: row.baseSets,
      baseReps: row.baseReps,
      baseWeightKg: fromX10(row.baseWeightKg),
    };
  }
}
