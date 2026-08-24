import { randomBytes } from 'node:crypto';
import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, desc, eq, gt, inArray, sql } from 'drizzle-orm';
import type {
  AcceptInvitePayload,
  ApproveClientPayload,
  ClientDetailResponse,
  ClientListItem,
  CreateNotePayload,
  InviteResponse,
  NoteResponse,
  PublicInviteInfo,
  TrainerLinkItem,
  TrainerSettingsResponse,
  UpdateClientPayload,
  UpdateNotePayload,
  UpdateTrainerSettingsPayload,
} from '@fitness/shared';
import { DRIZZLE, type Database } from '../database/database.module';
import {
  booking,
  bookingParticipant,
  clientIntake,
  event,
  invite,
  onboardingRun,
  trainerClient,
  trainerNote,
  trainerSettings,
  user,
} from '../database/schema';

const INVITE_TTL_DAYS = 7;

/** Current UTC week bounds — all wall-clock math in the API is UTC by convention. */
function weekBounds(): { start: string; end: string } {
  const now = new Date();
  const day = (now.getUTCDay() + 6) % 7;
  const monday = new Date(now);
  monday.setUTCDate(now.getUTCDate() - day);
  monday.setUTCHours(0, 0, 0, 0);
  const nextMonday = new Date(monday);
  nextMonday.setUTCDate(monday.getUTCDate() + 7);
  return { start: monday.toISOString(), end: nextMonday.toISOString() };
}

@Injectable()
export class WorkspaceService {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  async getSettings(trainerId: string): Promise<TrainerSettingsResponse> {
    const [existing] = await this.db
      .select()
      .from(trainerSettings)
      .where(eq(trainerSettings.trainerId, trainerId));
    if (existing) {
      return this.mapSettings(existing);
    }
    const [created] = await this.db
      .insert(trainerSettings)
      .values({ trainerId })
      .onConflictDoNothing()
      .returning();
    return this.mapSettings(
      created ?? { cancellationWindowHours: 12, defaultSessionDurationMin: 60 },
    );
  }

  async updateSettings(
    trainerId: string,
    payload: UpdateTrainerSettingsPayload,
  ): Promise<TrainerSettingsResponse> {
    await this.getSettings(trainerId);
    const [updated] = await this.db
      .update(trainerSettings)
      .set(payload)
      .where(eq(trainerSettings.trainerId, trainerId))
      .returning();
    return this.mapSettings(updated);
  }

  async createInvite(trainerId: string, contactEmail?: string): Promise<InviteResponse> {
    const token = randomBytes(24).toString('base64url');
    const expiresAt = new Date(Date.now() + INVITE_TTL_DAYS * 24 * 60 * 60 * 1000);
    const [row] = await this.db
      .insert(invite)
      .values({ trainerId, token, expiresAt, contactEmail: contactEmail?.toLowerCase() ?? null })
      .returning();
    return this.mapInvite(row);
  }

  async listInvites(trainerId: string): Promise<InviteResponse[]> {
    const rows = await this.db
      .select()
      .from(invite)
      .where(and(eq(invite.trainerId, trainerId), eq(invite.status, 'pending')))
      .orderBy(desc(invite.createdAt))
      .limit(20);
    return rows.map((row) => this.mapInvite(row));
  }

  async revokeInvite(trainerId: string, inviteId: string): Promise<void> {
    const [updated] = await this.db
      .update(invite)
      .set({ status: 'revoked' })
      .where(
        and(eq(invite.id, inviteId), eq(invite.trainerId, trainerId), eq(invite.status, 'pending')),
      )
      .returning({ id: invite.id });
    if (!updated) {
      throw new NotFoundException('INVITE_NOT_FOUND');
    }
  }

  async getPublicInviteInfo(token: string, userId?: string): Promise<PublicInviteInfo> {
    const [row] = await this.db
      .select({
        trainerId: invite.trainerId,
        status: invite.status,
        expiresAt: invite.expiresAt,
        trainerName: user.name,
      })
      .from(invite)
      .innerJoin(user, eq(user.id, invite.trainerId))
      .where(eq(invite.token, token));
    if (!row) {
      throw new NotFoundException('INVITE_NOT_FOUND');
    }

    const expired = row.status === 'pending' && row.expiresAt.getTime() < Date.now();
    let alreadyLinked = false;
    if (userId) {
      const [link] = await this.db
        .select({ id: trainerClient.id })
        .from(trainerClient)
        .where(
          and(
            eq(trainerClient.trainerId, row.trainerId),
            eq(trainerClient.clientId, userId),
            inArray(trainerClient.status, ['new', 'active', 'ended']),
          ),
        );
      alreadyLinked = Boolean(link);
    }

    return {
      trainerName: row.trainerName,
      status: expired ? 'expired' : row.status,
      alreadyLinked,
    };
  }

