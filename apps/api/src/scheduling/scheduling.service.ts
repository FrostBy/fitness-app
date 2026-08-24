import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, desc, eq, gt, gte, inArray, lt, ne, sql } from 'drizzle-orm';
import type {
  AutoplanResult,
  AvailabilityImpactResponse,
  AvailabilityResponse,
  AvailabilityWeekResponse,
  BookingResponse,
  CancelRequestResponse,
  CancelResult,
  ClientBookingResponse,
  ClientBusyBlock,
  CreateBookingPayload,
  CreateGymPayload,
  DraftPreviewClient,
  DraftSummary,
  EventResponse,
  GymResponse,
  OutOfWorkItem,
  SlotSuggestion,
  UpdateAvailabilityPayload,
  UpdateBookingPayload,
  UpdateWorkHoursPayload,
  WorkHoursResponse,
  WorkSlot,
} from '@fitness/shared';
import {
  firstSlot,
  intersectIntervals,
  subtractIntervals,
  type Interval,
} from './intervals';
import { DRIZZLE, type Database } from '../database/database.module';
import {
  availabilityRecurring,
  availabilityWeekOverride,
  booking,
  bookingParticipant,
  cancelRequest,
  event,
  gym,
  trainerClient,
  trainerSettings,
  trainerWeekOverride,
  user,
} from '../database/schema';

// Time convention: the API is timezone-agnostic — ALL wall-clock math is UTC.
// WorkSlot weekday/minutes are UTC wall-clock; the frontend converts to/from the
// user's local time at the API boundary (lib/time.ts slotsFromApi/slotsToApi).

/** 0 = Monday … 6 = Sunday, in UTC. */
function weekdayOf(date: Date): number {
  return (date.getUTCDay() + 6) % 7;
}

function minutesOfDay(date: Date): number {
  return date.getUTCHours() * 60 + date.getUTCMinutes();
}

@Injectable()
export class SchedulingService {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  // --- Gyms ---

  async listGyms(trainerId: string): Promise<GymResponse[]> {
    return this.db
      .select({ id: gym.id, name: gym.name, address: gym.address })
      .from(gym)
      .where(eq(gym.trainerId, trainerId))
      .orderBy(gym.createdAt);
  }

  async createGym(trainerId: string, payload: CreateGymPayload): Promise<GymResponse> {
    const [row] = await this.db
      .insert(gym)
      .values({ trainerId, name: payload.name, address: payload.address ?? null })
      .returning({ id: gym.id, name: gym.name, address: gym.address });
    return row;
  }

  /** Count future (scheduled, not-yet-started) bookings still assigned to a gym. */
  private async futureBookingsInGym(trainerId: string, gymId: string): Promise<string[]> {
    const rows = await this.db
      .select({ id: booking.id })
      .from(booking)
      .where(
        and(
          eq(booking.trainerId, trainerId),
          eq(booking.gymId, gymId),
          eq(booking.status, 'scheduled'),
          gt(booking.startsAt, new Date()),
        ),
      );
    return rows.map((row) => row.id);
  }

  async deleteGym(trainerId: string, gymId: string): Promise<void> {
    await this.requireGym(trainerId, gymId);
    // A gym with upcoming sessions can't be deleted — the trainer must reassign them first.
    const pending = await this.futureBookingsInGym(trainerId, gymId);
    if (pending.length > 0) {
      throw new ConflictException('GYM_HAS_BOOKINGS');
    }
    await this.db.delete(gym).where(and(eq(gym.id, gymId), eq(gym.trainerId, trainerId)));
  }

  /** Move all upcoming sessions from one gym to another (flags gymChanged + notifies clients). */
  async reassignGym(trainerId: string, fromGymId: string, toGymId: string): Promise<void> {
    if (fromGymId === toGymId) throw new BadRequestException('SAME_GYM');
    await this.requireGym(trainerId, fromGymId);
    await this.requireGym(trainerId, toGymId);
    const ids = await this.futureBookingsInGym(trainerId, fromGymId);
    if (ids.length === 0) return;
    await this.db.update(booking).set({ gymId: toGymId, gymChanged: true }).where(inArray(booking.id, ids));
    const participants = await this.db
      .select({ clientId: bookingParticipant.clientId })
      .from(bookingParticipant)
      .where(and(inArray(bookingParticipant.bookingId, ids), eq(bookingParticipant.status, 'booked')));
    if (participants.length > 0) {
      await this.db.insert(event).values(
        participants.map((participant) => ({
          userId: participant.clientId,
          kind: 'gym_changed' as const,
          payload: { gymChanged: true },
        })),
      );
    }
  }

  // --- Work hours ---

  async getWorkHours(trainerId: string, weekStart: string): Promise<WorkHoursResponse> {
    const [settings] = await this.db
      .select({ workTemplate: trainerSettings.workTemplate })
      .from(trainerSettings)
      .where(eq(trainerSettings.trainerId, trainerId));
    const template = settings?.workTemplate ?? [];

    const [override] = await this.db
      .select({ slots: trainerWeekOverride.slots })
      .from(trainerWeekOverride)
      .where(
        and(eq(trainerWeekOverride.trainerId, trainerId), eq(trainerWeekOverride.weekStart, weekStart)),
      );

    return {
      template,
      override: override?.slots ?? null,
      effective: override?.slots ?? template,
    };
  }

  async updateWorkHours(trainerId: string, payload: UpdateWorkHoursPayload): Promise<void> {
    if (payload.scope === 'template') {
      await this.db
        .insert(trainerSettings)
        .values({ trainerId, workTemplate: payload.slots })
        .onConflictDoUpdate({
          target: trainerSettings.trainerId,
          set: { workTemplate: payload.slots },
        });
      return;
    }
    await this.db
      .insert(trainerWeekOverride)
      .values({ trainerId, weekStart: payload.scope, slots: payload.slots })
      .onConflictDoUpdate({
        target: [trainerWeekOverride.trainerId, trainerWeekOverride.weekStart],
        set: { slots: payload.slots },
      });
  }

  async resetWeekOverride(trainerId: string, weekStart: string): Promise<void> {
    await this.db
      .delete(trainerWeekOverride)
      .where(
        and(eq(trainerWeekOverride.trainerId, trainerId), eq(trainerWeekOverride.weekStart, weekStart)),
      );
  }

  // --- Calendar / bookings ---

