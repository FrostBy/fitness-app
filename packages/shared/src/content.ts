import { z } from 'zod';

export type ExerciseMeasure = 'reps' | 'seconds' | 'meters';

export interface ExerciseResponse {
  id: string;
  /** Resolved to the requested language (fallback en → canonical). */
  name: string;
  bodyPart: string | null;
  category: string | null;
  equipment: string | null;
  target: string | null;
  muscleGroup: string | null;
  secondaryMuscles: string[];
  /** How the work is measured — drives the plan controls. */
  measure: ExerciseMeasure;
  /** Technique steps, resolved to the requested language. */
  instructions: string[];
  imageUrl: string | null;
  gifUrl: string | null;
  /** Owned by the current trainer (custom or a private override) — editable. */
  custom: boolean;
  /** This is the trainer's private override of a global library exercise. */
  isOverride: boolean;
  baseSets: number;
  baseReps: number;
  baseWeightKg: number | null;
}

/** One page of the library list (infinite scroll). */
export interface ExerciseListResponse {
  items: ExerciseResponse[];
  hasMore: boolean;
}

export interface ExerciseFacetsResponse {
  bodyParts: string[];
  equipment: string[];
  targets: string[];
  /** Dataset hierarchy: each target muscle belongs to one body part. */
  targetsByBodyPart: Record<string, string[]>;
}

export const createExerciseSchema = z.object({
  name: z.string().min(1).max(120),
  bodyPart: z.string().max(60).optional(),
  equipment: z.string().max(60).optional(),
  target: z.string().max(60).optional(),
  instructions: z.array(z.string().max(1000)).max(20).optional(),
  baseSets: z.number().int().min(1).max(20).optional(),
  baseReps: z.number().int().min(1).max(120).optional(),
  /** null = bodyweight (no weight controls in the plan). */
  baseWeightKg: z.number().min(0).max(500).nullable().optional(),
  measure: z.enum(['reps', 'seconds', 'meters']).optional(),
});
export type CreateExercisePayload = z.infer<typeof createExerciseSchema>;

/** Edit an exercise. On a global (library) exercise this creates the trainer's private override. */
export const updateExerciseSchema = z.object({
  name: z.string().min(1).max(120).optional(),
  bodyPart: z.string().max(60).nullable().optional(),
  equipment: z.string().max(60).nullable().optional(),
  target: z.string().max(60).nullable().optional(),
  instructions: z.array(z.string().max(1000)).max(20).optional(),
  baseSets: z.number().int().min(1).max(20).optional(),
  baseReps: z.number().int().min(1).max(120).optional(),
  baseWeightKg: z.number().min(0).max(500).nullable().optional(),
  measure: z.enum(['reps', 'seconds', 'meters']).optional(),
});
export type UpdateExercisePayload = z.infer<typeof updateExerciseSchema>;

export const addPlanItemSchema = z.object({
  exerciseId: z.string().min(1),
});
export type AddPlanItemPayload = z.infer<typeof addPlanItemSchema>;

/** Rest is a plan-item property; sets/reps/weight are per-client adaptations. */
export const updatePlanItemSchema = z.object({
  restSec: z.number().int().min(0).max(600),
});
export type UpdatePlanItemPayload = z.infer<typeof updatePlanItemSchema>;

export const reorderPlanSchema = z.object({
  itemIds: z.array(z.string().min(1)).max(50),
});
export type ReorderPlanPayload = z.infer<typeof reorderPlanSchema>;

/** Per-client structural adaptation of an exercise (applies to all future plans). */
export const adaptationSchema = z.object({
  clientId: z.string().min(1),
  sets: z.number().int().min(1).max(20),
  reps: z.number().int().min(1).max(100),
  weightKg: z.number().min(0).max(500).nullable(),
  note: z.string().max(500).nullable(),
});
export type AdaptationPayload = z.infer<typeof adaptationSchema>;

export const groupCommentSchema = z.object({
  comment: z.string().max(2000).nullable(),
});
export type GroupCommentPayload = z.infer<typeof groupCommentSchema>;

export const setFactSchema = z.object({
  clientId: z.string().min(1),
  setIndex: z.number().int().min(0).max(50),
  weightKg: z.number().min(0).max(500).nullable(),
  reps: z.number().int().min(0).max(100).nullable(),
});
export type SetFactPayload = z.infer<typeof setFactSchema>;

export interface SetFactResponse {
  clientId: string;
  setIndex: number;
  weightKg: number | null;
  reps: number | null;
}

export interface StructuralParams {
  sets: number;
  reps: number;
  weightKg: number | null;
}

export interface AdaptationResponse extends StructuralParams {
  clientId: string;
  note: string | null;
}

export interface PlanItemResponse {
  id: string;
  exerciseId: string;
  name: string;
  bodyPart: string | null;
  imageUrl: string | null;
  gifUrl: string | null;
  instructions: string[];
  /** How the work is measured — drives the plan controls (reps/seconds/meters). */
  measure: ExerciseMeasure;
  position: number;
  restSec: number;
  base: StructuralParams;
  adaptations: AdaptationResponse[];
  facts: SetFactResponse[];
}

export interface SessionPlanResponse {
  bookingId: string;
  startsAt: string;
  past: boolean;
  /**
   * Client view: this is the most recent past session with this trainer, so the
   * plan stays readable — the client can repeat a fresh workout on their own.
   * Older sessions close, otherwise the whole program walks off to another gym.
   */
  latestPast: boolean;
  isGroup: boolean;
  groupComment: string | null;
  participants: { clientId: string; name: string }[];
  items: PlanItemResponse[];
  editable: boolean;
  /** Client view: this viewer may request a cancellation (future, non-draft session). */
  cancelable: boolean;
  /** Client view: this viewer already has a pending cancel request for the session. */
  canceling: boolean;
}

export interface ExerciseProgressPoint {
  date: string;
  topWeightKg: number | null;
  topReps: number | null;
}