  async acceptInvite(token: string, userId: string, payload: AcceptInvitePayload): Promise<void> {
    await this.db.transaction(async (tx) => {
      const [row] = await tx.select().from(invite).where(eq(invite.token, token));
      if (!row) {
        throw new NotFoundException('INVITE_NOT_FOUND');
      }
      if (row.status !== 'pending') {
        throw new BadRequestException('INVITE_ALREADY_USED');
      }
      if (row.expiresAt.getTime() < Date.now()) {
        throw new BadRequestException('INVITE_EXPIRED');
      }
      if (row.trainerId === userId) {
        throw new BadRequestException('SELF_INVITE');
      }
      const [accepter] = await tx
        .select({ email: user.email, role: user.role })
        .from(user)
        .where(eq(user.id, userId));
      if (row.contactEmail) {
        if (accepter?.email.toLowerCase() !== row.contactEmail.toLowerCase()) {
          throw new BadRequestException('CONTACT_MISMATCH');
        }
      }
      // A trainer accepting a training invite gains the client capability too.
      if (accepter?.role === 'trainer') {
        await tx.update(user).set({ role: 'both' }).where(eq(user.id, userId));
      }

      // Client accepts → status "new" (awaiting trainer approval), goal seeded from intake.
      await tx
        .insert(trainerClient)
        .values({ trainerId: row.trainerId, clientId: userId, status: 'new', goal: payload.intake.goals ?? null })
        .onConflictDoUpdate({
          target: [trainerClient.trainerId, trainerClient.clientId],
          set: { status: 'new', joinedAt: new Date(), removedAt: null },
        });

      const intake = payload.intake;
      const intakeUpdate = {
        ...(intake.goals !== undefined && { goals: intake.goals }),
        ...(intake.healthRestrictions !== undefined && {
          healthRestrictions: intake.healthRestrictions,
        }),
        ...(intake.experienceLevel !== undefined && { experienceLevel: intake.experienceLevel }),
      };
      const intakeInsert = tx.insert(clientIntake).values({
        clientId: userId,
        goals: intake.goals ?? null,
        healthRestrictions: intake.healthRestrictions ?? null,
        experienceLevel: intake.experienceLevel ?? null,
      });
      if (Object.keys(intakeUpdate).length > 0) {
        await intakeInsert.onConflictDoUpdate({ target: clientIntake.clientId, set: intakeUpdate });
      } else {
        await intakeInsert.onConflictDoNothing();
      }

      await tx
        .update(invite)
        .set({ status: 'accepted', acceptedByUserId: userId, acceptedAt: new Date() })
        .where(eq(invite.id, row.id));

      // A trainer who just became someone's client hasn't seen the client screens;
      // queue that tour for them. Signed-up clients already got theirs at signup.
      await tx
        .insert(onboardingRun)
        .values({ userId, flow: 'client' })
        .onConflictDoNothing();
    });
  }

  async listClients(trainerId: string): Promise<ClientListItem[]> {
    const rows = await this.db
      .select({
        linkId: trainerClient.id,
        clientId: trainerClient.clientId,
        status: trainerClient.status,
        planPerWeek: trainerClient.planPerWeek,
        packTotal: trainerClient.packTotal,
        packRemaining: trainerClient.packRemaining,
        joinedAt: trainerClient.joinedAt,
        name: user.name,
        email: user.email,
        image: user.image,
      })
      .from(trainerClient)
      .innerJoin(user, eq(user.id, trainerClient.clientId))
      .where(
        and(eq(trainerClient.trainerId, trainerId), inArray(trainerClient.status, ['new', 'active', 'ended'])),
      )
      .orderBy(desc(trainerClient.joinedAt));

    const counts = await this.weeklyDoneCounts(
      trainerId,
      rows.map((row) => row.clientId),
    );

    return rows.map((row) => ({
      linkId: row.linkId,
      clientId: row.clientId,
      name: row.name,
      email: row.email,
      image: row.image ?? null,
      status: row.status,
      planPerWeek: row.planPerWeek,
      packTotal: row.packTotal,
      packRemaining: row.packRemaining,
      doneThisWeek: counts.get(row.clientId)?.done ?? 0,
      joinedAt: row.joinedAt.toISOString(),
      lastVisitAt: counts.get(row.clientId)?.lastVisit ?? null,
    }));
  }

