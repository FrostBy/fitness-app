import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { and, eq, gte, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import type { OnboardingFlow, OnboardingState } from '@fitness/shared';
import { DRIZZLE, type Database } from '../database/database.module';
import { booking, bookingParticipant, event, onboardingRun, user } from '../database/schema';
import { provisionDemo } from './demo-world';

@Injectable()
export class OnboardingService {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  async getState(userId: string, flow: OnboardingFlow): Promise<OnboardingState | null> {
    const [row] = await this.db
      .select()
      .from(onboardingRun)
      .where(and(eq(onboardingRun.userId, userId), eq(onboardingRun.flow, flow)));
    if (!row || row.finishedAt) return null;
    return { flow, step: row.step, started: row.startedAt !== null };
  }

  /**
   * Provision the demo people and hand back the run. Idempotent: a reload mid-tour
   * (or a second tab) must not build a second world.
   */
  async start(userId: string, flow: OnboardingFlow): Promise<OnboardingState> {
    const existing = await this.getState(userId, flow);
    if (existing?.started) return existing;

    // Stamped BEFORE the world is built: the wipe uses this instant as "everything
    // after it belongs to the tour", and the demo rows must fall inside that window.
    const startedAt = new Date();
    await this.db.transaction(async (tx) => {
      await provisionDemo(tx, userId, flow);
      await tx
        .insert(onboardingRun)
        .values({ userId, flow, startedAt, finishedAt: null })
        .onConflictDoUpdate({
          target: [onboardingRun.userId, onboardingRun.flow],
          set: { startedAt, finishedAt: null },
        });
    });

    const state = await this.getState(userId, flow);
    if (!state) throw new BadRequestException('ONBOARDING_START_FAILED');
    return state;
  }

  async setStep(userId: string, flow: OnboardingFlow, step: string): Promise<void> {
    await this.db
      .update(onboardingRun)
      .set({ step })
      .where(
        and(
          eq(onboardingRun.userId, userId),
          eq(onboardingRun.flow, flow),
          sql`${onboardingRun.finishedAt} is null`,
        ),
      );
  }

  /** Finishing and canceling are the same thing: the demo world goes away either way. */
  async finish(userId: string, flow: OnboardingFlow): Promise<void> {
    const [row] = await this.db
      .select({ startedAt: onboardingRun.startedAt })
      .from(onboardingRun)
      .where(and(eq(onboardingRun.userId, userId), eq(onboardingRun.flow, flow)));

    await this.db.transaction(async (tx) => {
      // Cascade from the fake people removes their links, plans, facts, cancel
      // requests, events, and any booking a demo TRAINER owned.
      await tx.delete(user).where(and(eq(user.demoOwnerId, userId), isNotNull(user.demoOwnerId)));

      // Sessions the trainer booked FOR demo clients are the trainer's own rows —
      // only the participants cascaded away, leaving empty slots in their calendar.
      // A real session always has at least one participant, so emptiness is the tell.
      const orphans = await tx
        .select({ id: booking.id })
        .from(booking)
        .leftJoin(bookingParticipant, eq(bookingParticipant.bookingId, booking.id))
        .where(and(eq(booking.trainerId, userId), isNull(bookingParticipant.id)));
      if (orphans.length > 0) {
        await tx.delete(booking).where(
          inArray(
            booking.id,
            orphans.map((orphan) => orphan.id),
          ),
        );
      }

      // Feed tiles the demo world addressed to the real person. The tour blocks
      // everything else, so anything queued since it began came from the demo.
      if (row?.startedAt) {
        await tx
          .delete(event)
          .where(and(eq(event.userId, userId), gte(event.createdAt, row.startedAt)));
      }
      await tx
        .update(onboardingRun)
        .set({ step: null, finishedAt: new Date() })
        .where(and(eq(onboardingRun.userId, userId), eq(onboardingRun.flow, flow)));
    });
  }

  /** Manual replay — the only way in for accounts that predate the feature. */
  async restart(userId: string, flow: OnboardingFlow): Promise<OnboardingState> {
    await this.finish(userId, flow);
    await this.db
      .insert(onboardingRun)
      .values({ userId, flow })
      .onConflictDoUpdate({
        target: [onboardingRun.userId, onboardingRun.flow],
        set: { startedAt: null, finishedAt: null, step: null },
      });
    return this.start(userId, flow);
  }
}
