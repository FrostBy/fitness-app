import type { BodyMetricType } from '@fitness/shared';

/** Display order of body metrics on the progress screen. */
export const BODY_METRIC_ORDER: BodyMetricType[] = [
  'weight',
  'body_fat_pct',
  'muscle_mass_kg',
  'visceral_fat',
  'waist_cm',
];

/** Which direction of change is "good" — drives the delta colour. */
export type BetterDir = 'down' | 'up' | 'neutral';

export interface MetricMeta {
  /** i18n key stem under `progress.metric.*` (`.label`, `.unit`). */
  key: string;
  step: number;
  min: number;
  max: number;
  decimals: number;
  betterDir: BetterDir;
}

export const METRIC_META: Record<BodyMetricType, MetricMeta> = {
  weight: { key: 'weight', step: 0.1, min: 20, max: 400, decimals: 1, betterDir: 'neutral' },
  body_fat_pct: { key: 'bodyFat', step: 0.1, min: 1, max: 70, decimals: 1, betterDir: 'down' },
  muscle_mass_kg: { key: 'muscleMass', step: 0.1, min: 5, max: 150, decimals: 1, betterDir: 'up' },
  visceral_fat: { key: 'visceralFat', step: 1, min: 1, max: 60, decimals: 0, betterDir: 'down' },
  waist_cm: { key: 'waist', step: 0.5, min: 30, max: 200, decimals: 1, betterDir: 'down' },
};

/** Tailwind text colour for a delta given the metric's "good" direction. */
export function deltaColor(delta: number, betterDir: BetterDir): string {
  if (delta === 0 || betterDir === 'neutral') return 'text-muted-foreground';
  const good = betterDir === 'down' ? delta < 0 : delta > 0;
  return good ? 'text-ok' : 'text-bad';
}
