import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import type { BookingResponse, CancelRequestResponse } from '@fitness/shared';
import { Button } from '@/components/ui/button';
import { InitialsAvatar } from '@/components/InitialsAvatar';
import { api } from '@/lib/api';
import { formatRelative, formatTime } from '@/lib/time';
import { useNow } from '@/lib/useNow';
import { cn } from '@/lib/utils';

/** Start/end of today (local) as ISO, derived from a reactive `now` (react-compiler safe). */
export function todayRange(now: number): { from: string; to: string } {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  return { from: start.toISOString(), to: end.toISOString() };
}

function firstNames(participants: { name: string }[]): string {
  const names = participants.map((p) => p.name.split(' ')[0]);
  return names.length <= 2 ? names.join(' + ') : names.join(', ');
}

export function TodayBoard() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const now = useNow();
  const { from, to } = todayRange(now);

  const { data: bookings } = useQuery({
    queryKey: ['calendar', from],
    queryFn: () => api<BookingResponse[]>(`/workspace/calendar?from=${from}&to=${to}`),
  });
  const { data: cancelReqs } = useQuery({
    queryKey: ['cancel-requests'],
    queryFn: () => api<CancelRequestResponse[]>('/workspace/cancel-requests'),
  });

  const cancelSet = useMemo(
    () => new Set((cancelReqs ?? []).map((request) => request.bookingId)),
    [cancelReqs],
  );

  const kindLabel = (count: number) =>
    count <= 1
      ? t('booking.kindPersonal')
      : count === 2
        ? t('booking.kindSplit')
        : t('booking.kindGroup');

  const today = (bookings ?? [])
    .filter((booking) => !booking.draft)
    .sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime());
  const upcoming = today.filter((booking) => new Date(booking.endsAt).getTime() > now);
  const next = upcoming[0] ?? null;
  const rest = next ? upcoming.slice(1) : upcoming;

  if (!next) return null;

  const nextStart = new Date(next.startsAt);
  const nextEnd = new Date(next.endsAt);
  const nextDurationMin = Math.round((nextEnd.getTime() - nextStart.getTime()) / 60_000);

  return (
    <div className="flex flex-col gap-4">
      {/* Next session hero card */}
      <div className="rounded-2xl border border-border bg-card p-4 shadow-sm">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-bold uppercase tracking-wider text-tint-tx">
            {t('home.nextUp')} · {formatRelative(nextStart.getTime(), now)}
          </span>
          {next.gymName && <span className="text-xs text-muted-foreground">{next.gymName}</span>}
        </div>
        <p className="pt-2.5 text-[26px] font-extrabold leading-none tracking-tight">
          {formatTime(nextStart)}–{formatTime(nextEnd)}
        </p>
        <div className="flex items-center gap-2.5 pt-2">
          <InitialsAvatar name={next.participants[0]?.name ?? ''} className="size-8 text-xs" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-bold">{firstNames(next.participants)}</p>
            <p className="text-xs text-muted-foreground">
              {kindLabel(next.participants.length)} · {t('booking.minutes', { count: nextDurationMin })}
            </p>
          </div>
        </div>
        <div className="flex gap-2 pt-3.5">
          <Button
            className="h-10 flex-1 rounded-xl font-bold"
            onClick={() => navigate(`/plan/${next.id}`)}
          >
            {t('plan.openPlan')}
          </Button>
          <Button
            variant="outline"
            className="h-10 rounded-xl font-bold"
            onClick={() => navigate('/calendar')}
          >
            {t('home.reschedule')}
          </Button>
        </div>
      </div>

      {/* Rest of today */}
      {rest.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
            {t('home.todayNext')}
          </h2>
          <div className="flex flex-col gap-1.5">
            {rest.map((booking) => {
              const start = new Date(booking.startsAt);
              const end = new Date(booking.endsAt);
              const personal = booking.participants.length <= 1;
              return (
                <button
                  key={booking.id}
                  type="button"
                  onClick={() => navigate('/calendar')}
                  className="flex items-center gap-3 rounded-xl border border-border bg-card px-3 py-2.5 text-left"
                >
                  <span className="w-10 shrink-0 text-xs font-bold text-tint-tx">
                    {formatTime(start)}
                  </span>
                  <span
                    className={cn(
                      'w-0.5 self-stretch rounded-full',
                      personal ? 'bg-tint-tx' : 'bg-ok',
                    )}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-bold">{firstNames(booking.participants)}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {formatTime(start)}–{formatTime(end)} · {kindLabel(booking.participants.length)}
                    </p>
                  </div>
                  {cancelSet.has(booking.id) && (
                    <span className="rounded-md bg-bad-tint px-2 py-0.5 text-[10px] font-bold text-bad">
                      {t('home.cancelPending')}
                    </span>
                  )}
                  {booking.participants.length > 2 && (
                    <span className="rounded-md bg-tint px-1.5 py-0.5 text-[11px] font-bold text-tint-tx">
                      {booking.participants.length}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