  async listCalendar(trainerId: string, from: Date, to: Date): Promise<BookingResponse[]> {
    const bookings = await this.db
      .select({
        id: booking.id,
        startsAt: booking.startsAt,
        endsAt: booking.endsAt,
        status: booking.status,
        draft: booking.draft,
        oneOff: booking.oneOff,
        gymId: booking.gymId,
        gymName: gym.name,
        createdAt: booking.createdAt,
      })
      .from(booking)
      .leftJoin(gym, eq(gym.id, booking.gymId))
      .where(
        and(
          eq(booking.trainerId, trainerId),
          eq(booking.status, 'scheduled'),
          lt(booking.startsAt, to),
          gt(booking.endsAt, from),
        ),
      )
      .orderBy(booking.startsAt);
    if (bookings.length === 0) return [];

    const participants = await this.db
      .select({
        bookingId: bookingParticipant.bookingId,
        clientId: bookingParticipant.clientId,
        status: bookingParticipant.status,
        name: user.name,
      })
      .from(bookingParticipant)
      .innerJoin(user, eq(user.id, bookingParticipant.clientId))
      .where(
        inArray(
          bookingParticipant.bookingId,
          bookings.map((row) => row.id),
        ),
      );

    // Effective work hours per booking's own week (schedule can differ week to week).
    const weekStarts = [...new Set(bookings.map((row) => this.isoDate(this.weekStartOf(row.startsAt))))];
    const workByWeek = new Map<string, WorkSlot[]>(
      await Promise.all(
        weekStarts.map(
          async (weekStart) =>
            [weekStart, (await this.getWorkHours(trainerId, weekStart)).effective] as const,
        ),
      ),
    );
    const reals = bookings.filter((row) => !row.draft);

    // Participants' availability (template + per-week overrides) for the "outside slot" badge.
    const bookedClientIds = [
      ...new Set(
        participants
          .filter((participant) => participant.status === 'booked')
          .map((participant) => participant.clientId),
      ),
    ];
    const availabilityByClient = new Map<string, WorkSlot[]>();
    const overridesByClientWeek = new Map<string, WorkSlot[]>();
    if (bookedClientIds.length > 0) {
      const templateRows = await this.db
        .select({
          clientId: availabilityRecurring.clientId,
          weekday: availabilityRecurring.weekday,
          startMin: availabilityRecurring.startMin,
          endMin: availabilityRecurring.endMin,
        })
        .from(availabilityRecurring)
        .where(inArray(availabilityRecurring.clientId, bookedClientIds));
      for (const row of templateRows) {
        const list = availabilityByClient.get(row.clientId) ?? [];
        list.push({ weekday: row.weekday, startMin: row.startMin, endMin: row.endMin });
        availabilityByClient.set(row.clientId, list);
      }
      const overrideRows = await this.db
        .select({
          clientId: availabilityWeekOverride.clientId,
          weekStart: availabilityWeekOverride.weekStart,
          slots: availabilityWeekOverride.slots,
        })
        .from(availabilityWeekOverride)
        .where(
          and(
            inArray(availabilityWeekOverride.clientId, bookedClientIds),
            inArray(availabilityWeekOverride.weekStart, weekStarts),
          ),
        );
      for (const row of overrideRows) {
        overridesByClientWeek.set(`${row.clientId}|${row.weekStart}`, row.slots);
      }
    }

    return bookings.map((row) => {
      const weekKey = this.isoDate(this.weekStartOf(row.startsAt));
      const effective = workByWeek.get(weekKey) ?? [];
      const outOfWork = !row.draft && !this.fitsWorkHours(effective, row.startsAt, row.endsAt);
      // Flag real bookings where a booked participant with marked availability no longer fits.
      const outsideAvailability =
        !row.draft &&
        participants.some((participant) => {
          if (participant.bookingId !== row.id || participant.status !== 'booked') return false;
          const clientSlots =
            overridesByClientWeek.get(`${participant.clientId}|${weekKey}`) ??
            availabilityByClient.get(participant.clientId) ??
            [];
          return (
            clientSlots.length > 0 && !this.fitsAvailability(clientSlots, row.startsAt, row.endsAt)
          );
        });
      const conflict =
        row.draft &&
        reals.some(
          (real) => real.startsAt < row.endsAt && real.endsAt > row.startsAt,
        );
      return {
        id: row.id,
        startsAt: row.startsAt.toISOString(),
        endsAt: row.endsAt.toISOString(),
        createdAt: row.createdAt.toISOString(),
        status: row.status,
        draft: row.draft,
        oneOff: row.oneOff,
        gymId: row.gymId,
        gymName: row.gymName ?? null,
        outOfWork,
        outsideAvailability,
        conflict,
        participants: participants
          .filter((participant) => participant.bookingId === row.id)
          .map((participant) => ({
            clientId: participant.clientId,
            name: participant.name,
            status: participant.status,
          })),
      };
    });
  }

  async listOutOfWork(trainerId: string): Promise<OutOfWorkItem[]> {
    const now = new Date();
    const horizon = new Date(now.getTime() + 28 * 86_400_000);
    const rows = await this.listCalendar(trainerId, now, horizon);
    const outOfWork = rows.filter((row) => row.outOfWork && !row.draft);
    return outOfWork.map((row) => ({
      bookingId: row.id,
      startsAt: row.startsAt,
      endsAt: row.endsAt,
      gymName: row.gymName,
      clientNames: row.participants.map((participant) => participant.name).join(', '),
    }));
  }

  async previewDrafts(trainerId: string, from: Date, to: Date): Promise<DraftPreviewClient[]> {
    const rows = await this.db
      .select({
        clientName: user.name,
        clientId: bookingParticipant.clientId,
        startsAt: booking.startsAt,
        gymName: gym.name,
      })
      .from(booking)
      .innerJoin(bookingParticipant, eq(bookingParticipant.bookingId, booking.id))
      .innerJoin(user, eq(user.id, bookingParticipant.clientId))
      .leftJoin(gym, eq(gym.id, booking.gymId))
      .where(
        and(
          eq(booking.trainerId, trainerId),
          eq(booking.draft, true),
          eq(booking.status, 'scheduled'),
          gt(booking.startsAt, from),
          lt(booking.startsAt, to),
        ),
      )
      .orderBy(user.name, booking.startsAt);

    const byClient = new Map<string, DraftPreviewClient>();
    for (const row of rows) {
      const entry = byClient.get(row.clientId) ?? { clientName: row.clientName, slots: [] };
      entry.slots.push({ startsAt: row.startsAt.toISOString(), gymName: row.gymName ?? null });
      byClient.set(row.clientId, entry);
    }
    return [...byClient.values()];
  }

