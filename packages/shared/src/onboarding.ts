import { z } from 'zod';

/**
 * A tour is per capability, not per account: someone who is both a trainer and a
 * client walks both, because the screens have nothing in common.
 */
export const ONBOARDING_FLOWS = ['trainer', 'client'] as const;
export type OnboardingFlow = (typeof ONBOARDING_FLOWS)[number];

/**
 * `step` is an opaque id: the scenario (order, texts, anchors) lives in the web
 * app, the server only remembers where the person stopped. null = done or
 * canceled; `null` state altogether = this account never had a tour queued.
 */
export interface OnboardingState {
  flow: OnboardingFlow;
  step: string | null;
  /** False until `start` provisioned the demo people. */
  started: boolean;
}

/**
 * Always an object, never a bare `null`: an empty 200 body is not JSON, and the
 * web client parses every response.
 */
export interface OnboardingStateResponse {
  state: OnboardingState | null;
}

export const onboardingFlowSchema = z.object({
  flow: z.enum(ONBOARDING_FLOWS),
});
export type OnboardingFlowPayload = z.infer<typeof onboardingFlowSchema>;

export const onboardingStepSchema = z.object({
  flow: z.enum(ONBOARDING_FLOWS),
  step: z.string().min(1).max(64),
});
export type OnboardingStepPayload = z.infer<typeof onboardingStepSchema>;