  async getClientDetail(trainerId: string, clientId: string): Promise<ClientDetailResponse> {
    const [link] = await this.db
      .select({
        linkId: trainerClient.id,
        status: trainerClient.status,
        planPerWeek: trainerClient.planPerWeek,
        sessionDurationMin: trainerClient.sessionDurationMin,
        packTotal: trainerClient.packTotal,
        packRemaining: trainerClient.packRemaining,
        goal: trainerClient.goal,
        joinedAt: trainerClient.joinedAt,
        name: user.name,
        email: user.email,
        image: user.image,
      })
      .from(trainerClient)
      .innerJoin(user, eq(user.id, trainerClient.clientId))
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

    const [intake] = await this.db
      .select()
      .from(clientIntake)
      .where(eq(clientIntake.clientId, clientId));

    const notes = await this.db
      .select()
      .from(trainerNote)
      .where(and(eq(trainerNote.trainerId, trainerId), eq(trainerNote.clientId, clientId)))
      .orderBy(desc(trainerNote.createdAt));

    const counts = await this.weeklyDoneCounts(trainerId, [clientId]);

    return {
      linkId: link.linkId,
      clientId,
      name: link.name,
      email: link.email,
      image: link.image ?? null,
      status: link.status,
      planPerWeek: link.planPerWeek,
      sessionDurationMin: link.sessionDurationMin,
      packTotal: link.packTotal,
      packRemaining: link.packRemaining,
      goal: link.goal,
      doneThisWeek: counts.get(clientId)?.done ?? 0,
      joinedAt: link.joinedAt.toISOString(),
      intake: intake
        ? {
            goals: intake.goals,
            healthRestrictions: intake.healthRestrictions,
            experienceLevel: intake.experienceLevel,
            updatedAt: intake.updatedAt.toISOString(),
          }
        : null,
      notes: notes.map((note) => this.mapNote(note)),
    };
  }

  async approveClient(
    trainerId: string,
    clientId: string,
    payload: ApproveClientPayload,
  ): Promise<void> {
    const [updated] = await this.db
      .update(trainerClient)
      .set({
        status: 'active',
        planPerWeek: payload.planPerWeek,
        sessionDurationMin: payload.sessionDurationMin,
        // Fresh pack: size = total = remaining.
        packTotal: payload.packSize,
        packRemaining: payload.packSize,
      })
      .where(
        and(
          eq(trainerClient.trainerId, trainerId),
          eq(trainerClient.clientId, clientId),
          eq(trainerClient.status, 'new'),
        ),
      )
      .returning({ id: trainerClient.id });
    if (!updated) {
      throw new NotFoundException('CLIENT_NOT_FOUND');
    }
  }

  async updateClient(
    trainerId: string,
    clientId: string,
    payload: UpdateClientPayload,
  ): Promise<void> {
    if (Object.keys(payload).length === 0) {
      throw new BadRequestException('EMPTY_UPDATE');
    }

    const set: Partial<typeof trainerClient.$inferInsert> = {};
    if (payload.planPerWeek !== undefined) set.planPerWeek = payload.planPerWeek;
    if (payload.sessionDurationMin !== undefined) set.sessionDurationMin = payload.sessionDurationMin;
    if (payload.goal !== undefined) set.goal = payload.goal;
    if (payload.status !== undefined) set.status = payload.status;

    if (payload.packTotal !== undefined) {
      // New abonement size → fresh pack (total and remaining both = size).
      set.packTotal = payload.packTotal;
      set.packRemaining = payload.packTotal;
      if (payload.packTotal > 0 && set.status === undefined) set.status = 'active';
      else if (payload.packTotal === 0 && set.status === undefined) set.status = 'ended';
    } else if (payload.packRemaining !== undefined) {
      // Correction of the remaining only; keep total >= remaining, sync status.
      const [row] = await this.db
        .select({ total: trainerClient.packTotal })
        .from(trainerClient)
        .where(and(eq(trainerClient.trainerId, trainerId), eq(trainerClient.clientId, clientId)));
      const remaining = Math.max(0, payload.packRemaining);
      set.packRemaining = remaining;
      if (remaining > (row?.total ?? 0)) set.packTotal = remaining;
      if (set.status === undefined) set.status = remaining > 0 ? 'active' : 'ended';
    }

    const [updated] = await this.db
      .update(trainerClient)
      .set(set)
      .where(
        and(
          eq(trainerClient.trainerId, trainerId),
          eq(trainerClient.clientId, clientId),
          inArray(trainerClient.status, ['new', 'active', 'ended']),
        ),
      )
      .returning({ id: trainerClient.id });
    if (!updated) {
      throw new NotFoundException('CLIENT_NOT_FOUND');
    }
  }

