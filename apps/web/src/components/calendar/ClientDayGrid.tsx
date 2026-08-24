import { useTranslation } from 'react-i18next';
import type { ClientBookingResponse } from '@fitness/shared';
import {
  GRID_END_MIN,
  GRID_HEIGHT_PX,
  GRID_START_MIN,
  PX_PER_MIN,
  STEP_MIN,
  formatMinutes,
  isSameLocalDay,
  minutesOfDay,
} from '@/lib/time';
import { useNow } from '@/lib/useNow';
import { cn } from '@/lib/utils';

/** Read-only day column of the client's sessions on the shared time grid — tap opens the session. */
export function ClientDayGrid({
  day,
  bookings,
  onTap,
}: {
  day: Date;
  bookings: ClientBookingResponse[];
  onTap: (booking: ClientBookingResponse) => void;
}) {
  const { t } = useTranslation();
  const now = useNow();
  const nowDate = new Date(now);
  const isToday = isSameLocalDay(day, nowDate);
  const nowMin = minutesOfDay(nowDate);

  const hours: number[] = [];
  for (let min = GRID_START_MIN; min <= GRID_END_MIN; min += 60) hours.push(min);

  return (
    <div className="flex gap-1.5">
      <div className="relative w-10 shrink-0" style={{ height: GRID_HEIGHT_PX }}>
        {hours.map((min) => (
          <span
            key={min}
            className="absolute right-1 -translate-y-1/2 text-[10px] font-semibold text-muted-foreground"
            style={{ top: (min - GRID_START_MIN) * PX_PER_MIN }}
          >
            {formatMinutes(min)}
          </span>
        ))}
      </div>

      <div
        className="relative flex-1 overflow-hidden rounded-xl bg-background"
        style={{ height: GRID_HEIGHT_PX }}
      >
        {hours.map((min) => (
          <div
            key={min}
            className="absolute inset-x-0 border-t border-border"
            style={{ top: (min - GRID_START_MIN) * PX_PER_MIN }}
          />
        ))}

        {isToday && nowMin >= GRID_START_MIN && nowMin <= GRID_END_MIN && (
          <div
            className="pointer-events-none absolute inset-x-0 z-20"
            style={{ top: (nowMin - GRID_START_MIN) * PX_PER_MIN }}
          >
            <div className="relative border-t-2 border-bad">
              <span className="absolute -left-0.5 -top-[5px] size-2 rounded-full bg-bad" />
            </div>
          </div>
        )}

        {bookings.map((booking) => {
          const startsAt = new Date(booking.startsAt);
          const endsAt = new Date(booking.endsAt);
          const startMin = minutesOfDay(startsAt);
          const durationMin = Math.round((endsAt.getTime() - startsAt.getTime()) / 60_000);
          const past = startsAt.getTime() < now;
          const flagged = booking.gymChanged || booking.outsideAvailability || booking.canceling;
          return (
            <button
              key={booking.id}
              type="button"
              onClick={() => onTap(booking)}
              className={cn(
                'absolute inset-x-1 z-10 overflow-hidden rounded-lg border bg-card py-1.5 pl-3 pr-2 text-left',
                flagged ? 'border-warn' : 'border-border',
                past && 'opacity-60',
              )}
              style={{
                top: (startMin - GRID_START_MIN) * PX_PER_MIN,
                height: Math.max(durationMin, STEP_MIN) * PX_PER_MIN,
              }}
            >
              <span className="pointer-events-none absolute inset-y-1 left-0 w-[3px] rounded-full bg-tint-tx" />
              <p className="truncate text-xs font-bold">
                {booking.trainerName}
                {booking.gymChanged && (
                  <span className="ml-1 rounded bg-warn-tint px-1 py-0.5 text-[9px] font-bold text-warn">
                    {t('clientCal.gymChanged')}
                  </span>
                )}
                {booking.outsideAvailability && (
                  <span className="ml-1 rounded bg-bad-tint px-1 py-0.5 text-[9px] font-bold text-bad">
                    {t('clientCal.outsideSlot')}
                  </span>
                )}
                {booking.canceling && (
                  <span className="ml-1 rounded bg-bad-tint px-1 py-0.5 text-[9px] font-bold text-bad">
                    {t('clientCal.requestSent')}
                  </span>
                )}
              </p>
              <p className="text-[10px] font-semibold tabular-nums text-muted-foreground">
                {formatMinutes(startMin)}–{formatMinutes(startMin + durationMin)}
                {booking.gymName ? ` · ${booking.gymName}` : ''}
              </p>
            </button>
          );
        })}
      </div>
    </div>
  );
}
