import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, Minus, Plus } from 'lucide-react';
import type { BookingResponse, ClientListItem, GymResponse } from '@fitness/shared';
import { Button } from '@/components/ui/button';
import { BottomSheet } from '@/components/BottomSheet';
import { InitialsAvatar } from '@/components/InitialsAvatar';
import { formatDayMonth, formatTime } from '@/lib/time';
import { cn } from '@/lib/utils';

interface NewBookingSheetProps {
  start: Date | null;
  clients: ClientListItem[];
  gyms: GymResponse[];
  dayBookings: BookingResponse[];
  defaultDurationMin: number;
  pending: boolean;
  onClose: () => void;
  onSubmit: (clientIds: string[], durationMin: number, gymId: string | null, oneOff: boolean) => void;
}

export function NewBookingSheet({
  start,
  clients,
  gyms,
  dayBookings,
  defaultDurationMin,
  pending,
  onClose,
  onSubmit,
}: NewBookingSheetProps) {
  const { t } = useTranslation();
  const [selected, setSelected] = useState<string[]>([]);
  const [durationMin, setDurationMin] = useState(defaultDurationMin);
  const [gymId, setGymId] = useState<string | null>(gyms[0]?.id ?? null);
  const [oneOff, setOneOff] = useState(false);

  const toggle = (clientId: string) =>
    setSelected((current) =>
      current.includes(clientId)
        ? current.filter((id) => id !== clientId)
        : [...current, clientId],
    );

  // Soft overlap notice: which existing sessions overlap the chosen slot.
  const overlapNames =
    start !== null
      ? dayBookings
          .filter((booking) => {
            const bStart = new Date(booking.startsAt).getTime();
            const bEnd = new Date(booking.endsAt).getTime();
            const sStart = start.getTime();
            const sEnd = sStart + durationMin * 60_000;
            return bStart < sEnd && bEnd > sStart;
          })
          .flatMap((booking) => booking.participants.map((participant) => participant.name))
      : [];

  const kindLabel =
    selected.length <= 1
      ? t('booking.kindPersonal')
      : selected.length === 2
        ? t('booking.kindSplit')
        : t('booking.kindGroup');

  const reset = () => {
    setSelected([]);
    setDurationMin(defaultDurationMin);
    setGymId(gyms[0]?.id ?? null);
    setOneOff(false);
  };

  return (
    <BottomSheet
      open={start !== null}
      onOpenChange={(open) => {
        if (!open) {
          reset();
          onClose();
        }
      }}
      title={t('booking.whoTitle')}
      description={start ? `${formatDayMonth(start)}, ${formatTime(start)}` : undefined}
    >
      <div className="flex flex-col gap-4 pb-2">
        <div className="max-h-64 overflow-y-auto rounded-xl bg-surf-2">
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
                className="flex min-h-14 w-full items-center gap-3 border-b border-border px-3 py-2 text-left last:border-b-0"
              >
                <InitialsAvatar name={client.name} className="size-9 text-xs" />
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

        {selected.length > 0 && (
          <p className="text-center text-xs font-bold uppercase tracking-wide text-tint-tx">
            {kindLabel}
          </p>
        )}

        {!oneOff &&
          (() => {
            const warnings: string[] = [];
            for (const clientId of selected) {
              const client = clients.find((entry) => entry.clientId === clientId);
              if (!client) continue;
              const name = client.name.split(' ')[0];
              if (client.packRemaining <= 0) warnings.push(`${name}: ${t('booking.warnDebt')}`);
              else if (client.packRemaining === 1)
                warnings.push(`${name}: ${t('booking.warnLastSession')}`);
              if (client.doneThisWeek >= client.planPerWeek)
                warnings.push(`${name}: ${t('booking.warnOverPlan')}`);
            }
            return warnings.length > 0 ? (
              <div className="flex flex-col gap-1 rounded-xl bg-warn-tint p-3">
                {warnings.map((warning) => (
                  <p key={warning} className="text-xs font-semibold text-warn">
                    {warning}
                  </p>
                ))}
              </div>
            ) : null;
          })()}

        {overlapNames.length > 0 && (
          <p className="rounded-xl bg-surf-2 p-3 text-xs font-semibold text-muted-foreground">
            {t('booking.overlapWarn', { names: [...new Set(overlapNames)].join(', ') })}
          </p>
        )}

        <div className="flex items-center justify-between">
          <span className="text-sm font-bold">{t('booking.duration')}</span>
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

        {gyms.length > 0 && (
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-bold">{t('booking.gym')}</span>
            <div className="flex flex-wrap gap-1.5">
              {gyms.map((gymOption) => (
                <button
                  key={gymOption.id}
                  type="button"
                  onClick={() => setGymId(gymId === gymOption.id ? null : gymOption.id)}
                  className={cn(
                    'min-h-9 rounded-full px-3.5 text-xs font-bold transition-colors',
                    gymId === gymOption.id
                      ? 'bg-tint text-tint-tx'
                      : 'bg-surf-2 text-muted-foreground',
                  )}
                >
                  {gymOption.name}
                </button>
              ))}
            </div>
          </div>
        )}

        <button
          type="button"
          onClick={() => setOneOff((value) => !value)}
          className="flex items-center gap-3 rounded-xl bg-surf-2 p-3 text-left"
        >
          <span
            className={cn(
              'flex size-6 shrink-0 items-center justify-center rounded-md border-2',
              oneOff ? 'border-primary bg-primary text-primary-foreground' : 'border-border',
            )}
          >
            {oneOff && <Check className="size-4" />}
          </span>
          <span className="flex-1">
            <span className="block text-sm font-bold">{t('booking.oneOff')}</span>
            <span className="block text-xs text-muted-foreground">{t('booking.oneOffHint')}</span>
          </span>
        </button>

        <Button
          className="h-12 rounded-xl font-bold"
          disabled={selected.length === 0 || pending}
          onClick={() => onSubmit(selected, durationMin, gymId, oneOff)}
        >
          {t('booking.book', { count: selected.length })}
        </Button>
      </div>
    </BottomSheet>
  );
}
