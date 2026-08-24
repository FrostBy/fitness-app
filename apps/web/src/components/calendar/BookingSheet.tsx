import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { ClipboardList, MapPin } from 'lucide-react';
import type { BookingResponse, ParticipantStatus } from '@fitness/shared';
import { Button } from '@/components/ui/button';
import { BottomSheet } from '@/components/BottomSheet';
import { InitialsAvatar } from '@/components/InitialsAvatar';
import { api } from '@/lib/api';
import { formatTime, formatWeekdayDayMonth } from '@/lib/time';
import { useNow } from '@/lib/useNow';
import { cn } from '@/lib/utils';

interface BookingSheetProps {
  booking: BookingResponse | null;
  pending: boolean;
  onClose: () => void;
  onDelete: (booking: BookingResponse) => void;
}

const STATUS_CYCLE: ParticipantStatus[] = ['booked', 'attended', 'late_canceled', 'canceled'];
const STATUS_STYLE: Record<ParticipantStatus, string> = {
  booked: 'bg-surf-2 text-muted-foreground',
  attended: 'bg-ok-tint text-ok',
  late_canceled: 'bg-warn-tint text-warn',
  canceled: 'bg-bad-tint text-bad',
};

export function BookingSheet({ booking, pending, onClose, onDelete }: BookingSheetProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const now = useNow();

  const setStatus = useMutation({
    mutationFn: ({ clientId, status }: { clientId: string; status: ParticipantStatus }) =>
      api(`/workspace/bookings/${booking!.id}/participants/${clientId}`, {
        method: 'PATCH',
        body: { status },
      }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['calendar'] }),
  });

  if (!booking) return null;

  const startsAt = new Date(booking.startsAt);
  const endsAt = new Date(booking.endsAt);
  const past = startsAt.getTime() < now;
  const kind =
    booking.participants.length <= 1
      ? t('booking.kindPersonal')
      : booking.participants.length === 2
        ? t('booking.kindSplit')
        : t('booking.kindGroup');

  const statusLabel = (status: ParticipantStatus) =>
    t(
      `booking.status${status === 'late_canceled' ? 'Late' : status.charAt(0).toUpperCase() + status.slice(1)}`,
    );

  return (
    <BottomSheet
      open={booking !== null}
      onOpenChange={(open) => !open && onClose()}
      title={booking.participants.map((participant) => participant.name).join(', ')}
      description={`${formatWeekdayDayMonth(startsAt)} · ${formatTime(startsAt)}–${formatTime(endsAt)} · ${kind}`}
    >
      <div className="flex flex-col gap-4 pb-2">
        <div className="rounded-xl bg-surf-2">
          {booking.participants.map((participant) => {
            const nextStatus =
              STATUS_CYCLE[(STATUS_CYCLE.indexOf(participant.status) + 1) % STATUS_CYCLE.length];
            return (
              <div
                key={participant.clientId}
                className="flex min-h-13 items-center gap-3 border-b border-border px-3 py-2 last:border-b-0"
              >
                <InitialsAvatar name={participant.name} className="size-9 text-xs" />
                <span className="flex-1 truncate text-sm font-bold">{participant.name}</span>
                <button
                  type="button"
                  onClick={() =>
                    setStatus.mutate({ clientId: participant.clientId, status: nextStatus })
                  }
                  className={cn(
                    'rounded-full px-2.5 py-1 text-[11px] font-bold',
                    STATUS_STYLE[participant.status],
                  )}
                >
                  {statusLabel(participant.status)}
                </button>
              </div>
            );
          })}
        </div>
        <p className="text-xs text-muted-foreground">{t('booking.statusHint')}</p>

        {booking.gymName && (
          <p className="flex items-center gap-2 text-sm font-semibold text-muted-foreground">
            <MapPin className="size-4" />
            {booking.gymName}
          </p>
        )}

        <Button
          className="h-12 rounded-xl font-bold"
          onClick={() => navigate(`/plan/${booking.id}`)}
        >
          <ClipboardList className="size-4" />
          {t('plan.openPlanExec')}
        </Button>

        {!past && <p className="text-xs text-muted-foreground">{t('booking.moveHint')}</p>}

        {!past && (
          <Button
            variant="outline"
            className="h-12 rounded-xl font-bold text-bad"
            disabled={pending}
            onClick={() => onDelete(booking)}
          >
            {t('booking.delete')}
          </Button>
        )}
      </div>
    </BottomSheet>
  );
}
