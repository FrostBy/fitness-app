import type {
  BookingResponse,
  CancelRequestResponse,
  ClientListItem,
  ExerciseListResponse,
  SessionPlanResponse,
  WorkHoursResponse,
} from '@fitness/shared';
import { cachedAll, type RouteContext, type TourStep } from './scenario';

/** The demo world ships exactly one upcoming session (the veteran's, the one
 *  carrying the cancel request), so a second one means the trainer booked it. */
const DEMO_UPCOMING = 1;

function mondayIso(): string {
  const monday = new Date();
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  return monday.toISOString().slice(0, 10);
}

function calendarUrl(): string {
  const from = new Date().toISOString();
  const to = new Date(Date.now() + 30 * 86_400_000).toISOString();
  return `/workspace/calendar?from=${from}&to=${to}`;
}

function upcoming(bookings: BookingResponse[]): BookingResponse[] {
  return bookings
    .filter((booking) => !booking.draft && new Date(booking.startsAt).getTime() > Date.now())
    .sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime());
}

/**
 * The session the plan steps work on: the one the trainer booked JUST NOW —
 * newest by creation, not by start time. The demo world already owns a session
 * further in the future, and it comes with a plan attached.
 */
export function plannedBooking(answers: Record<string, unknown>): string | null {
  const bookings = (answers.book as BookingResponse[] | undefined) ?? [];
  return newestBooked(upcoming(bookings))?.id ?? null;
}

function newestBooked(bookings: BookingResponse[]): BookingResponse | undefined {
  return [...bookings].sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
  ).at(-1);
}

const planProbeUrl = (answers: Record<string, unknown>) => {
  const id = plannedBooking(answers);
  return id ? `/plans/${id}` : null;
};

/** Probe answers first, cache second — the plan screen never loads the calendar. */
const planRoute = (ctx: RouteContext) => {
  const id =
    plannedBooking(ctx.answers) ??
    newestBooked(upcoming(cachedAll<BookingResponse[]>(ctx.qc, ['calendar']).flat()))?.id;
  return id ? `/plan/${id}` : '/calendar';
};

export const TRAINER_STEPS: TourStep[] = [
  {
    id: 'work-hours',
    route: '/work-hours',
    anchor: '[data-tour="work-grid"]',
    i18nKey: 'tour.trainer.workHours',
    probe: {
      url: `/workspace/work-hours?weekStart=${mondayIso()}`,
      done: (week: WorkHoursResponse) => week.template.length > 0,
    },
  },
  {
    id: 'approve-client',
    route: '/clients',
    anchor: '[data-tour="client-new"]',
    i18nKey: 'tour.trainer.approve',
    // The abonement is born here and nowhere else — that's why this step exists.
    probe: {
      url: '/workspace/clients',
      done: (clients: ClientListItem[]) => clients.every((client) => client.status !== 'new'),
    },
  },
  {
    id: 'book',
    route: '/clients',
    anchor: '[data-tour="client-row"]',
    i18nKey: 'tour.trainer.book',
    probe: {
      url: calendarUrl(),
      done: (bookings: BookingResponse[]) => upcoming(bookings).length > DEMO_UPCOMING,
    },
  },
  {
    id: 'own-exercise',
    route: '/exercises',
    anchor: '[data-tour="exercise-create"]',
    i18nKey: 'tour.trainer.ownExercise',
    probe: {
      // `mine` keeps this honest at 1300 exercises. A private fork of a global
      // move is also "mine", but it isn't the same as authoring one.
      url: '/exercises?mine=true',
      done: (list: ExerciseListResponse) =>
        list.items.some((item) => item.custom && !item.isOverride),
    },
  },
  {
    id: 'plan',
    route: planRoute,
    anchor: '[data-tour="plan-add"]',
    i18nKey: 'tour.trainer.plan',
    probe: {
      url: planProbeUrl,
      done: (plan: SessionPlanResponse) => plan.items.length > 0,
    },
  },
  {
    id: 'results',
    route: planRoute,
    anchor: '[data-tour="plan-facts"]',
    i18nKey: 'tour.trainer.results',
    probe: {
      url: planProbeUrl,
      done: (plan: SessionPlanResponse) => plan.items.some((item) => item.facts.length > 0),
    },
  },
  {
    id: 'progress',
    route: '/clients',
    anchor: '[data-tour="client-row"]',
    i18nKey: 'tour.trainer.progress',
    ack: true,
  },
  {
    id: 'cancel-window',
    route: '/more',
    anchor: '[data-tour="cancel-window"]',
    i18nKey: 'tour.trainer.cancelWindow',
    ack: true,
  },
  {
    id: 'cancel-request',
    route: '/',
    anchor: '[data-tour="cancel-requests"]',
    i18nKey: 'tour.trainer.cancelRequest',
    probe: {
      url: '/workspace/cancel-requests',
      done: (requests: CancelRequestResponse[]) => requests.length === 0,
    },
  },
];
