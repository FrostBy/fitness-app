import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { GraduationCap } from 'lucide-react';
import type { OnboardingFlow, OnboardingStateResponse } from '@fitness/shared';
import { api } from '@/lib/api';
import { useActiveRole } from '@/lib/role';

/**
 * Replay the guided tour. Also the only way IN for accounts created before the
 * feature existed: they have no queued run, so nothing would start on its own.
 */
export function RestartTour() {
  const { t } = useTranslation();
  const { role } = useActiveRole();
  const flow: OnboardingFlow = role === 'trainer' ? 'trainer' : 'client';
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const restart = useMutation({
    mutationFn: () =>
      api<OnboardingStateResponse>('/onboarding/restart', { method: 'POST', body: { flow } }),
    onSuccess: (next) => {
      queryClient.setQueryData(['onboarding', flow], next);
      void queryClient.invalidateQueries();
      navigate('/', { replace: true });
    },
    onError: () => toast.error(t('common.error')),
  });

  return (
    <button
      type="button"
      disabled={restart.isPending}
      onClick={() => restart.mutate()}
      className="flex min-h-12 items-center gap-3 rounded-xl bg-card px-4 py-3 text-left shadow-sm"
    >
      <GraduationCap className="size-5 text-tint-tx" />
      <span className="flex-1 text-sm font-bold">{t('tour.restart')}</span>
    </button>
  );
}
