import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { addDays } from 'date-fns';
import { Check, ChevronLeft, ChevronRight, Minus, Plus } from 'lucide-react';
import type { ClientListItem, SlotSuggestion } from '@fitness/shared';
import { Button } from '@/components/ui/button';
import { BottomSheet } from '@/components/BottomSheet';
import { InitialsAvatar } from '@/components/InitialsAvatar';
import { api } from '@/lib/api';
import { formatTime, formatWeekTitle, weekRangeIso, weekStartOf } from '@/lib/time';
import { cn } from '@/lib/utils';

interface MatchSheetProps {
  open: boolean;
  onClose: () => void;
  clients: ClientListItem[];
  defaultDurationMin: number;
  gymId: string | null;
}

/**
 * "Когда всем удобно" — cross-client slot matcher. Pick 2+ clients, we surface slots
 * where everyone is free (green) or some are (yellow → book only the available ones).
 */
export function MatchSheet({ open, onClose, clients, defaultDurationMin, gymId }: MatchSheetProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<string[]>([]);
  const [durationMin, setDurationMin] = useState(defaultDurationMin);
  const [weekStart, setWeekStart] = useState(() => weekStartOf(new Date()));

  const { from, to } = weekRangeIso(weekStart);
  const nameById = useMemo(
    () => new Map(clients.map((client) => [client.clientId, client.name])),
    [clients],
  );

  const enabled = open && selected.length >= 2;
  const { data: suggestions, isFetching } = useQuery({
    queryKey: ['match', selected, from, durationMin],
    queryFn: () =>
      api<SlotSuggestion[]>(
        `/workspace/suggestions?clientIds=${selected.join(',')}&durationMin=${durationMin}&from=${from}&to=${to}`,
      ),
    enabled,
  });

  const book = useMutation({
    mutationFn: (payload: { clientIds: string[]; startsAt: string }) =>
      api('/workspace/bookings', {
        method: 'POST',
        body: {
          clientIds: payload.clientIds,
          startsAt: payload.startsAt,
          durationMin,
          ...(gymId && { gymId }),
        },
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['calendar'] });
      void queryClient.invalidateQueries({ queryKey: ['match'] });
      toast.success(t('booking.created'));
    },
    onError: () => toast.error(t('common.error')),
  });

  const reset = () => {
    setSelected([]);
    setDurationMin(defaultDurationMin);
    setWeekStart(weekStartOf(new Date()));
  };

  const toggle = (clientId: string) =>
    setSelected((current) =>
      current.includes(clientId)
        ? current.filter((id) => id !== clientId)
        : [...current, clientId],
    );

  // Available client ids for a partial slot = selected minus those whose name is "missing".
  const availableFor = (slot: SlotSuggestion): string[] =>
    selected.filter((id) => !slot.missingNames.includes(nameById.get(id) ?? ''));

  const sorted = [...(suggestions ?? [])].sort((a, b) => {
    if (a.full !== b.full) return a.full ? -1 : 1;
    return new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime();
  });

  return (
    <BottomSheet
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          reset();
          onClose();
        }
      }}
      title={t('match.title')}
      description={t('match.pickHint')}
    >
      <div className="flex flex-col gap-4 pb-2">
        <div className="max-h-48 overflow-y-auto rounded-xl bg-surf-2">
          {clients.length === 0 && (
            <p className="p-4 text-sm text-muted-foreground">{t('booking.noClients')}</p>
          )}
          {clients.map((client) => {
            const checked = selected.includes(client.clientId);
            return (
              <button
                key={client.clientId}
                type="button"
                onClick={() => toggle(client.clientId)}
                className="flex min-h-13 w-full items-center gap-3 border-b border-border px-3 py-2 text-left last:border-b-0"
              >
                <InitialsAvatar name={client.name} className="size-8 text-xs" />
                <span className="flex-1 truncate text-sm font-bold">{client.name}</span>
                <span
                  className={cn(
                    'flex size-6 items-center justify-center rounded-full border-2',
                    checked ? 'border-primary bg-primary text-primary-foreground' : 'border-border',
                  )}
                >
                  {checked && <Check className="size-4" />}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center justify-between">
          <span className="text-sm font-bold">{t('match.duration')}</span>
          <div className="flex items-center gap-3">
            <Button
              variant="outline"
              size="icon"
              className="size-9 rounded-full"
              disabled={durationMin <= 30}
              onClick={() => setDurationMin((value) => Math.max(30, value - 30))}
            >
              <Minus className="size-4" />
            </Button>
            <span className="w-16 text-center text-sm font-extrabold">
              {t('booking.minutes', { count: durationMin })}
            </span>
            <Button
              variant="outline"
              size="icon"
              className="size-9 rounded-full"
              disabled={durationMin >= 240}
              onClick={() => setDurationMin((value) => Math.min(240, value + 30))}
            >
              <Plus className="size-4" />
            </Button>
          </div>
        </div>

        {selected.length < 2 ? (
          <p className="py-4 text-center text-sm text-muted-foreground">{t('match.pickHint')}</p>
        ) : (
          <>
            <div className="flex items-center gap-1">
              <Button
                variant="ghost"
                size="icon"
                className="size-8"
                onClick={() => setWeekStart((current) => addDays(current, -7))}
                aria-label="previous week"
              >
                <ChevronLeft className="size-5" />
              </Button>
              <span className="flex-1 text-center text-sm font-bold capitalize">
                {formatWeekTitle(weekStart)}
              </span>
              <Button
                variant="ghost"
                size="icon"
                className="size-8"
                onClick={() => setWeekStart((current) => addDays(current, 7))}
                aria-label="next week"
              >
                <ChevronRight className="size-5" />
              </Button>
            </div>

            {isFetching ? (
              <p className="py-4 text-center text-sm text-muted-foreground">{t('match.loading')}</p>
            ) : sorted.length === 0 ? (
              <p className="py-4 text-center text-sm text-muted-foreground">{t('match.noOverlap')}</p>
            ) : (
              <div className="flex max-h-72 flex-col gap-1.5 overflow-y-auto">
                {sorted.map((slot) => {
                  const start = new Date(slot.startsAt);
                  const available = availableFor(slot);
                  return (
                    <button
                      key={slot.startsAt}
                      type="button"
                      disabled={book.isPending || available.length === 0}
                      onClick={() =>
                        book.mutate({
                          clientIds: slot.full ? selected : available,
                          startsAt: slot.startsAt,
                        })
                      }
                      className={cn(
                        'flex items-center gap-3 rounded-xl border px-3 py-2.5 text-left',
                        slot.full ? 'border-ok/40 bg-ok-tint/40' : 'border-warn/40 bg-warn-tint/40',
                      )}
                    >
                      <span
                        className={cn(
                          'h-8 w-1 shrink-0 rounded-full',
                          slot.full ? 'bg-ok' : 'bg-warn',
                        )}
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-extrabold tabular-nums">
                          {formatTime(start)}–{formatTime(new Date(slot.endsAt))}
                        </p>
                        {!slot.full && (
                          <p className="truncate text-[11px] text-muted-foreground">
                            {t('match.missing', { names: slot.missingNames.join(', ') })}
                          </p>
                        )}
                      </div>
                      <span
                        className={cn(
                          'shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold',
                          slot.full ? 'bg-ok-tint text-ok' : 'bg-warn-tint text-warn',
                        )}
                      >
                        {slot.full
                          ? t('match.allFree')
                          : t('match.partial', { have: available.length, total: selected.length })}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>
    </BottomSheet>
  );
}