  async createBooking(trainerId: string, payload: CreateBookingPayload): Promise<BookingResponse> {
    const startsAt = new Date(payload.startsAt);
    const endsAt = new Date(startsAt.getTime() + payload.durationMin * 60_000);
    if (startsAt.getTime() < Date.now()) {
      throw new BadRequestException('PAST_TIME');
    }

    const links = await this.db
      .select({ clientId: trainerClient.clientId })
      .from(trainerClient)
      .where(
        and(
          eq(trainerClient.trainerId, trainerId),
          inArray(trainerClient.clientId, payload.clientIds),
          inArray(trainerClient.status, ['active', 'ended']),
        ),
      );
    if (links.length !== payload.clientIds.length) {
      throw new BadRequestException('CLIENT_NOT_FOUND');
    }

    if (payload.gymId) {
      await this.requireGym(trainerId, payload.gymId);
    }
    // Overlap is allowed — the trainer decides; no hard conflict block.

    const created = await this.db.transaction(async (tx) => {
      const [row] = await tx
        .insert(booking)
        .values({ trainerId, gymId: payload.gymId ?? null, startsAt, endsAt, oneOff: payload.oneOff ?? false })
        .returning();
      await tx
        .insert(bookingParticipant)
        .values(payload.clientIds.map((clientId) => ({ bookingId: row.id, clientId })));
      // One-off sessions are paid separately — never debit the abonement.
      if (!payload.oneOff) {
        // Decrement pack per participant (can go into "debt" below zero — soft warning).
        // Same status set as the bookable-links check above, so every booked client
        // is debited and the later refund on delete/cancel stays symmetric.
        await tx
          .update(trainerClient)
          .set({ packRemaining: sql`${trainerClient.packRemaining} - 1` })
          .where(
            and(
              eq(trainerClient.trainerId, trainerId),
              inArray(trainerClient.clientId, payload.clientIds),
              inArray(trainerClient.status, ['active', 'ended']),
            ),
          );
      }
      return row;
    });
    if (!payload.oneOff) {
      await this.syncPackStatus(trainerId, payload.clientIds);
      await this.notifyPackLow(trainerId, payload.clientIds);
    }

    const results = await this.listCalendar(
      trainerId,
      new Date(created.startsAt.getTime() - 1),
      new Date(created.endsAt.getTime() + 1),
    );
    // Overlap is allowed, so the window may contain other bookings — return ours.
    return results.find((row) => row.id === created.id) ?? results[0];
  }

  async updateBooking(
    trainerId: string,
    bookingId: string,
    payload: UpdateBookingPayload,
  ): Promise<void> {
    const [existing] = await this.db
      .select()
      .from(booking)
      .where(
        and(eq(booking.id, bookingId), eq(booking.trainerId, trainerId), eq(booking.status, 'scheduled')),
      );
    if (!existing) {
      throw new NotFoundException('BOOKING_NOT_FOUND');
    }

    const startsAt = payload.startsAt ? new Date(payload.startsAt) : existing.startsAt;
    const durationMs = payload.durationMin
      ? payload.durationMin * 60_000
      : existing.endsAt.getTime() - existing.startsAt.getTime();
    const endsAt = new Date(startsAt.getTime() + durationMs);

    if (payload.gymId) {
      await this.requireGym(trainerId, payload.gymId);
    }
    // Overlap is allowed on move/resize too — no hard conflict block.

    const moved = payload.startsAt !== undefined && startsAt.getTime() !== existing.startsAt.getTime();
    const gymChanged = payload.gymId !== undefined && payload.gymId !== existing.gymId;

    await this.db
      .update(booking)
      .set({
        startsAt,
        endsAt,
        ...(payload.gymId !== undefined && { gymId: payload.gymId }),
        ...(gymChanged && { gymChanged: true }),
      })
      .where(eq(booking.id, bookingId));

    // Notify participants of a move or gym change (don't notify for pure resize).
    if (moved || gymChanged) {
      const participants = await this.db
        .select({ clientId: bookingParticipant.clientId })
        .from(bookingParticipant)
        .where(
          and(eq(bookingParticipant.bookingId, bookingId), eq(bookingParticipant.status, 'booked')),
        );
      if (participants.length > 0) {
        await this.db.insert(event).values(
          participants.map((participant) => ({
            userId: participant.clientId,
            kind: (gymChanged && !moved ? 'gym_changed' : 'rescheduled') as
              | 'gym_changed'
              | 'rescheduled',
            payload: {
              from: existing.startsAt.toISOString(),
              to: startsAt.toISOString(),
              gymChanged,
            },
          })),
        );
      }
    }
  }

  async deleteBooking(trainerId: string, bookingId: string): Promise<void> {
    const [existing] = await this.db
      .select({ id: booking.id, oneOff: booking.oneOff, draft: booking.draft })
      .from(booking)
      .where(and(eq(booking.id, bookingId), eq(booking.trainerId, trainerId)));
    if (!existing) {
      throw new NotFoundException('BOOKING_NOT_FOUND');
    }

    // Refund the abonement for still-booked participants (symmetric undo of the
    // decrement at creation) — unless it was a one-off/draft that never debited.
    let refunded: string[] = [];
    if (!existing.oneOff && !existing.draft) {
      const participants = await this.db
        .select({ clientId: bookingParticipant.clientId })
        .from(bookingParticipant)
        .where(
          and(eq(bookingParticipant.bookingId, bookingId), eq(bookingParticipant.status, 'booked')),
        );
      refunded = participants.map((participant) => participant.clientId);
      if (refunded.length > 0) {
        await this.db
          .update(trainerClient)
          .set({ packRemaining: sql`${trainerClient.packRemaining} + 1` })
          .where(
            and(eq(trainerClient.trainerId, trainerId), inArray(trainerClient.clientId, refunded)),
          );
      }
    }

    await this.db.delete(booking).where(eq(booking.id, bookingId));
    if (refunded.length > 0) await this.syncPackStatus(trainerId, refunded);
  }

  // --- Recurring availability (client) ---

  /** Recurring availability template (used by matching/autoplan when no week override applies). */
  async getAvailability(clientId: string): Promise<AvailabilityResponse> {
    const rows = await this.db
      .select({
        weekday: availabilityRecurring.weekday,
        startMin: availabilityRecurring.startMin,
        endMin: availabilityRecurring.endMin,
      })
      .from(availabilityRecurring)
      .where(eq(availabilityRecurring.clientId, clientId));
    return { slots: rows };
  }

  /** A specific week's availability: recurring template + that week's override + the effective set. */
  async getAvailabilityWeek(clientId: string, weekStart: string): Promise<AvailabilityWeekResponse> {
    const { slots: template } = await this.getAvailability(clientId);
    const [override] = await this.db
      .select({ slots: availabilityWeekOverride.slots })
      .from(availabilityWeekOverride)
      .where(
        and(
          eq(availabilityWeekOverride.clientId, clientId),
          eq(availabilityWeekOverride.weekStart, weekStart),
        ),
      );
    return { template, override: override?.slots ?? null, effective: override?.slots ?? template };
  }

  /** Effective availability for a week: the week's override if set, otherwise the recurring template. */
  async getEffectiveAvailability(clientId: string, weekStart: string): Promise<WorkSlot[]> {
    const [override] = await this.db
      .select({ slots: availabilityWeekOverride.slots })
      .from(availabilityWeekOverride)
      .where(
        and(
          eq(availabilityWeekOverride.clientId, clientId),
          eq(availabilityWeekOverride.weekStart, weekStart),
        ),
      );
    if (override) return override.slots;
    const { slots } = await this.getAvailability(clientId);
    return slots;
  }

