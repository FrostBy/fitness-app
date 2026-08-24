import { z } from 'zod';

export const experienceLevelSchema = z.enum(['beginner', 'intermediate', 'advanced']);
export type ExperienceLevel = z.infer<typeof experienceLevelSchema>;

export const intakeSchema = z.object({
  goals: z.string().max(2000).optional(),
  healthRestrictions: z.string().max(2000).optional(),
  experienceLevel: experienceLevelSchema.optional(),
});
export type IntakePayload = z.infer<typeof intakeSchema>;

export const acceptInviteSchema = z.object({
  intake: intakeSchema,
});
export type AcceptInvitePayload = z.infer<typeof acceptInviteSchema>;

export const createInviteSchema = z.object({
  contactEmail: z.string().email().optional(),
});
export type CreateInvitePayload = z.infer<typeof createInviteSchema>;

export const updateHealthSchema = z.object({
  healthRestrictions: z.string().max(2000).nullable(),
});
export type UpdateHealthPayload = z.infer<typeof updateHealthSchema>;

export const updateGoalSchema = z.object({
  goal: z.string().max(500).nullable(),
});
export type UpdateGoalPayload = z.infer<typeof updateGoalSchema>;

export const noteCategorySchema = z.enum(['health', 'nutrition', 'other']);
export type NoteCategory = z.infer<typeof noteCategorySchema>;

export const createNoteSchema = z.object({
  category: noteCategorySchema,
  body: z.string().min(1).max(5000),
});
export type CreateNotePayload = z.infer<typeof createNoteSchema>;

export const updateNoteSchema = createNoteSchema.partial();
export type UpdateNotePayload = z.infer<typeof updateNoteSchema>;

export const updateTrainerSettingsSchema = z.object({
  cancellationWindowHours: z.number().int().min(0).max(168).optional(),
  defaultSessionDurationMin: z.number().int().min(15).max(480).optional(),
  spec: z.string().max(120).nullable().optional(),
});
export type UpdateTrainerSettingsPayload = z.infer<typeof updateTrainerSettingsSchema>;

export interface TrainerSettingsResponse {
  cancellationWindowHours: number;
  defaultSessionDurationMin: number;
  spec: string | null;
}

export interface InviteResponse {
  id: string;
  token: string;
  status: 'pending' | 'accepted' | 'revoked';
  /** Contact the invite is bound to (email), if any. */
  contactEmail: string | null;
  expiresAt: string;
  createdAt: string;
}

export interface PublicInviteInfo {
  trainerName: string;
  status: 'pending' | 'accepted' | 'revoked' | 'expired';
  alreadyLinked: boolean;
}

export type ClientStatus = 'new' | 'active' | 'ended' | 'removed';

export interface ClientListItem {
  linkId: string;
  clientId: string;
  name: string;
  email: string;
  image: string | null;
  status: ClientStatus;
  planPerWeek: number;
  packTotal: number;
  packRemaining: number;
  doneThisWeek: number;
  joinedAt: string;
  lastVisitAt: string | null;
}

export interface IntakeResponse {
  goals: string | null;
  healthRestrictions: string | null;
  experienceLevel: ExperienceLevel | null;
  updatedAt: string;
}

export interface NoteResponse {
  id: string;
  category: NoteCategory;
  body: string;
  createdAt: string;
  updatedAt: string;
}

export interface ClientDetailResponse {
  linkId: string;
  clientId: string;
  name: string;
  email: string;
  image: string | null;
  status: ClientStatus;
  planPerWeek: number;
  sessionDurationMin: number;
  packTotal: number;
  packRemaining: number;
  goal: string | null;
  doneThisWeek: number;
  joinedAt: string;
  intake: IntakeResponse | null;
  notes: NoteResponse[];
}

export const approveClientSchema = z.object({
  planPerWeek: z.number().int().min(1).max(7),
  sessionDurationMin: z.number().int().min(30).max(240),
  /** Abonement size bought — sets both total and remaining (a fresh pack). */
  packSize: z.number().int().min(0).max(500),
});
export type ApproveClientPayload = z.infer<typeof approveClientSchema>;

export const updateClientSchema = z.object({
  planPerWeek: z.number().int().min(1).max(7).optional(),
  sessionDurationMin: z.number().int().min(30).max(240).optional(),
  /** Set a new abonement size — resets remaining to this (a fresh pack). */
  packTotal: z.number().int().min(0).max(500).optional(),
  /** Correct the remaining count only (clamped 0..packTotal); does not touch total. */
  packRemaining: z.number().int().min(0).max(500).optional(),
  goal: z.string().max(500).nullable().optional(),
  status: z.enum(['active', 'ended']).optional(),
});
export type UpdateClientPayload = z.infer<typeof updateClientSchema>;

export interface TrainerLinkItem {
  linkId: string;
  trainerId: string;
  name: string;
  email: string;
  image: string | null;
  packTotal: number;
  packRemaining: number;
  goal: string | null;
  healthRestrictions: string | null;
  spec: string | null;
  joinedAt: string;
}
