import type { QueryClient } from '@tanstack/react-query';

/**
 * How a step knows the deed is done: an endpoint the tour polls itself, plus a
 * predicate over the answer.
 *
 * Deliberately NOT the screen's react-query cache. Approving a client happens on
 * a screen that doesn't observe `['clients']`, so the invalidation there never
 * refetches and the cached list stays stale forever — the tour would sit on a
 * finished step. Asking the server is boring and always right.
 */
export interface TourProbe<T = unknown> {
  /**
   * Endpoint to poll. A function when the URL depends on an earlier answer (the
   * plan steps need the booking id the calendar reported); returning null means
   * "not knowable yet", and the step simply stays open.
   */
  url: string | ((answers: Record<string, unknown>) => string | null);
  done: (data: T) => boolean;
}

export interface RouteContext {
  qc: QueryClient;
  /** Probe answers so far — the only source that works on any screen. */
  answers: Record<string, unknown>;
}

export interface TourStep {
  id: string;
  /**
   * Screen the step belongs to. The tour does NOT teleport people around — it
   * highlights the control that leads onward and lets them tap it. This is used
   * on entry to a step and to restore the screen after a reload.
   */
  route: string | ((ctx: RouteContext) => string | null);
  /** CSS selector of the anchor; the step waits for it to appear in the DOM. */
  anchor: string;
  /** i18n prefix: `${i18nKey}.title` and `${i18nKey}.body`. */
  i18nKey: string;
  /** What to poll. A step may probe purely for data an later step needs. */
  probe?: TourProbe<never>;
  /**
   * "Just look at this" step: closes on the «Понятно» button rather than on a
   * deed. Set alongside a probe when the beat is read-only but its answer feeds
   * a later step (the client's plan steps need booking ids from it).
   */
  ack?: boolean;
}

/** Read every cached page of a query family, e.g. all `['my-bookings', …]` weeks. */
export function cachedAll<T>(qc: QueryClient, key: unknown[]): T[] {
  return qc
    .getQueriesData<T>({ queryKey: key })
    .map(([, data]) => data)
    .filter((data): data is T => data !== undefined);
}

export function stepIndex(steps: TourStep[], stepId: string | null): number {
  if (!stepId) return 0;
  const index = steps.findIndex((step) => step.id === stepId);
  // An unknown id (scenario edited under a half-finished tour) restarts the flow
  // rather than wedging someone on a step that no longer exists.
  return index === -1 ? 0 : index;
}

export function currentStep(steps: TourStep[], stepId: string | null): TourStep | null {
  return steps[stepIndex(steps, stepId)] ?? null;
}

/** Next step id, or null when the tour is over. */
export function nextStepId(steps: TourStep[], stepId: string | null): string | null {
  return steps[stepIndex(steps, stepId) + 1]?.id ?? null;
}

export function routeOf(step: TourStep, ctx: RouteContext): string | null {
  return typeof step.route === 'function' ? step.route(ctx) : step.route;
}

export function probeUrl(step: TourStep, answers: Record<string, unknown>): string | null {
  const url = step.probe?.url;
  if (!url) return null;
  return typeof url === 'function' ? url(answers) : url;
}

/** Returned by {@link targetStep} when the last step is done and the tour is over. */
export const TOUR_OVER = '';

/**
 * The step that SHOULD be on screen, given what the probes have answered so far.
 * `answers` maps step id → probe payload (undefined while a probe is in flight;
 * an unanswered step is treated as not done, so the tour never runs ahead).
 *
 * Returns a plain string on purpose: the host derives this on every render, and
 * a stable primitive is what keeps that from looping.
 */
export function targetStep(
  steps: TourStep[],
  stepId: string | null,
  answers: Record<string, unknown>,
): string {
  const isDone = (step: TourStep): boolean => {
    if (step.ack || !step.probe) return false;
    const answer = answers[step.id];
    return answer === undefined ? false : step.probe.done(answer as never);
  };

  let index = stepIndex(steps, stepId);
  while (index < steps.length - 1 && isDone(steps[index])) index += 1;
  return index === steps.length - 1 && isDone(steps[index]) ? TOUR_OVER : steps[index].id;
}