  async updateAvailability(clientId: string, payload: UpdateAvailabilityPayload): Promise<void> {
    if (payload.scope === 'template') {
      // First-time marking (empty → non-empty) tells the trainers planning is unblocked.
      const [{ existing }] = await this.db
        .select({ existing: sql<number>`count(*)::int` })
        .from(availabilityRecurring)
        .where(eq(availabilityRecurring.clientId, clientId));
      await this.db.transaction(async (tx) => {
        await tx.delete(availabilityRecurring).where(eq(availabilityRecurring.clientId, clientId));
        if (payload.slots.length > 0) {
          await tx
            .insert(availabilityRecurring)
            .values(payload.slots.map((slot) => ({ clientId, ...slot })));
        }
      });
      if (existing === 0 && payload.slots.length > 0) {
        await this.notifyAvailabilityMarked(clientId);
      }
    } else {
      await this.db
        .insert(availabilityWeekOverride)
        .values({ clientId, weekStart: payload.scope, slots: payload.slots })
        .onConflictDoUpdate({
          target: [availabilityWeekOverride.clientId, availabilityWeekOverride.weekStart],
          set: { slots: payload.slots },
        });
    }
    await this.notifyAvailabilityNarrowed(clientId, payload.scope);
  }

  /** Delete a week override — the client falls back to their recurring template that week. */
  async resetAvailabilityWeek(clientId: string, weekStart: string): Promise<void> {
    await this.db
      .delete(availabilityWeekOverride)
      .where(
        and(
          eq(availabilityWeekOverride.clientId, clientId),
          eq(availabilityWeekOverride.weekStart, weekStart),
        ),
      );
  }

  /** Warn clients whose pack just hit a threshold after a debit: 2 left or empty. */
  private async notifyPackLow(trainerId: string, clientIds: string[]): Promise<void> {
    if (clientIds.length === 0) return;
    const rows = await this.db
      .select({ clientId: trainerClient.clientId, remaining: trainerClient.packRemaining })
      .from(trainerClient)
      .where(
        and(eq(trainerClient.trainerId, trainerId), inArray(trainerClient.clientId, clientIds)),
      );
    const hits = rows.filter((row) => row.remaining === 2 || row.remaining === 0);
    if (hits.length === 0) return;
    await this.db.insert(event).values(
      hits.map((hit) => ({
        userId: hit.clientId,
        kind: 'pack_low' as const,
        payload: { remaining: hit.remaining },
      })),
    );
  }

  /** The client marked availability for the first time — their trainers can now plan. */
  private async notifyAvailabilityMarked(clientId: string): Promise<void> {
    const links = await this.db
      .select({ trainerId: trainerClient.trainerId })
      .from(trainerClient)
      .where(
        and(
          eq(trainerClient.clientId, clientId),
          inArray(trainerClient.status, ['new', 'active', 'ended']),
        ),
      );
    if (links.length === 0) return;
    const [client] = await this.db
      .select({ name: user.name })
      .from(user)
      .where(eq(user.id, clientId));
    await this.db.insert(event).values(
      links.map((link) => ({
        userId: link.trainerId,
        kind: 'availability_marked' as const,
        payload: { clientName: client?.name ?? '' },
      })),
    );
  }

  /**
   * Upcoming booked sessions that do not fit the client's (effective, per-week)
   * availability. `candidate` replaces the edited scope's stored slots — that is
   * the dry-run the client sees BEFORE applying a change. Scoped to one week for
   * an override change.
   */
  private async collectDroppedBookings(
    clientId: string,
    scope: 'template' | string,
    candidate?: WorkSlot[],
  ): Promise<Array<{ bookingId: string; startsAt: Date; endsAt: Date; trainerId: string; trainerName: string }>> {
    const conditions = [
      eq(bookingParticipant.clientId, clientId),
      eq(bookingParticipant.status, 'booked'),
      eq(booking.status, 'scheduled'),
      eq(booking.draft, false),
      gt(booking.startsAt, new Date()),
    ];
    if (scope !== 'template') {
      const weekStartDate = new Date(`${scope}T00:00:00Z`);
      const weekEndDate = new Date(weekStartDate.getTime() + 7 * 86_400_000);
      conditions.push(gte(booking.startsAt, weekStartDate), lt(booking.startsAt, weekEndDate));
    }
    const upcoming = await this.db
      .select({
        bookingId: booking.id,
        trainerId: booking.trainerId,
        trainerName: user.name,
        startsAt: booking.startsAt,
        endsAt: booking.endsAt,
      })
      .from(bookingParticipant)
      .innerJoin(booking, eq(booking.id, bookingParticipant.bookingId))
      .innerJoin(user, eq(user.id, booking.trainerId))
      .where(and(...conditions))
      .orderBy(booking.startsAt);
    if (upcoming.length === 0) return [];

    let { slots: template } = await this.getAvailability(clientId);
    const overrideRows = await this.db
      .select({
        weekStart: availabilityWeekOverride.weekStart,
        slots: availabilityWeekOverride.slots,
      })
      .from(availabilityWeekOverride)
      .where(eq(availabilityWeekOverride.clientId, clientId));
    const overrides = new Map(overrideRows.map((row) => [row.weekStart, row.slots]));
    if (candidate) {
      if (scope === 'template') template = candidate;
      else overrides.set(scope, candidate);
    }

    return upcoming.filter((row) => {
      const effective = overrides.get(this.isoDate(this.weekStartOf(row.startsAt))) ?? template;
      return !this.fitsAvailability(effective, row.startsAt, row.endsAt);
    });
  }

  /** Dry-run for the client's "confirm availability change" sheet. */
  async getAvailabilityImpact(
    clientId: string,
    payload: UpdateAvailabilityPayload,
  ): Promise<AvailabilityImpactResponse> {
    const dropped = await this.collectDroppedBookings(clientId, payload.scope, payload.slots);
    return {
      dropped: dropped.map((row) => ({
        bookingId: row.bookingId,
        startsAt: row.startsAt.toISOString(),
        endsAt: row.endsAt.toISOString(),
        trainerName: row.trainerName,
      })),
    };
  }

  /**
   * After an availability change, notify each affected trainer with ONE aggregated
   * event carrying how many of their sessions fell outside the new availability.
   */
  private async notifyAvailabilityNarrowed(clientId: string, scope: 'template' | string): Promise<void> {
    const dropped = await this.collectDroppedBookings(clientId, scope);
    if (dropped.length === 0) return;
    const droppedByTrainer = new Map<string, number>();
    for (const row of dropped) {
      droppedByTrainer.set(row.trainerId, (droppedByTrainer.get(row.trainerId) ?? 0) + 1);
    }

    const [client] = await this.db
      .select({ name: user.name })
      .from(user)
      .where(eq(user.id, clientId));
    await this.db.insert(event).values(
      [...droppedByTrainer.entries()].map(([trainerId, count]) => ({
        userId: trainerId,
        kind: 'availability_narrowed' as const,
        payload: { clientName: client?.name ?? '', count },
      })),
    );
  }

