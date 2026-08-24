import { z } from 'zod';

/**
 * Body metric kinds tracked over time. Units are implied by type:
 * weight & muscle mass = kg, body fat = %, visceral = level, waist = cm.
 */
export const BODY_METRIC_TYPES = [
  'weight',
  'body_fat_pct',
  'muscle_mass_kg',
  'visceral_fat',
  'waist_cm',
] as const;
export type BodyMetricType = (typeof BODY_METRIC_TYPES)[number];

export const MEASUREMENT_SOURCES = ['manual', 'bioimpedance'] as const;
export type MeasurementSource = (typeof MEASUREMENT_SOURCES)[number];

export interface MeasurementResponse {
  id: string;
  type: BodyMetricType;
  value: number;
  measuredAt: string;
  source: MeasurementSource;
}

export const createMeasurementSchema = z.object({
  type: z.enum(BODY_METRIC_TYPES),
  value: z.number().min(0).max(1000),
  measuredAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  source: z.enum(MEASUREMENT_SOURCES).default('manual'),
});
export type CreateMeasurementPayload = z.infer<typeof createMeasurementSchema>;

export interface BodyMetricPoint {
  measuredAt: string;
  value: number;
}

/** All measurements of one type, chronological, with latest value + total delta for the card. */
export interface BodyMetricSeries {
  type: BodyMetricType;
  latest: number | null;
  delta: number | null;
  points: BodyMetricPoint[];
}

export interface WeeklyVolumePoint {
  /** ISO date (YYYY-MM-DD) of the week's Monday. */
  weekStart: string;
  /** Total tonnage lifted that week = Σ(reps × weight) across all logged sets. */
  tonnageKg: number;
}

export interface ConsistencyStats {
  sessionsThisWeek: number;
  planPerWeek: number;
  /** Consecutive recent weeks (ending this or last week) with at least one session. */
  streakWeeks: number;
  doneLast4Weeks: number;
}

/** Everything the progress screen needs: body composition + derived training metrics. */
export interface ProgressResponse {
  body: BodyMetricSeries[];
  weeklyVolume: WeeklyVolumePoint[];
  consistency: ConsistencyStats;
}