  async kickClient(trainerId: string, clientId: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      const [updated] = await tx
        .update(trainerClient)
        .set({ status: 'removed', removedAt: new Date() })
        .where(
          and(
            eq(trainerClient.trainerId, trainerId),
            eq(trainerClient.clientId, clientId),
            inArray(trainerClient.status, ['new', 'active', 'ended']),
          ),
        )
        .returning({ id: trainerClient.id });
      if (!updated) {
        throw new NotFoundException('CLIENT_NOT_FOUND');
      }

      // Per spec: removing a client deletes their FUTURE sessions with this trainer
      // (past history and notes stay). Bookings left with no participants are dropped.
      const future = await tx
        .select({ bookingId: bookingParticipant.bookingId })
        .from(bookingParticipant)
        .innerJoin(booking, eq(booking.id, bookingParticipant.bookingId))
        .where(
          and(
            eq(bookingParticipant.clientId, clientId),
            eq(booking.trainerId, trainerId),
            eq(booking.status, 'scheduled'),
            gt(booking.startsAt, new Date()),
          ),
        );
      if (future.length === 0) return;
      const bookingIds = future.map((row) => row.bookingId);
      await tx
        .delete(bookingParticipant)
        .where(
          and(
            eq(bookingParticipant.clientId, clientId),
            inArray(bookingParticipant.bookingId, bookingIds),
          ),
        );
      const remaining = await tx
        .select({ bookingId: bookingParticipant.bookingId })
        .from(bookingParticipant)
        .where(inArray(bookingParticipant.bookingId, bookingIds));
      const stillUsed = new Set(remaining.map((row) => row.bookingId));
      const empty = bookingIds.filter((id) => !stillUsed.has(id));
      if (empty.length > 0) {
        await tx.delete(booking).where(inArray(booking.id, empty));
      }
    });
  }

  async createNote(
    trainerId: string,
    clientId: string,
    payload: CreateNotePayload,
  ): Promise<NoteResponse> {
    await this.requireLink(trainerId, clientId);
    const [row] = await this.db
      .insert(trainerNote)
      .values({ trainerId, clientId, category: payload.category, body: payload.body })
      .returning();
    return this.mapNote(row);
  }

  async updateNote(
    trainerId: string,
    noteId: string,
    payload: UpdateNotePayload,
  ): Promise<NoteResponse> {
    const [row] = await this.db
      .update(trainerNote)
      .set(payload)
      .where(and(eq(trainerNote.id, noteId), eq(trainerNote.trainerId, trainerId)))
      .returning();
    if (!row) {
      throw new NotFoundException('NOTE_NOT_FOUND');
    }
    return this.mapNote(row);
  }

  async deleteNote(trainerId: string, noteId: string): Promise<void> {
    const [deleted] = await this.db
      .delete(trainerNote)
      .where(and(eq(trainerNote.id, noteId), eq(trainerNote.trainerId, trainerId)))
      .returning({ id: trainerNote.id });
    if (!deleted) {
      throw new NotFoundException('NOTE_NOT_FOUND');
    }
  }

  async listTrainers(clientId: string): Promise<TrainerLinkItem[]> {
    const [intake] = await this.db
      .select({ healthRestrictions: clientIntake.healthRestrictions })
      .from(clientIntake)
      .where(eq(clientIntake.clientId, clientId));

    const rows = await this.db
      .select({
        linkId: trainerClient.id,
        trainerId: trainerClient.trainerId,
        packTotal: trainerClient.packTotal,
        packRemaining: trainerClient.packRemaining,
        goal: trainerClient.goal,
        joinedAt: trainerClient.joinedAt,
        name: user.name,
        email: user.email,
        image: user.image,
        spec: trainerSettings.spec,
      })
      .from(trainerClient)
      .innerJoin(user, eq(user.id, trainerClient.trainerId))
      .leftJoin(trainerSettings, eq(trainerSettings.trainerId, trainerClient.trainerId))
      .where(
        and(eq(trainerClient.clientId, clientId), inArray(trainerClient.status, ['new', 'active', 'ended'])),
      )
      .orderBy(desc(trainerClient.joinedAt));
    return rows.map((row) => ({
      linkId: row.linkId,
      trainerId: row.trainerId,
      name: row.name,
      email: row.email,
      image: row.image ?? null,
      packTotal: row.packTotal,
      packRemaining: row.packRemaining,
      goal: row.goal,
      healthRestrictions: intake?.healthRestrictions ?? null,
      spec: row.spec ?? null,
      joinedAt: row.joinedAt.toISOString(),
    }));
  }

  /** Client updates their shared health/restrictions. */
  async updateOwnHealth(clientId: string, healthRestrictions: string | null): Promise<void> {
    await this.db
      .insert(clientIntake)
      .values({ clientId, healthRestrictions })
      .onConflictDoUpdate({ target: clientIntake.clientId, set: { healthRestrictions } });
  }

  /** Client updates their per-coach goal. */
  async updateOwnGoal(clientId: string, trainerId: string, goal: string | null): Promise<void> {
    const [updated] = await this.db
      .update(trainerClient)
      .set({ goal })
      .where(
        and(
          eq(trainerClient.clientId, clientId),
          eq(trainerClient.trainerId, trainerId),
          inArray(trainerClient.status, ['new', 'active', 'ended']),
        ),
      )
      .returning({ id: trainerClient.id });
    if (!updated) throw new NotFoundException('TRAINER_NOT_FOUND');
  }

  /** Client asks a trainer to renew the pack — notifies the trainer. */
  async requestRenew(clientId: string, trainerId: string): Promise<void> {
    const [link] = await this.db
      .select({ id: trainerClient.id })
      .from(trainerClient)
      .where(and(eq(trainerClient.clientId, clientId), eq(trainerClient.trainerId, trainerId)));
    if (!link) throw new NotFoundException('TRAINER_NOT_FOUND');
    const [client] = await this.db
      .select({ name: user.name })
      .from(user)
      .where(eq(user.id, clientId));
    await this.db
      .insert(event)
      .values({ userId: trainerId, kind: 'renew_requested', payload: { clientName: client?.name ?? '' } });
  }

  // --- Helpers ---

  /** Count of completed/booked sessions this week + last visit, per client, for this trainer. */
  private async weeklyDoneCounts(
    trainerId: string,
    clientIds: string[],
  ): Promise<Map<string, { done: number; lastVisit: string | null }>> {
    const map = new Map<string, { done: number; lastVisit: string | null }>();
    if (clientIds.length === 0) return map;

    const { start, end } = weekBounds();
    const rows = await this.db
      .select({
        clientId: bookingParticipant.clientId,
        done: sql<number>`count(*) filter (where ${booking.startsAt} >= ${start} and ${booking.startsAt} < ${end})::int`,
        lastVisit: sql<string | null>`max(${booking.startsAt}) filter (where ${booking.startsAt} < now())`,
      })
      .from(bookingParticipant)
      .innerJoin(booking, eq(booking.id, bookingParticipant.bookingId))
      .where(
        and(
          eq(booking.trainerId, trainerId),
          eq(booking.status, 'scheduled'),
          eq(booking.draft, false),
          inArray(bookingParticipant.clientId, clientIds),
        ),
      )
      .groupBy(bookingParticipant.clientId);

    for (const row of rows) {
      map.set(row.clientId, {
        done: row.done ?? 0,
        lastVisit: row.lastVisit ? new Date(row.lastVisit).toISOString() : null,
      });
    }
    return map;
  }

  private async requireLink(trainerId: string, clientId: string): Promise<void> {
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

  private mapSettings(row: {
    cancellationWindowHours: number;
    defaultSessionDurationMin: number;
    spec?: string | null;
  }): TrainerSettingsResponse {
    return {
      cancellationWindowHours: row.cancellationWindowHours,
      defaultSessionDurationMin: row.defaultSessionDurationMin,
      spec: row.spec ?? null,
    };
  }

  private mapInvite(row: typeof invite.$inferSelect): InviteResponse {
    return {
      id: row.id,
      token: row.token,
      status: row.status,
      contactEmail: row.contactEmail,
      expiresAt: row.expiresAt.toISOString(),
      createdAt: row.createdAt.toISOString(),
    };
  }

  private mapNote(row: typeof trainerNote.$inferSelect): NoteResponse {
    return {
      id: row.id,
      category: row.category,
      body: row.body,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

}
