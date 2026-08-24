import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import type {
  BodyMetricSeries,
  BodyMetricType,
  ConsistencyStats,
  CreateMeasurementPayload,
  MeasurementResponse,
  ProgressResponse,
  WeeklyVolumePoint,
} from '@fitness/shared';
import { DRIZZLE, type Database } from '../database/database.module';
import {
  booking,
  bookingParticipant,
  measurement,
  sessionPlanItem,
  setFact,
  trainerClient,
} from '../database/schema';

const WEEK_MS = 7 * 86_400_000;

/** Monday 00:00 UTC of the week containing `date` — all wall-clock math is UTC. */
function weekStartOf(date: Date): Date {
  const day = (date.getUTCDay() + 6) % 7;
  const monday = new Date(date);
  monday.setUTCDate(date.getUTCDate() - day);
  monday.setUTCHours(0, 0, 0, 0);
  return monday;
}

@Injectable()
export class ProgressService {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  // --- Body measurements (entered by client or trainer) ---

  async addMeasurement(
    clientId: string,
    enteredBy: string,
    payload: CreateMeasurementPayload,
  ): Promise<MeasurementResponse> {
    const [row] = await this.db
      .insert(measurement)
      .values({
        clientId,
        type: payload.type,
        valueX10: Math.round(payload.value * 10),
        measuredAt: payload.measuredAt,
        source: payload.source,
        enteredBy,
      })
      .returning();
    return this.mapMeasurement(row);
  }

  /** A client deletes any of their own body measurements (it's their data). */
  async deleteMeasurement(clientId: string, measurementId: string): Promise<void> {
    const [deleted] = await this.db
      .delete(measurement)
      .where(and(eq(measurement.id, measurementId), eq(measurement.clientId, clientId)))
      .returning({ id: measurement.id });
    if (!deleted) throw new NotFoundException('MEASUREMENT_NOT_FOUND');
  }

  /** A trainer deletes only measurements they entered themselves — never another
   *  trainer's or the client's own entries. */
  private async deleteMeasurementEnteredBy(
    clientId: string,
    enteredBy: string,
    measurementId: string,
  ): Promise<void> {
    const [deleted] = await this.db
      .delete(measurement)
      .where(
        and(
          eq(measurement.id, measurementId),
          eq(measurement.clientId, clientId),
          eq(measurement.enteredBy, enteredBy),
        ),
      )
      .returning({ id: measurement.id });
    if (!deleted) throw new NotFoundException('MEASUREMENT_NOT_FOUND');
  }

  // --- Trainer-scoped wrappers (verify the trainer owns the client) ---

  async getProgressForTrainer(trainerId: string, clientId: string): Promise<ProgressResponse> {
    await this.requireLink(trainerId, clientId);
    return this.getProgress(clientId, trainerId);
  }

  async addMeasurementForTrainer(
    trainerId: string,
    clientId: string,
    payload: CreateMeasurementPayload,
  ): Promise<MeasurementResponse> {
    await this.requireLink(trainerId, clientId);
    return this.addMeasurement(clientId, trainerId, payload);
  }

  async deleteMeasurementForTrainer(
    trainerId: string,
    clientId: string,
    measurementId: string,
  ): Promise<void> {
    await this.requireLink(trainerId, clientId);
    await this.deleteMeasurementEnteredBy(clientId, trainerId, measurementId);
  }

  // --- Aggregated progress ---

  /** `trainerId` scopes training metrics to one trainer's sessions; omit for the client's own cross-trainer view. */
  async getProgress(clientId: string, trainerId?: string): Promise<ProgressResponse> {
    const [body, weeklyVolume, consistency] = await Promise.all([
      this.bodySeries(clientId),
      this.weeklyVolume(clientId, trainerId),
      this.consistency(clientId, trainerId),
    ]);
    return { body, weeklyVolume, consistency };
  }

  private async bodySeries(clientId: string): Promise<BodyMetricSeries[]> {
    const rows = await this.db
      .select({
        type: measurement.type,
        valueX10: measurement.valueX10,
        measuredAt: measurement.measuredAt,
      })
      .from(measurement)
      .where(eq(measurement.clientId, clientId))
      .orderBy(asc(measurement.measuredAt));

    const byType = new Map<BodyMetricType, { measuredAt: string; value: number }[]>();
    for (const row of rows) {
      const list = byType.get(row.type) ?? [];
      list.push({ measuredAt: row.measuredAt, value: row.valueX10 / 10 });
      byType.set(row.type, list);
    }
    return [...byType.entries()].map(([type, points]) => ({
      type,
      latest: points.length ? points[points.length - 1].value : null,
      delta: points.length >= 2 ? points[points.length - 1].value - points[0].value : null,
      points,
    }));
  }

