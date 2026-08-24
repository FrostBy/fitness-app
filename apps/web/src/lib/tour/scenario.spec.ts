import { describe, expect, it } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import { CLIENT_STEPS } from './steps.client';
import { TRAINER_STEPS } from './steps.trainer';
import {
  currentStep,
  nextStepId,
  probeUrl,
  routeOf,
  stepIndex,
  targetStep,
  TOUR_OVER,
  type TourStep,
} from './scenario';

const hoursFromNow = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();

const booking = (id: string, startsAt: string, extra: Record<string, unknown> = {}) => ({
  id,
  startsAt,
  endsAt: startsAt,
  status: 'scheduled',
  draft: false,
  oneOff: false,
  gymId: null,
  gymName: null,
  outOfWork: false,
  outsideAvailability: false,
  conflict: false,
  participants: [],
  ...extra,
});

const trainerStep = (id: string): TourStep => TRAINER_STEPS.find((step) => step.id === id)!;
const clientStep = (id: string): TourStep => CLIENT_STEPS.find((step) => step.id === id)!;
const isDone = (step: TourStep, data: unknown) => step.probe!.done(data as never);

const HOURS_MARKED = { template: [{ weekday: 0, startMin: 600, endMin: 1200 }], override: null, effective: [] };

describe('tour scenario', () => {
  it('walks steps in order and ends after the last one', () => {
    expect(currentStep(TRAINER_STEPS, null)?.id).toBe('work-hours');
    expect(nextStepId(TRAINER_STEPS, 'work-hours')).toBe('approve-client');
    expect(nextStepId(TRAINER_STEPS, TRAINER_STEPS.at(-1)!.id)).toBeNull();
  });

  it('an id that no longer exists restarts instead of wedging the tour', () => {
    // Ships a scenario edit onto someone mid-tour: their stored step is gone.
    expect(stepIndex(TRAINER_STEPS, 'step-we-deleted')).toBe(0);
    expect(currentStep(TRAINER_STEPS, 'step-we-deleted')?.id).toBe('work-hours');
  });

  it('the client marks availability LAST — it can drop the demo session', () => {
    // Narrowing availability cancels sessions that no longer fit, the demo one
    // included. Put this step before the session steps and the tour eats its own
    // data: a confirmation sheet appears and the next steps have nothing to show.
    expect(CLIENT_STEPS.at(-1)!.id).toBe('availability');
  });

  it('every step can be left: it either waits for a deed or offers the button', () => {
    // A step with neither is a dead end — no condition can close it and there is
    // no button to press. The only way out would be abandoning the tour.
    const stuck = [...TRAINER_STEPS, ...CLIENT_STEPS].filter((step) => !step.ack && !step.probe);
    expect(stuck.map((step) => step.id)).toEqual([]);
  });


  describe('targetStep', () => {
    it('is stable across repeated reads — this is what keeps the host from looping', () => {
      const answers = { 'work-hours': HOURS_MARKED };
      const first = targetStep(TRAINER_STEPS, null, answers);
      expect(targetStep(TRAINER_STEPS, null, answers)).toBe(first);
      expect(targetStep(TRAINER_STEPS, first, answers)).toBe(first);
    });

    it('stays put while probes are still in flight', () => {
      // No answers yet: nothing is known to be done, so nothing is skipped.
      expect(targetStep(TRAINER_STEPS, null, {})).toBe('work-hours');
    });

    it('skips what the server already reports as done', () => {
      const resumed = targetStep(TRAINER_STEPS, null, {
        'work-hours': HOURS_MARKED,
        'approve-client': [{ status: 'active' }],
      });
      expect(resumed).toBe('book');
    });

    it('a read-only beat is never skipped, even with an answer in hand', () => {
      const answers = { upcoming: [booking('b', hoursFromNow(24))] };
      expect(targetStep(CLIENT_STEPS, 'upcoming', answers)).toBe('upcoming');
    });

    it('reports the tour as over only when the LAST step is done', () => {
      const last = TRAINER_STEPS.at(-1)!.id;
      expect(targetStep(TRAINER_STEPS, last, { 'cancel-request': [{ id: 'r1' }] })).toBe(last);
      expect(targetStep(TRAINER_STEPS, last, { 'cancel-request': [] })).toBe(TOUR_OVER);
    });
  });

  describe('trainer probes', () => {
    it('booking closes only when a session beyond the demo one exists', () => {
      const step = trainerStep('book');
      expect(isDone(step, [booking('demo', hoursFromNow(24))])).toBe(false);
      expect(isDone(step, [booking('demo', hoursFromNow(24)), booking('mine', hoursFromNow(48))])).toBe(
        true,
      );
    });

    it('past sessions and drafts are not the booking the trainer just made', () => {
      expect(
        isDone(trainerStep('book'), [
          booking('demo', hoursFromNow(24)),
          booking('old', hoursFromNow(-48)),
          booking('draft', hoursFromNow(72), { draft: true }),
        ]),
      ).toBe(false);
    });

    it('a private fork of a global exercise is not "my own exercise"', () => {
      const step = trainerStep('own-exercise');
      expect(isDone(step, { items: [{ custom: true, isOverride: true }], hasMore: false })).toBe(false);
      expect(isDone(step, { items: [{ custom: true, isOverride: false }], hasMore: false })).toBe(true);
    });

    it('plan and results follow the session the trainer just booked', () => {
      const answers = {
        book: [booking('demo', hoursFromNow(24)), booking('mine', hoursFromNow(48))],
      };
      expect(probeUrl(trainerStep('plan'), answers)).toBe('/plans/mine');
      expect(probeUrl(trainerStep('results'), answers)).toBe('/plans/mine');

      expect(isDone(trainerStep('plan'), { items: [] })).toBe(false);
      expect(isDone(trainerStep('plan'), { items: [{ facts: [] }] })).toBe(true);
      expect(isDone(trainerStep('results'), { items: [{ facts: [] }] })).toBe(false);
      expect(isDone(trainerStep('results'), { items: [{ facts: [{ setIndex: 0 }] }] })).toBe(true);
    });

    it('probes that depend on an unknown booking simply do not run', () => {
      expect(probeUrl(trainerStep('plan'), {})).toBeNull();
    });

    it('falls back to the calendar while the booking is unknown', () => {
      expect(routeOf(trainerStep('plan'), { qc: new QueryClient(), answers: {} })).toBe('/calendar');
    });
  });

  describe('client probes', () => {
    it('availability closes on the saved template, not on an empty one', () => {
      const step = clientStep('availability');
      expect(isDone(step, { template: [], override: null, effective: [] })).toBe(false);
      expect(isDone(step, HOURS_MARKED)).toBe(true);
    });

    it('plan steps address the next and the last session', () => {
      const answers = {
        upcoming: [
          booking('past', hoursFromNow(-72)),
          booking('recent', hoursFromNow(-24)),
          booking('next', hoursFromNow(24)),
        ],
      };
      expect(probeUrl(clientStep('plan'), answers)).toBe('/plans/next');
      expect(probeUrl(clientStep('last-session'), answers)).toBe('/plans/recent');
    });

    it('progress waits for a weight entry, ignoring other metrics', () => {
      const step = clientStep('progress');
      expect(
        isDone(step, { body: [{ type: 'waist_cm', points: [{ value: 90 }] }], weeklyVolume: [] }),
      ).toBe(false);
      expect(
        isDone(step, { body: [{ type: 'weight', points: [{ value: 80 }] }], weeklyVolume: [] }),
      ).toBe(true);
    });

    it('routes to the plan of the next session once the cache knows it', () => {
      const qc = new QueryClient();
      qc.setQueryData(
        ['my-bookings', 'w'],
        [booking('recent', hoursFromNow(-24)), booking('next', hoursFromNow(24))],
      );
      expect(routeOf(clientStep('plan'), { qc, answers: {} })).toBe('/plan/next');
      expect(routeOf(clientStep('last-session'), { qc, answers: {} })).toBe('/plan/recent');
    });

    it('routes from probe answers when the cache is empty — the plan screens never fill it', () => {
      const answers = {
        upcoming: [booking('recent', hoursFromNow(-24)), booking('next', hoursFromNow(24))],
      };
      const empty = new QueryClient();
      expect(routeOf(clientStep('last-session'), { qc: empty, answers })).toBe('/plan/recent');
      expect(routeOf(clientStep('plan'), { qc: empty, answers })).toBe('/plan/next');
      // Nothing known at all: land somewhere real instead of a broken URL.
      expect(routeOf(clientStep('last-session'), { qc: empty, answers: {} })).toBe('/calendar');
    });
  });
});
