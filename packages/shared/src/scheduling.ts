import { z } from 'zod';

const isoDateTime = z.string().datetime({ offset: true });
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const workSlotSchema = z
  .object({
    weekday: z.number().int().min(0).max(6),
    startMin: z.number().int().min(0).max(1439),
    endMin: z.number().int().min(1).max(1440),
  })
  .refine((slot) => slot.endMin > slot.startMin, { message: 'END_BEFORE_START' });
export type WorkSlot = z.infer<typeof workSlotSchema>;

export const updateWorkHoursSchema = z.object({
  scope: z.union([z.literal('template'), isoDate]),
  slots: z.array(workSlotSchema).max(70),
});
export type UpdateWorkHoursPayload = z.infer<typeof updateWorkHoursSchema>;

export interface WorkHoursResponse {
  template: WorkSlot[];
  override: WorkSlot[] | null;
  effective: WorkSlot[];
}

export const createGymSchema = z.object({
  name: z.string().min(1).max(60),
  address: z.string().max(120).optional(),
});
export type CreateGymPayload = z.infer<typeof createGymSchema>;

export const reassignGymSchema = z.object({
  targetGymId: z.string().min(1),
});
export type ReassignGymPayload = z.infer<typeof reassignGymSchema>;

export interface GymResponse {
  id: string;
  name: string;
  address: string | null;
}

export const createBookingSchema = z.object({
  clientIds: z.array(z.string().min(1)).min(1).max(12),
  startsAt: isoDateTime,
  durationMin: z.number().int().min(30).max(240),
  gymId: z.string().optional(),
  /** One-off session paid separately: does not debit the abonement. */
  oneOff: z.boolean().optional(),
});
export type CreateBookingPayload = z.infer<typeof createBookingSchema>;

export const updateBookingSchema = z.object({
  startsAt: isoDateTime.optional(),
  durationMin: z.number().int().min(30).max(240).optional(),
  gymId: z.string().nullable().optional(),
});
export type UpdateBookingPayload = z.infer<typeof updateBookingSchema>;

export type BookingStatus = 'scheduled' | 'completed' | 'canceled';
export type ParticipantStatus = 'booked' | 'attended' | 'late_canceled' | 'canceled';

export interface BookingParticipantInfo {
  clientId: string;
  name: string;
  status: ParticipantStatus;
}

export interface BookingResponse {
  id: string;
  startsAt: string;
  endsAt: string;
  /** When the session was booked — tells "the one just created" from an older one. */
  createdAt: string;
  status: BookingStatus;
  draft: boolean;
  oneOff: boolean;
  gymId: string | null;
  gymName: string | null;
  /** Real booking falls outside the trainer's effective work hours (narrowed schedule). */
  outOfWork: boolean;
  /** A booked participant no longer fits their own (effective) availability. */
  outsideAvailability: boolean;
  /** Draft overlaps a real booking (reality beats draft). */
  conflict: boolean;
  participants: BookingParticipantInfo[];
}

export interface OutOfWorkItem {
  bookingId: string;
  startsAt: string;
  endsAt: string;
  gymName: string | null;
  clientNames: string;
}

export interface DraftPreviewClient {
  clientName: string;
  slots: { startsAt: string; gymName: string | null }[];
}

export const dateRangeQuerySchema = z
  .object({
    from: isoDateTime,
    to: isoDateTime,
  })
  .refine((value) => new Date(value.to).getTime() > new Date(value.from).getTime(), {
    message: 'END_BEFORE_START',
    path: ['to'],
  });
export type DateRangeQuery = z.infer<typeof dateRangeQuerySchema>;

// --- Availability (client): recurring template + per-week override ---

export const updateAvailabilitySchema = z.object({
  scope: z.union([z.literal('template'), isoDate]),
  slots: z.array(workSlotSchema).max(70),
});
export type UpdateAvailabilityPayload = z.infer<typeof updateAvailabilitySchema>;

/** Recurring availability template (used by matching/autoplan). */
export interface AvailabilityResponse {
  slots: WorkSlot[];
}

/** Dry-run of an availability change: which upcoming sessions would fall outside. */
export const availabilityImpactSchema = updateAvailabilitySchema;
export type AvailabilityImpactPayload = z.infer<typeof availabilityImpactSchema>;

export interface DroppedBooking {
  bookingId: string;
  startsAt: string;
  endsAt: string;
  trainerName: string;
}

export interface AvailabilityImpactResponse {
  dropped: DroppedBooking[];
}

/** A specific week's availability: recurring template, its override (if any), and the effective set. */
export interface AvailabilityWeekResponse {
  template: WorkSlot[];
  override: WorkSlot[] | null;
  effective: WorkSlot[];
}

// --- Suggestions ("когда всем удобно") ---

export interface SlotSuggestion {
  startsAt: string;
  endsAt: string;
  /** true = every selected client is available; false = partial. */
  full: boolean;
  /** Names of selected clients NOT available at this slot (for yellow slots). */
  missingNames: string[];
}

/** A client's busy block seen by the trainer during booking — no details (privacy). */
export interface ClientBusyBlock {
  startsAt: string;
  endsAt: string;
}

// --- Client-facing bookings ---

export interface ClientBookingResponse {
  id: string;
  startsAt: string;
  endsAt: string;
  status: BookingStatus;
  trainerName: string;
  gymName: string | null;
  gymChanged: boolean;
  oneOff: boolean;
  outsideAvailability: boolean;
  canceling: boolean;
}

// --- Cancellations ---

export interface CancelRequestResponse {
  id: string;
  bookingId: string;
  clientName: string;
  startsAt: string;
  withinWindow: boolean;
  createdAt: string;
}

export const resolveCancelSchema = z.object({
  action: z.enum(['approve', 'reject', 'reschedule']),
});
export type ResolveCancelPayload = z.infer<typeof resolveCancelSchema>;

export interface CancelResult {
  /** true = canceled immediately (in window); false = request sent to trainer. */
  canceled: boolean;
}

export const participantStatusSchema = z.object({
  status: z.enum(['booked', 'attended', 'late_canceled', 'canceled']),
});
export type ParticipantStatusPayload = z.infer<typeof participantStatusSchema>;

// --- Event feed ---

export type EventKind =
  | 'rescheduled'
  | 'gym_changed'
  | 'cancel_approved'
  | 'cancel_rejected'
  | 'cancel_rescheduled'
  | 'availability_narrowed'
  | 'availability_marked'
  | 'client_canceled'
  | 'schedule_sent'
  | 'renew_requested'
  | 'pack_low';

export interface EventResponse {
  id: string;
  kind: EventKind;
  payload: Record<string, unknown>;
  read: boolean;
  createdAt: string;
}

// --- Draft planning / autoplan ---

export const weekStartBodySchema = z.object({
  weekStart: isoDate,
});
export type WeekStartBody = z.infer<typeof weekStartBodySchema>;

export type UnplacedReason =
  | 'no_availability'
  | 'no_overlap'
  | 'pack_empty'
  | 'partial';

export interface AutoplanResult {
  placed: number;
  unplaced: { clientName: string; reason: UnplacedReason; planned: number; needed: number }[];
}

export interface DraftSummary {
  draftCount: number;
}
