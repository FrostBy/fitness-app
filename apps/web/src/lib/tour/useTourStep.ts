import { useCallback, useSyncExternalStore } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { OnboardingStateResponse } from '@fitness/shared';
import { useActiveRole } from '@/lib/role';

/**
 * Which tour step is on screen, or null outside a tour — so a screen can show a
 * hint that exists only while the tour points at it.
 *
 * Reads the cache the Tour host fills, WITHOUT registering a query of its own:
 * a `useQuery` on that key without a `queryFn` puts it into an error state and
 * takes the host's own state down with it.
 */
export function useTourStep(): string | null {
  const { role } = useActiveRole();
  const flow = role === 'trainer' ? 'trainer' : 'client';
  const queryClient = useQueryClient();

  return useSyncExternalStore(
    useCallback(
      (onChange: () => void) => queryClient.getQueryCache().subscribe(onChange),
      [queryClient],
    ),
    useCallback(
      () =>
        queryClient.getQueryData<OnboardingStateResponse>(['onboarding', flow])?.state?.step ?? null,
      [queryClient, flow],
    ),
  );
}
