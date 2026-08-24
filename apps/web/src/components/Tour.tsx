import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocation, useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import type { OnboardingFlow, OnboardingStateResponse } from '@fitness/shared';
import { api } from '@/lib/api';
import { useActiveRole } from '@/lib/role';
import { createTourDriver } from '@/lib/tour/engine';
import { CLIENT_STEPS } from '@/lib/tour/steps.client';
import { TRAINER_STEPS } from '@/lib/tour/steps.trainer';
import {
  currentStep,
  nextStepId,
  probeUrl,
  routeOf,
  targetStep,
  TOUR_OVER,
  type TourStep,
} from '@/lib/tour/scenario';

const STEPS = { trainer: TRAINER_STEPS, client: CLIENT_STEPS };

/** How often an open step re-asks the server whether its deed has landed. */
const PROBE_INTERVAL_MS = 2000;

export const onboardingKey = (flow: OnboardingFlow) => ['onboarding', flow];

/** Step id → probe payload, skipping the ones that haven't answered yet. */
function collect(steps: TourStep[], results: { data?: unknown }[]): Record<string, unknown> {
  const answers: Record<string, unknown> = {};
  steps.forEach((step, index) => {
    if (results[index]?.data !== undefined) answers[step.id] = results[index].data;
  });
  return answers;
}

/**
 * Host of the guided tour. The pointer lives on the server, the scenario lives in
 * `lib/tour`, and a step ends when the SERVER says the deed is done — never on a
 * "Next" button, so a failed request simply leaves the step open.
 */