  async getClientAvailabilitySlots(
    trainerId: string,
    clientId: string,
  ): Promise<AvailabilityResponse> {
    await this.requireActiveLink(trainerId, clientId);
    return this.getAvailability(clientId);
  }

  /** Client's busy blocks across ALL trainers, shown to the trainer without details. */
  async getClientBusy(
    trainerId: string,
    clientId: string,
    from: Date,
    to: Date,
  ): Promise<ClientBusyBlock[]> {
    await this.requireActiveLink(trainerId, clientId);
    const rows = await this.db
      .select({ startsAt: booking.startsAt, endsAt: booking.endsAt })
      .from(bookingParticipant)
      .innerJoin(booking, eq(booking.id, bookingParticipant.bookingId))
      .where(
        and(
          eq(bookingParticipant.clientId, clientId),
          eq(bookingParticipant.status, 'booked'),
          eq(booking.status, 'scheduled'),
          ne(booking.trainerId, trainerId),
          lt(booking.startsAt, to),
          gt(booking.endsAt, from),
        ),
      )
      .orderBy(booking.startsAt);
    return rows.map((row) => ({
      startsAt: row.startsAt.toISOString(),
      endsAt: row.endsAt.toISOString(),
    }));
  }

  /** Suggest slots where selected clients are free (booking flow C): green = all, yellow = partial. */
  async getSuggestions(
    trainerId: string,
    clientIds: string[],
    durationMin: number,
    from: Date,
    to: Date,
  ): Promise<SlotSuggestion[]> {
    for (const clientId of clientIds) await this.requireActiveLink(trainerId, clientId);

    // Names for "who's missing" on yellow slots.
    const nameRows = await this.db
      .select({ id: user.id, name: user.name })
      .from(user)
      .where(inArray(user.id, clientIds));
    const nameById = new Map(nameRows.map((row) => [row.id, row.name]));

    // Each client's availability (template + per-week overrides) + their cross-trainer busy blocks.
    const clientData = await Promise.all(
      clientIds.map(async (clientId) => {
        const { slots: template } = await this.getAvailability(clientId);
        const overrideRows = await this.db
          .select({
            weekStart: availabilityWeekOverride.weekStart,
            slots: availabilityWeekOverride.slots,
          })
          .from(availabilityWeekOverride)
          .where(eq(availabilityWeekOverride.clientId, clientId));
        const overrides = new Map(overrideRows.map((row) => [row.weekStart, row.slots]));
        const busy = await this.db
          .select({ startsAt: booking.startsAt, endsAt: booking.endsAt })
          .from(bookingParticipant)
          .innerJoin(booking, eq(booking.id, bookingParticipant.bookingId))
          .where(
            and(
              eq(bookingParticipant.clientId, clientId),
              eq(bookingParticipant.status, 'booked'),
              eq(booking.status, 'scheduled'),
              lt(booking.startsAt, to),
              gt(booking.endsAt, from),
            ),
          );
        return {
          clientId,
          template,
          overrides,
          busy: busy.map((row) => ({ start: row.startsAt.getTime(), end: row.endsAt.getTime() })),
        };
      }),
    );

    // Trainer's own busy + effective work hours per week.
    const trainerBusy = (
      await this.db
        .select({ startsAt: booking.startsAt, endsAt: booking.endsAt })
        .from(booking)
        .where(
          and(
            eq(booking.trainerId, trainerId),
            eq(booking.status, 'scheduled'),
            lt(booking.startsAt, to),
            gt(booking.endsAt, from),
          ),
        )
    ).map((row) => ({ start: row.startsAt.getTime(), end: row.endsAt.getTime() }));

    const weekStarts = new Map<string, WorkSlot[]>();
    const durationMs = durationMin * 60_000;
    const stepMs = 30 * 60_000;
    const now = Date.now();

    const green: SlotSuggestion[] = [];
    const yellow: SlotSuggestion[] = [];

    for (let t = Math.max(from.getTime(), now); t + durationMs <= to.getTime(); t += stepMs) {
      const start = new Date(Math.ceil(t / stepMs) * stepMs);
      const end = new Date(start.getTime() + durationMs);

      // Trainer work hours (cache per week) + trainer free.
      const wkKey = this.isoDate(this.weekStartOf(start));
      if (!weekStarts.has(wkKey)) {
        weekStarts.set(wkKey, (await this.getWorkHours(trainerId, wkKey)).effective);
      }
      if (!this.fitsWorkHours(weekStarts.get(wkKey)!, start, end)) continue;
      if (trainerBusy.some((b) => b.start < end.getTime() && b.end > start.getTime())) continue;

      const missing: string[] = [];
      for (const client of clientData) {
        const effective = client.overrides.get(wkKey) ?? client.template;
        const available =
          this.fitsAvailability(effective, start, end) &&
          !client.busy.some((b) => b.start < end.getTime() && b.end > start.getTime());
        if (!available) missing.push(nameById.get(client.clientId) ?? '');
      }
      if (missing.length === clientData.length) continue; // nobody free — skip

      const suggestion: SlotSuggestion = {
        startsAt: start.toISOString(),
        endsAt: end.toISOString(),
        full: missing.length === 0,
        missingNames: missing,
      };
      (missing.length === 0 ? green : yellow).push(suggestion);
      if (green.length >= 40) break;
    }

    return [...green, ...yellow.slice(0, 20)];
  }

  // --- Client-facing bookings ---

  async listClientBookings(clientId: string, from: Date, to: Date): Promise<ClientBookingResponse[]> {
    const rows = await this.db
      .select({
        id: booking.id,
        startsAt: booking.startsAt,
        endsAt: booking.endsAt,
        status: booking.status,
        trainerName: user.name,
        gymName: gym.name,
        gymChanged: booking.gymChanged,
        oneOff: booking.oneOff,
        canceling: sql<boolean>`exists (select 1 from ${cancelRequest} cr where cr.booking_id = ${booking.id} and cr.client_id = ${clientId} and cr.status = 'pending')`,
      })
      .from(bookingParticipant)
      .innerJoin(booking, eq(booking.id, bookingParticipant.bookingId))
      .innerJoin(user, eq(user.id, booking.trainerId))
      .leftJoin(gym, eq(gym.id, booking.gymId))
      .where(
        and(
          eq(bookingParticipant.clientId, clientId),
          eq(bookingParticipant.status, 'booked'),
          eq(booking.status, 'scheduled'),
          eq(booking.draft, false),
          lt(booking.startsAt, to),
          gt(booking.endsAt, from),
        ),
      )
      .orderBy(booking.startsAt);

    const { slots: template } = await this.getAvailability(clientId);
    const overrideRows = await this.db
      .select({
        weekStart: availabilityWeekOverride.weekStart,
        slots: availabilityWeekOverride.slots,
      })
      .from(availabilityWeekOverride)
      .where(eq(availabilityWeekOverride.clientId, clientId));
    const overrides = new Map(overrideRows.map((row) => [row.weekStart, row.slots]));
    return rows.map((row) => ({
      id: row.id,
      startsAt: row.startsAt.toISOString(),
      endsAt: row.endsAt.toISOString(),
      status: row.status,
      trainerName: row.trainerName,
      gymName: row.gymName ?? null,
      gymChanged: row.gymChanged,
      oneOff: row.oneOff,
      outsideAvailability: !this.fitsAvailability(
        overrides.get(this.isoDate(this.weekStartOf(row.startsAt))) ?? template,
        row.startsAt,
        row.endsAt,
      ),
      canceling: row.canceling,
    }));
  }

