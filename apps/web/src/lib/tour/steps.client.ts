import type {
  ClientBookingResponse,
  ProgressResponse,
  WorkHoursResponse,
} from '@fitness/shared';
import { cachedAll, type RouteContext, type TourStep } from './scenario';

function mondayIso(): string {
  const monday = new Date();
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  return monday.toISOString().slice(0, 10);
}

function bookingsUrl(): string {
  const from = new Date(Date.now() - 30 * 86_400_000).toISOString();
  const to = new Date(Date.now() + 30 * 86_400_000).toISOString();
  return `/me/bookings?from=${from}&to=${to}`;
}

function pick(bookings: ClientBookingResponse[], when: 'next' | 'last'): string | null {
  const now = Date.now();
  const sorted = bookings
    .filter((booking) =>
      when === 'next'
        ? new Date(booking.startsAt).getTime() > now
        : new Date(booking.startsAt).getTime() < now,
    )
    .sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime());
  return (when === 'next' ? sorted[0]?.id : sorted.at(-1)?.id) ?? null;
}

const fromAnswers = (answers: Record<string, unknown>, when: 'next' | 'last') =>
  pick((answers.upcoming as ClientBookingResponse[] | undefined) ?? [], when);

/**
 * Probe answers first, cache second: the plan screens don't load the booking
 * lists, so on those screens the cache knows nothing and the step would send
 * someone back to the calendar to hunt for the session themselves.
 */
const sessionRoute = (when: 'next' | 'last', fallback: string) => (ctx: RouteContext) => {
  const id =
    fromAnswers(ctx.answers, when) ??
    pick(
      cachedAll<ClientBookingResponse[]>(ctx.qc, ['my-bookings'])
        .flat()
        .concat(cachedAll<ClientBookingResponse[]>(ctx.qc, ['my-upcoming']).flat()),
      when,
    );
  return id ? `/plan/${id}` : fallback;
};

export const CLIENT_STEPS: TourStep[] = [
  {
    id: 'upcoming',
    route: '/',
    anchor: '[data-tour="upcoming"]',
    i18nKey: 'tour.client.upcoming',
    // No predicate: this beat only shows what the trainer already booked. The
    // answer still feeds the two plan steps below, which need booking ids.
    ack: true,
    probe: { url: bookingsUrl(), done: () => false },
  },
  {
    id: 'plan',
    route: sessionRoute('next', '/'),
    anchor: '[data-tour="plan-adaptation"]',
    i18nKey: 'tour.client.plan',
    probe: {
      url: (answers) => {
        const id = fromAnswers(answers, 'next');
        return id ? `/plans/${id}` : null;
      },
      done: () => false,
    },
    ack: true,
  },
  {
    id: 'last-session',
    route: sessionRoute('last', '/calendar'),
    anchor: '[data-tour="plan-facts"]',
    i18nKey: 'tour.client.lastSession',
    probe: {
      url: (answers) => {
        const id = fromAnswers(answers, 'last');
        return id ? `/plans/${id}` : null;
      },
      done: () => false,
    },
    ack: true,
  },
  {
    id: 'progress',
    route: '/progress',
    anchor: '[data-tour="progress-add"]',
    i18nKey: 'tour.client.progress',
    // Their own weight, entered by them: the one measurement that must be real,
    // because it outlives the demo trainer and their actual coach will see it.
    probe: {
      url: '/me/progress',
      done: (progress: ProgressResponse) =>
        progress.body.some((series) => series.type === 'weight' && series.points.length > 0),
    },
  },
  {
    id: 'cancel',
    route: '/',
    anchor: '[data-tour="cancel-session"]',
    i18nKey: 'tour.client.cancel',
    ack: true,
  },
  {
    id: 'profile',
    route: '/profile',
    anchor: '[data-tour="profile-pack"]',
    i18nKey: 'tour.client.profile',
    ack: true,
  },
  {
    /**
     * LAST on purpose. Narrowing availability drops sessions that no longer fit —
     * including the demo one every earlier step is built on, which would strand
     * them behind a confirmation sheet. It also ends the tour on the one thing
     * that outlives the demo trainer: the real coach gets these slots.
     */
    id: 'availability',
    route: '/calendar?tab=availability',
    anchor: '[data-tour="avail-window"]',
    i18nKey: 'tour.client.availability',
    probe: {
      url: `/me/availability?weekStart=${mondayIso()}`,
      done: (week: WorkHoursResponse) => week.template.length > 0,
    },
  },
];