export function Tour() {
  const { t } = useTranslation();
  const { role } = useActiveRole();
  const flow: OnboardingFlow = role === 'trainer' ? 'trainer' : 'client';
  const steps = STEPS[flow];

  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const tour = useMemo(() => createTourDriver(), []);
  const syncing = useRef(false);

  const { data } = useQuery({
    queryKey: onboardingKey(flow),
    queryFn: () => api<OnboardingStateResponse>(`/onboarding/state?flow=${flow}`),
    staleTime: Infinity,
  });
  const state = data?.state ?? null;
  const active = state?.started ?? false;

  const setState = useCallback(
    (next: OnboardingStateResponse) => queryClient.setQueryData(onboardingKey(flow), next),
    [queryClient, flow],
  );

  const start = useMutation({
    mutationFn: () =>
      api<OnboardingStateResponse>('/onboarding/start', { method: 'POST', body: { flow } }),
    onSuccess: (next) => {
      setState(next);
      // The demo world now exists — every screen's data is stale.
      void queryClient.invalidateQueries();
    },
  });

  const move = useMutation({
    mutationFn: (step: string) => api('/onboarding/step', { method: 'PATCH', body: { flow, step } }),
  });

  const finish = useMutation({
    mutationFn: () => api('/onboarding/finish', { method: 'POST', body: { flow } }),
    onSuccess: () => {
      tour.destroy();
      setState({ state: null });
      void queryClient.invalidateQueries();
      navigate('/', { replace: true });
    },
  });
  // `mutate` is bound and stable; the mutation OBJECT is not, so effects depend
  // on these rather than on `start`/`move`/`finish` (which change every render).
  const startTour = start.mutate;
  const moveTo = move.mutate;
  const finishTour = finish.mutate;

  // The row was queued when the role appeared; the world is built on first sight.
  const started = state?.started ?? null;
  useEffect(() => {
    if (started === false) startTour();
  }, [started, startTour]);

  /**
   * Probes run against the API directly instead of reading the screens' cache:
   * the deed usually happens on a screen that doesn't observe the query proving
   * it (approving a client never refetches `['clients']`), so a cache-based
   * check would sit on a finished step forever.
   *
   * All probes are asked once so a resumed tour skips what is already done; only
   * the open step keeps polling.
   */
  // Two layers, because a step's URL may depend on an earlier step's answer (the
  // plan steps need a booking id). Fixed URLs resolve first; the derived ones are
  // built from those answers. Reading results straight from `useQueries` — not
  // back out of the cache — is what makes the answers actually arrive.
  const fixed = steps.filter((step) => typeof step.probe?.url === 'string');
  const derived = steps.filter((step) => typeof step.probe?.url === 'function');
  const probeQuery = (step: TourStep, url: string | null) => ({
    queryKey: ['tour-probe', flow, step.id, url],
    queryFn: () => api<unknown>(url!),
    enabled: active && url !== null,
    staleTime: 0,
    refetchInterval: (state?.step === step.id ? PROBE_INTERVAL_MS : false) as number | false,
  });

  const fixedResults = useQueries({
    queries: fixed.map((step) => probeQuery(step, probeUrl(step, {}))),
  });
  const fixedAnswers = collect(fixed, fixedResults);

  const derivedResults = useQueries({
    queries: derived.map((step) => probeQuery(step, probeUrl(step, fixedAnswers))),
  });
  const answers = { ...fixedAnswers, ...collect(derived, derivedResults) };

  // Re-ask the probes right after ANY successful mutation in the app. That is the
  // moment a deed could have landed, and it beats a timer: the step closes as the
  // toast appears, not a couple of seconds later.
  useEffect(() => {
    if (!active) return;
    return queryClient.getMutationCache().subscribe((event) => {
      if (event.mutation?.state.status !== 'success') return;
      void queryClient.invalidateQueries({ queryKey: ['tour-probe', flow] });
    });
  }, [active, queryClient, flow]);

  const storedStep = state?.step ?? null;
  const target = active ? targetStep(steps, storedStep, answers) : null;

  // Persist the pointer whenever the data moved it (or end the tour).
  useEffect(() => {
    if (target === null || syncing.current) return;
    const release = () => {
      syncing.current = false;
    };
    if (target === TOUR_OVER) {
      syncing.current = true;
      finishTour(undefined, { onSettled: release });
      return;
    }
    if (target === storedStep) return;
    syncing.current = true;
    setState({ state: { flow, step: target, started: true } });
    moveTo(target, { onSettled: release });
  }, [target, storedStep, flow, setState, moveTo, finishTour]);

  const step = target && target !== TOUR_OVER ? currentStep(steps, target) : null;

  // Navigate on entry to a step, after a reload, and once more if the route only
  // becomes knowable later: a step entered before its probe answered lands on the
  // fallback screen, and without this it would stay stranded there.
  // A plain string, so the effect depends on the ANSWER rather than on a fresh
  // object every render.
  const wanted = step ? routeOf(step, { qc: queryClient, answers }) : null;
  const navigatedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!step || !wanted) return;
    const attempt = `${step.id}|${wanted}`;
    if (navigatedFor.current === attempt) return;
    navigatedFor.current = attempt;
    if (location.pathname !== wanted.split('?')[0]) navigate(wanted);
  }, [step, wanted, location.pathname, navigate]);

  useEffect(() => {
    if (!step) {
      tour.destroy();
      return;
    }
    const advance = () => {
      const next = nextStepId(steps, step.id);
      if (!next) {
        finishTour();
        return;
      }
      setState({ state: { flow, step: next, started: true } });
      moveTo(next);
    };
    void tour.show({
      anchor: step.anchor,
      title: t(`${step.i18nKey}.title`),
      body: t(`${step.i18nKey}.body`),
      // Steps that wait for a deed have no button — only read-only beats do.
      ackLabel: step.ack ? t('tour.next') : undefined,
      exitLabel: t('tour.exit'),
      skipLabel: t('tour.skip'),
      onAck: step.ack ? advance : undefined,
      onSkip: advance,
      onExit: () => finishTour(),
    });
  }, [step, location.pathname, t, tour, steps, flow, setState, moveTo, finishTour]);

  useEffect(() => () => tour.destroy(), [tour]);

  return null;
}