  // --- Cancellation ---

  async requestCancel(clientId: string, bookingId: string): Promise<CancelResult> {
    let refundedTrainerId: string | null = null;
    const result = await this.db.transaction(async (tx) => {
      const [participant] = await tx
        .select({
          participantId: bookingParticipant.id,
          status: bookingParticipant.status,
          trainerId: booking.trainerId,
          startsAt: booking.startsAt,
          bookingStatus: booking.status,
        })
        .from(bookingParticipant)
        .innerJoin(booking, eq(booking.id, bookingParticipant.bookingId))
        .where(
          and(
            eq(bookingParticipant.bookingId, bookingId),
            eq(bookingParticipant.clientId, clientId),
            // Drafts are invisible to clients and never debited — not cancelable.
            eq(booking.draft, false),
          ),
        );
      if (!participant || participant.bookingStatus !== 'scheduled' || participant.status !== 'booked') {
        throw new NotFoundException('BOOKING_NOT_FOUND');
      }
      if (participant.startsAt.getTime() < Date.now()) {
        throw new BadRequestException('PAST_TIME');
      }

      const [settings] = await tx
        .select({ windowHours: trainerSettings.cancellationWindowHours })
        .from(trainerSettings)
        .where(eq(trainerSettings.trainerId, participant.trainerId));
      const windowHours = settings?.windowHours ?? 12;
      const withinWindow =
        participant.startsAt.getTime() - Date.now() >= windowHours * 60 * 60 * 1000;

      if (withinWindow) {
        // Client cancels freely: refund pack, remove participant, notify trainer.
        await tx
          .update(bookingParticipant)
          .set({ status: 'canceled', canceledAt: new Date() })
          .where(eq(bookingParticipant.id, participant.participantId));
        await tx
          .update(trainerClient)
          .set({ packRemaining: sql`${trainerClient.packRemaining} + 1` })
          .where(
            and(
              eq(trainerClient.trainerId, participant.trainerId),
              eq(trainerClient.clientId, clientId),
            ),
          );
        const [client] = await tx.select({ name: user.name }).from(user).where(eq(user.id, clientId));
        await tx.insert(event).values({
          userId: participant.trainerId,
          kind: 'client_canceled',
          payload: { clientName: client?.name ?? '', startsAt: participant.startsAt.toISOString() },
        });
        refundedTrainerId = participant.trainerId;
        return { canceled: true };
      }

      // Out of window: request goes to trainer.
      await tx
        .insert(cancelRequest)
        .values({ bookingId, clientId, trainerId: participant.trainerId, withinWindow: false });
      return { canceled: false };
    });
    if (refundedTrainerId) await this.syncPackStatus(refundedTrainerId, [clientId]);
    return result;
  }

