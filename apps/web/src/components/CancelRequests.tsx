import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { toast } from 'sonner';
import type { CancelRequestResponse } from '@fitness/shared';
import { Button } from '@/components/ui/button';
import { BottomSheet } from '@/components/BottomSheet';
import { InitialsAvatar } from '@/components/InitialsAvatar';
import { api } from '@/lib/api';
import { formatTime, formatWeekdayDayMonth } from '@/lib/time';
import { cn } from '@/lib/utils';

type CancelAction = 'approve' | 'reject' | 'reschedule';

/** How far before the session the client asked to cancel ("за 2 ч до начала"). */
function leadLabel(startsAt: string, createdAt: string, t: TFunction): string {
  const mins = Math.round((new Date(startsAt).getTime() - new Date(createdAt).getTime()) / 60_000);
  if (mins < 60) return t('cancelReq.leadSoon');
  if (mins < 1440) return t('cancelReq.leadHours', { count: Math.round(mins / 60) });
  return t('cancelReq.leadDays', { count: Math.round(mins / 1440) });
}

export function CancelRequests() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<CancelRequestResponse | null>(null);

  const { data: requests } = useQuery({
    queryKey: ['cancel-requests'],
    queryFn: () => api<CancelRequestResponse[]>('/workspace/cancel-requests'),
  });

  const resolve = useMutation({
    mutationFn: ({ id, action }: { id: string; action: CancelAction }) =>
      api<{ bookingId: string }>(`/workspace/cancel-requests/${id}/resolve`, {
        method: 'POST',
        body: { action },
      }),
    onSuccess: (_data, variables) => {
      setSelected(null);
      void queryClient.invalidateQueries({ queryKey: ['cancel-requests'] });
      void queryClient.invalidateQueries({ queryKey: ['calendar'] });
      if (variables.action === 'reschedule') {
        toast.success(t('cancelReq.rescheduledDone'));
        navigate('/calendar');
      } else {
        toast.success(
          variables.action === 'approve' ? t('cancelReq.approved') : t('cancelReq.rejected'),
        );
      }
    },
    onError: () => toast.error(t('common.error')),
  });

  if (!requests || requests.length === 0) return null;

  return (
    <section data-tour="cancel-requests" className="flex flex-col gap-2">
      <h2 className="text-xs font-bold uppercase tracking-wide text-bad">{t('cancelReq.title')}</h2>
      <div className="flex flex-col gap-1.5">
        {requests.map((request) => {
          const start = new Date(request.startsAt);
          const overdue = !request.withinWindow;
          return (
            <button
              key={request.id}
              type="button"
              onClick={() => setSelected(request)}
              className={cn(
                'flex items-center gap-3 rounded-xl border bg-card px-3 py-2.5 text-left',
                overdue ? 'border-bad/50' : 'border-border',
              )}
            >
              <InitialsAvatar name={request.clientName} className="size-9 text-xs" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-bold">
                  {t('cancelReq.wants', { name: request.clientName })}
                </p>
                <p className="text-xs text-muted-foreground">
                  {formatWeekdayDayMonth(start)}, {formatTime(start)} · {leadLabel(request.startsAt, request.createdAt, t)}
                </p>
              </div>
              <span
                className={cn(
                  'shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold',
                  overdue ? 'bg-bad-tint text-bad' : 'bg-ok-tint text-ok',
                )}
              >
                {overdue ? t('cancelReq.overdue') : t('cancelReq.inWindow')}
              </span>
            </button>
          );
        })}
      </div>

      <BottomSheet
        open={selected !== null}
        onOpenChange={(open) => !open && setSelected(null)}
        title={selected ? t('cancelReq.wants', { name: selected.clientName }) : undefined}
        description={
          selected
            ? `${formatWeekdayDayMonth(new Date(selected.startsAt))}, ${formatTime(new Date(selected.startsAt))} · ${leadLabel(selected.startsAt, selected.createdAt, t)}`
            : undefined
        }
      >
        <div className="flex flex-col gap-2 pb-2">
          <Button
            className="h-12 rounded-xl font-bold"
            disabled={resolve.isPending}
            onClick={() => selected && resolve.mutate({ id: selected.id, action: 'approve' })}
          >
            {t('cancelReq.approve')}
          </Button>
          <Button
            variant="outline"
            className="h-12 rounded-xl font-bold text-bad"
            disabled={resolve.isPending}
            onClick={() => selected && resolve.mutate({ id: selected.id, action: 'reject' })}
          >
            {t('cancelReq.reject')}
          </Button>
          <Button
            variant="ghost"
            className="h-12 rounded-xl font-bold text-tint-tx"
            disabled={resolve.isPending}
            onClick={() => selected && resolve.mutate({ id: selected.id, action: 'reschedule' })}
          >
            {t('cancelReq.reschedule')}
          </Button>
        </div>
      </BottomSheet>
    </section>
  );
}