  /** Weekly tonnage = Σ(reps × weight) across all logged sets, bucketed by ISO week. */
  private async weeklyVolume(clientId: string, trainerId?: string): Promise<WeeklyVolumePoint[]> {
    const conditions = [
      eq(setFact.clientId, clientId),
      sql`${setFact.weightKg} is not null`,
      sql`${setFact.reps} is not null`,
    ];
    if (trainerId) conditions.push(eq(booking.trainerId, trainerId));

    // `AT TIME ZONE 'UTC'` pins the week bucketing to UTC regardless of the
    // Postgres session timezone (API convention: all wall-clock math is UTC).
    const rows = await this.db
      .select({
        week: sql<string>`to_char(date_trunc('week', ${booking.startsAt} AT TIME ZONE 'UTC'), 'YYYY-MM-DD')`,
        volumeX10: sql<string>`coalesce(sum(${setFact.reps} * ${setFact.weightKg}), 0)::bigint`,
      })
      .from(setFact)
      .innerJoin(sessionPlanItem, eq(sessionPlanItem.id, setFact.planItemId))
      .innerJoin(booking, eq(booking.id, sessionPlanItem.bookingId))
      .where(and(...conditions))
      .groupBy(sql`date_trunc('week', ${booking.startsAt} AT TIME ZONE 'UTC')`)
      .orderBy(sql`date_trunc('week', ${booking.startsAt} AT TIME ZONE 'UTC')`);

    return rows.map((row) => ({ weekStart: row.week, tonnageKg: Number(row.volumeX10) / 10 }));
  }

  private async consistency(clientId: string, trainerId?: string): Promise<ConsistencyStats> {
    // Plan target: one trainer's link (trainer view) or the sum across active links (client view).
    const links = await this.db
      .select({ planPerWeek: trainerClient.planPerWeek })
      .from(trainerClient)
      .where(
        and(
          eq(trainerClient.clientId, clientId),
          eq(trainerClient.status, 'active'),
          ...(trainerId ? [eq(trainerClient.trainerId, trainerId)] : []),
        ),
      );
    const planPerWeek = links.reduce((sum, link) => sum + link.planPerWeek, 0);

    const sessionConditions = [
      eq(bookingParticipant.clientId, clientId),
      eq(booking.status, 'scheduled'),
      eq(booking.draft, false),
      sql`${booking.startsAt} < now()`,
    ];
    if (trainerId) sessionConditions.push(eq(booking.trainerId, trainerId));

    const rows = await this.db
      .select({ startsAt: booking.startsAt })
      .from(bookingParticipant)
      .innerJoin(booking, eq(booking.id, bookingParticipant.bookingId))
      .where(and(...sessionConditions));

    const thisWeek = weekStartOf(new Date()).getTime();
    const windowStart = thisWeek - 3 * WEEK_MS; // this week + 3 prior = last 4 weeks
    const weeksWithSession = new Set<number>();
    let sessionsThisWeek = 0;
    let doneLast4Weeks = 0;
    for (const row of rows) {
      const ws = weekStartOf(row.startsAt).getTime();
      weeksWithSession.add(ws);
      if (ws === thisWeek) sessionsThisWeek++;
      if (ws >= windowStart) doneLast4Weeks++;
    }

    // Streak: consecutive weeks with ≥1 session, counting back from this week (or last week if none yet this week).
    let streakWeeks = 0;
    let cursor = weeksWithSession.has(thisWeek) ? thisWeek : thisWeek - WEEK_MS;
    while (weeksWithSession.has(cursor)) {
      streakWeeks++;
      cursor -= WEEK_MS;
    }

    return { sessionsThisWeek, planPerWeek, streakWeeks, doneLast4Weeks };
  }

  // --- Helpers ---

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
    if (!link) throw new NotFoundException('CLIENT_NOT_FOUND');
  }

  private mapMeasurement(row: typeof measurement.$inferSelect): MeasurementResponse {
    return {
      id: row.id,
      type: row.type,
      value: row.valueX10 / 10,
      measuredAt: row.measuredAt,
      source: row.source,
    };
  }
}