  async listCancelRequests(trainerId: string): Promise<CancelRequestResponse[]> {
    const rows = await this.db
      .select({
        id: cancelRequest.id,
        bookingId: cancelRequest.bookingId,
        withinWindow: cancelRequest.withinWindow,
        createdAt: cancelRequest.createdAt,
        startsAt: booking.startsAt,
        clientName: user.name,
      })
      .from(cancelRequest)
      .innerJoin(booking, eq(booking.id, cancelRequest.bookingId))
      .innerJoin(user, eq(user.id, cancelRequest.clientId))
      .where(and(eq(cancelRequest.trainerId, trainerId), eq(cancelRequest.status, 'pending')))
      .orderBy(desc(cancelRequest.createdAt));
    return rows.map((row) => ({
      id: row.id,
      bookingId: row.bookingId,
      clientName: row.clientName,
      startsAt: row.startsAt.toISOString(),
      withinWindow: row.withinWindow,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async resolveCancelRequest(
    trainerId: string,
    requestId: string,
    action: 'approve' | 'reject' | 'reschedule',
  ): Promise<{ bookingId: string }> {
    let refundedClientId: string | null = null;
    const result = await this.db.transaction(async (tx) => {
      const [request] = await tx
        .select()
        .from(cancelRequest)
        .where(
          and(
            eq(cancelRequest.id, requestId),
            eq(cancelRequest.trainerId, trainerId),
            eq(cancelRequest.status, 'pending'),
          ),
        );
      if (!request) {
        throw new NotFoundException('REQUEST_NOT_FOUND');
      }

      const [participant] = await tx
        .select({ id: bookingParticipant.id, startsAt: booking.startsAt })
        .from(bookingParticipant)
        .innerJoin(booking, eq(booking.id, bookingParticipant.bookingId))
        .where(
          and(
            eq(bookingParticipant.bookingId, request.bookingId),
            eq(bookingParticipant.clientId, request.clientId),
          ),
        );

      if (action === 'approve') {
        // Not charged: refund pack, cancel participant.
        if (participant) {
          await tx
            .update(bookingParticipant)
            .set({ status: 'canceled', canceledAt: new Date() })
            .where(eq(bookingParticipant.id, participant.id));
        }
        await tx
          .update(trainerClient)
          .set({ packRemaining: sql`${trainerClient.packRemaining} + 1` })
          .where(
            and(eq(trainerClient.trainerId, trainerId), eq(trainerClient.clientId, request.clientId)),
          );
        await tx.insert(event).values({
          userId: request.clientId,
          kind: 'cancel_approved',
          payload: { startsAt: participant?.startsAt.toISOString() ?? null },
        });
        refundedClientId = request.clientId;
      } else if (action === 'reject') {
        // Late cancel charged: mark late_canceled, pack stays spent.
        if (participant) {
          await tx
            .update(bookingParticipant)
            .set({ status: 'late_canceled', canceledAt: new Date() })
            .where(eq(bookingParticipant.id, participant.id));
        }
        await tx.insert(event).values({
          userId: request.clientId,
          kind: 'cancel_rejected',
          payload: { startsAt: participant?.startsAt.toISOString() ?? null },
        });
      } else {
        // Reschedule: session stays booked, trainer will move it. Not charged twice.
        await tx.insert(event).values({
          userId: request.clientId,
          kind: 'cancel_rescheduled',
          payload: { startsAt: participant?.startsAt.toISOString() ?? null },
        });
      }

      await tx
        .update(cancelRequest)
        .set({
          status:
            action === 'approve' ? 'approved' : action === 'reject' ? 'rejected' : 'rescheduled',
          resolvedAt: new Date(),
        })
        .where(eq(cancelRequest.id, requestId));

      return { bookingId: request.bookingId };
    });
    if (refundedClientId) await this.syncPackStatus(trainerId, [refundedClientId]);
    return result;
  }

  async setParticipantStatus(
    trainerId: string,
    bookingId: string,
    clientId: string,
    status: 'booked' | 'attended' | 'late_canceled' | 'canceled',
  ): Promise<void> {
    const [row] = await this.db
      .select({ id: bookingParticipant.id })
      .from(bookingParticipant)
      .innerJoin(booking, eq(booking.id, bookingParticipant.bookingId))
      .where(
        and(
          eq(bookingParticipant.bookingId, bookingId),
          eq(bookingParticipant.clientId, clientId),
          eq(booking.trainerId, trainerId),
        ),
      );
    if (!row) throw new NotFoundException('PARTICIPANT_NOT_FOUND');
    await this.db
      .update(bookingParticipant)
      .set({ status, canceledAt: status === 'canceled' || status === 'late_canceled' ? new Date() : null })
      .where(eq(bookingParticipant.id, row.id));
  }

  // --- Event feed ---

  async listEvents(userId: string): Promise<EventResponse[]> {
    const rows = await this.db
      .select()
      .from(event)
      .where(eq(event.userId, userId))
      .orderBy(desc(event.createdAt))
      .limit(50);
    return rows.map((row) => ({
      id: row.id,
      kind: row.kind,
      payload: row.payload,
      read: row.read,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async markEventsRead(userId: string): Promise<void> {
    await this.db.update(event).set({ read: true }).where(eq(event.userId, userId));
  }

  // --- Draft planning ---

  async getDraftSummary(trainerId: string, from: Date, to: Date): Promise<DraftSummary> {
    const [{ count }] = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(booking)
      .where(
        and(
          eq(booking.trainerId, trainerId),
          eq(booking.draft, true),
          eq(booking.status, 'scheduled'),
          gt(booking.startsAt, from),
          lt(booking.startsAt, to),
        ),
      );
    return { draftCount: count ?? 0 };
  }

  async planWeek(trainerId: string, weekStart: string): Promise<AutoplanResult> {
    const weekStartDate = new Date(`${weekStart}T00:00:00Z`);
    const weekEndDate = new Date(weekStartDate.getTime() + 7 * 86_400_000);
    const now = new Date();

    const workHours = await this.getWorkHours(trainerId, weekStart);
    const effective = workHours.effective;

    const [firstGym] = await this.db
      .select({ id: gym.id })
      .from(gym)
      .where(eq(gym.trainerId, trainerId))
      .orderBy(gym.createdAt)
      .limit(1);
    const defaultGymId = firstGym?.id ?? null;

    // Active clients with plan and pack.
    const clients = await this.db
      .select({
        clientId: trainerClient.clientId,
        name: user.name,
        planPerWeek: trainerClient.planPerWeek,
        durationMin: trainerClient.sessionDurationMin,
        packRemaining: trainerClient.packRemaining,
      })
      .from(trainerClient)
      .innerJoin(user, eq(user.id, trainerClient.clientId))
      .where(and(eq(trainerClient.trainerId, trainerId), eq(trainerClient.status, 'active')));

    // Trainer's existing bookings in the week (real + drafts) as busy intervals.
    const existing = await this.db
      .select({ startsAt: booking.startsAt, endsAt: booking.endsAt })
      .from(booking)
      .where(
        and(
          eq(booking.trainerId, trainerId),
          eq(booking.status, 'scheduled'),
          lt(booking.startsAt, weekEndDate),
          gt(booking.endsAt, weekStartDate),
        ),
      );
    const busy: Interval[] = existing.map((row) => ({
      start: row.startsAt.getTime(),
      end: row.endsAt.getTime(),
    }));

    // Done-this-week per client (real bookings only).
    const doneRows = await this.db
      .select({
        clientId: bookingParticipant.clientId,
        done: sql<number>`count(*)::int`,
      })
      .from(bookingParticipant)
      .innerJoin(booking, eq(booking.id, bookingParticipant.bookingId))
      .where(
        and(
          eq(booking.trainerId, trainerId),
          eq(booking.status, 'scheduled'),
          eq(booking.draft, false),
          eq(bookingParticipant.status, 'booked'),
          lt(booking.startsAt, weekEndDate),
          gt(booking.startsAt, weekStartDate),
        ),
      )
      .groupBy(bookingParticipant.clientId);
    const doneByClient = new Map(doneRows.map((row) => [row.clientId, row.done]));

    const unplaced: AutoplanResult['unplaced'] = [];
    let placed = 0;

    for (const client of clients) {
      const done = doneByClient.get(client.clientId) ?? 0;
      const need = Math.min(client.planPerWeek - done, client.packRemaining);
      if (need <= 0) {
        if (client.packRemaining <= 0 && client.planPerWeek - done > 0) {
          unplaced.push({ clientName: client.name, reason: 'pack_empty', planned: 0, needed: client.planPerWeek - done });
        }
        continue;
      }

      const availSlots = await this.getEffectiveAvailability(client.clientId, weekStart);
      if (availSlots.length === 0) {
        unplaced.push({ clientName: client.name, reason: 'no_availability', planned: 0, needed: need });
        continue;
      }

      // Weekdays where the client already has a session this week (max 1/day).
      const clientBookings = await this.db
        .select({ startsAt: booking.startsAt })
        .from(bookingParticipant)
        .innerJoin(booking, eq(booking.id, bookingParticipant.bookingId))
        .where(
          and(
            eq(bookingParticipant.clientId, client.clientId),
            eq(booking.trainerId, trainerId),
            eq(booking.status, 'scheduled'),
            lt(booking.startsAt, weekEndDate),
            gt(booking.startsAt, weekStartDate),
          ),
        );
      const occupiedWeekdays = new Set(clientBookings.map((row) => weekdayOf(row.startsAt)));

      const durationMs = client.durationMin * 60_000;
      let clientPlaced = 0;

      // Try each weekday once (max 1/day, skip days the client is already booked).
      for (let weekday = 0; weekday < 7 && clientPlaced < need; weekday++) {
        if (occupiedWeekdays.has(weekday)) continue;
        const dayStart = new Date(weekStartDate.getTime() + weekday * 86_400_000);
        if (dayStart.getTime() < now.getTime() - 86_400_000) continue;

        const dayWork = this.slotsToIntervals(effective, weekday, dayStart);
        const dayAvail = this.slotsToIntervals(availSlots, weekday, dayStart);
        if (dayWork.length === 0 || dayAvail.length === 0) continue;

        const overlap = intersectIntervals(dayWork, dayAvail);
        const free = subtractIntervals(
          overlap.map((interval) => ({
            start: Math.max(interval.start, now.getTime()),
            end: interval.end,
          })).filter((interval) => interval.end > interval.start),
          busy,
        );
        const slot = firstSlot(free, durationMs, 30 * 60_000);
        if (!slot) continue;

        await this.db.transaction(async (tx) => {
          const [row] = await tx
            .insert(booking)
            .values({
              trainerId,
              gymId: defaultGymId,
              startsAt: new Date(slot.start),
              endsAt: new Date(slot.end),
              draft: true,
            })
            .returning({ id: booking.id });
          await tx
            .insert(bookingParticipant)
            .values({ bookingId: row.id, clientId: client.clientId });
        });
        busy.push({ start: slot.start, end: slot.end });
        clientPlaced++;
        placed++;
      }

      if (clientPlaced === 0) {
        unplaced.push({ clientName: client.name, reason: 'no_overlap', planned: 0, needed: need });
      } else if (clientPlaced < need) {
        unplaced.push({ clientName: client.name, reason: 'partial', planned: clientPlaced, needed: need });
      }
    }

    return { placed, unplaced };
  }

  async confirmDrafts(trainerId: string, weekStart: string): Promise<void> {
    const weekStartDate = new Date(`${weekStart}T00:00:00Z`);
    const weekEndDate = new Date(weekStartDate.getTime() + 7 * 86_400_000);

    const confirmedClientIds = await this.db.transaction(async (tx) => {
      const drafts = await tx
        .select({ id: booking.id })
        .from(booking)
        .where(
          and(
            eq(booking.trainerId, trainerId),
            eq(booking.draft, true),
            eq(booking.status, 'scheduled'),
            gt(booking.startsAt, weekStartDate),
            lt(booking.startsAt, weekEndDate),
          ),
        );
      if (drafts.length === 0) return [] as string[];
      const draftIds = drafts.map((row) => row.id);

      await tx.update(booking).set({ draft: false }).where(inArray(booking.id, draftIds));

      // Decrement pack for each participant of confirmed drafts.
      const participants = await tx
        .select({ clientId: bookingParticipant.clientId })
        .from(bookingParticipant)
        .where(inArray(bookingParticipant.bookingId, draftIds));
      for (const participant of participants) {
        await tx
          .update(trainerClient)
          .set({ packRemaining: sql`${trainerClient.packRemaining} - 1` })
          .where(
            and(
              eq(trainerClient.trainerId, trainerId),
              eq(trainerClient.clientId, participant.clientId),
            ),
          );
      }

      // One aggregated notification per client with all their newly-sent slots.
      const byClient = new Set(participants.map((participant) => participant.clientId));
      if (byClient.size > 0) {
        await tx.insert(event).values(
          [...byClient].map((clientId) => ({
            userId: clientId,
            kind: 'schedule_sent' as const,
            payload: {},
          })),
        );
      }
      return [...byClient];
    });
    await this.syncPackStatus(trainerId, confirmedClientIds);
    await this.notifyPackLow(trainerId, confirmedClientIds);
  }

  async resetDrafts(trainerId: string, weekStart: string): Promise<void> {
    const weekStartDate = new Date(`${weekStart}T00:00:00Z`);
    const weekEndDate = new Date(weekStartDate.getTime() + 7 * 86_400_000);
    await this.db
      .delete(booking)
      .where(
        and(
          eq(booking.trainerId, trainerId),
          eq(booking.draft, true),
          gt(booking.startsAt, weekStartDate),
          lt(booking.startsAt, weekEndDate),
        ),
      );
  }

  // --- Helpers ---

  /** Convert weekday work slots into absolute-timestamp intervals for a given day. */
  private slotsToIntervals(slots: WorkSlot[], weekday: number, dayStart: Date): Interval[] {
    const base = new Date(dayStart);
    base.setUTCHours(0, 0, 0, 0);
    return slots
      .filter((slot) => slot.weekday === weekday)
      .map((slot) => ({
        start: base.getTime() + slot.startMin * 60_000,
        end: base.getTime() + slot.endMin * 60_000,
      }));
  }

  /** True when [startsAt, endsAt) fits entirely inside the recurring availability slots. */
  private fitsAvailability(slots: WorkSlot[], startsAt: Date, endsAt: Date): boolean {
    const weekday = weekdayOf(startsAt);
    const startMin = minutesOfDay(startsAt);
    // Compute end relative to start's day so a session ending at 24:00 reads as 1440, not 0.
    const endMin = startMin + Math.round((endsAt.getTime() - startsAt.getTime()) / 60_000);
    return slots.some(
      (slot) => slot.weekday === weekday && slot.startMin <= startMin && slot.endMin >= endMin,
    );
  }

  /** Same fit test against trainer work-hour slots (empty schedule = no restriction). */
  private fitsWorkHours(slots: WorkSlot[], startsAt: Date, endsAt: Date): boolean {
    if (slots.length === 0) return true;
    return this.fitsAvailability(slots, startsAt, endsAt);
  }

  private isoDate(date: Date): string {
    return date.toISOString().slice(0, 10);
  }

  private weekStartOf(date: Date): Date {
    const monday = new Date(date);
    monday.setUTCHours(0, 0, 0, 0);
    monday.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
    return monday;
  }

  /** pack==0 → ended; pack>0 restores active. Keeps client status in sync with the pack. */
  private async syncPackStatus(trainerId: string, clientIds: string[]): Promise<void> {
    if (clientIds.length === 0) return;
    await this.db
      .update(trainerClient)
      .set({ status: 'ended' })
      .where(
        and(
          eq(trainerClient.trainerId, trainerId),
          inArray(trainerClient.clientId, clientIds),
          eq(trainerClient.status, 'active'),
          sql`${trainerClient.packRemaining} <= 0`,
        ),
      );
    await this.db
      .update(trainerClient)
      .set({ status: 'active' })
      .where(
        and(
          eq(trainerClient.trainerId, trainerId),
          inArray(trainerClient.clientId, clientIds),
          eq(trainerClient.status, 'ended'),
          sql`${trainerClient.packRemaining} > 0`,
        ),
      );
  }

  private async requireActiveLink(trainerId: string, clientId: string): Promise<void> {
    const [link] = await this.db
      .select({ id: trainerClient.id })
      .from(trainerClient)
      .where(
        and(
          eq(trainerClient.trainerId, trainerId),
          eq(trainerClient.clientId, clientId),
          inArray(trainerClient.status, ['new', 'active', 'ended']),
        ),
      );
    if (!link) {
      throw new NotFoundException('CLIENT_NOT_FOUND');
    }
  }

  private async requireGym(trainerId: string, gymId: string): Promise<void> {
    const [row] = await this.db
      .select({ id: gym.id })
      .from(gym)
      .where(and(eq(gym.id, gymId), eq(gym.trainerId, trainerId)));
    if (!row) {
      throw new NotFoundException('GYM_NOT_FOUND');
    }
  }

}
