import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { addDays, isToday } from 'date-fns';
import type { AvailabilityWeekResponse, ClientBookingResponse } from '@fitness/shared';
import { Button } from '@/components/ui/button';
import { BottomSheet } from '@/components/BottomSheet';
import { ClientDayGrid } from '@/components/calendar/ClientDayGrid';
import { WeekStrip } from '@/components/calendar/WeekStrip';
import { WeekScrollGrid } from '@/components/calendar/WeekScrollGrid';
import { HoursEditor } from '@/components/schedule/HoursEditor';
import { api } from '@/lib/api';
import { useTourStep } from '@/lib/tour/useTourStep';
import {
  formatTime,
  formatWeekTitle,
  formatWeekdayDayMonth,
  isSameLocalDay,
  isoDateOf,
  weekDays,
  weekStartOf,
} from '@/lib/time';
import { cn } from '@/lib/utils';

type Segment = 'schedule' | 'availability';

/** Evening band the tour points at — a hint of where a busy person usually trains. */
const TOUR_BAND: [number, number] = [18 * 60, 21 * 60];

function AvailabilityEditor() {
  const { t } = useTranslation();
  const tourStep = useTourStep();
  return (
    <HoursEditor
      baseKey={['availability']}
      tourWindow={tourStep === 'availability' ? TOUR_BAND : undefined}
      fetchWeek={(weekStartIso) =>
        api<AvailabilityWeekResponse>(`/me/availability?weekStart=${weekStartIso}`)
      }
      save={(scope, slots) => api('/me/availability', { method: 'PUT', body: { scope, slots } })}
      resetWeek={(weekStartIso) =>
        api(`/me/availability/override/${weekStartIso}`, { method: 'DELETE' })
      }
      hint={t('clientCal.availabilityHint')}
      confirm
    />
  );
}

interface ScheduleProps {
  weekStart: Date;
  setWeekStart: (day: Date) => void;
  selectedDay: Date;
  setSelectedDay: (day: Date) => void;
}

function Schedule({ weekStart, setWeekStart, selectedDay, setSelectedDay }: ScheduleProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [tapped, setTapped] = useState<ClientBookingResponse | null>(null);

  // Fetch per selected week so swiping into past weeks shows their sessions too.
  const { data: bookings } = useQuery({
    queryKey: ['my-bookings', isoDateOf(weekStart)],
    queryFn: () => {
      const from = weekStart.toISOString();
      const to = addDays(weekStart, 7).toISOString();
      return api<ClientBookingResponse[]>(`/me/bookings?from=${from}&to=${to}`);
    },
  });

  const cancel = useMutation({
    mutationFn: (bookingId: string) =>
      api<{ canceled: boolean }>(`/me/bookings/${bookingId}/cancel`, { method: 'POST' }),
    onSuccess: (result) => {
      setTapped(null);
      void queryClient.invalidateQueries({ queryKey: ['my-bookings'] });
      void queryClient.invalidateQueries({ queryKey: ['my-events'] });
      void queryClient.invalidateQueries({ queryKey: ['my-upcoming'] });
      toast.success(result.canceled ? t('clientCal.canceled') : t('clientCal.cancelRequested'));
    },
    onError: () => toast.error(t('common.error')),
  });

  const all = bookings ?? [];
  const bookingsOn = (day: Date) => all.filter((b) => isSameLocalDay(new Date(b.startsAt), day));

  const density: Record<string, number> = {};
  for (const day of weekDays(weekStart)) {
    density[isoDateOf(day)] = bookingsOn(day).length > 0 ? 1 : 0;
  }

  return (
    <div className="flex flex-col gap-3">
      <WeekStrip
        weekStart={weekStart}
        selectedDay={selectedDay}
        onSelectDay={setSelectedDay}
        onWeekChange={(next) => {
          const back = next.getTime() < weekStart.getTime();
          setWeekStart(next);
          setSelectedDay(back ? addDays(next, 6) : next);
        }}
        density={density}
      />
      <WeekScrollGrid
        weekStart={weekStart}
        selectedDay={selectedDay}
        onSelectDay={setSelectedDay}
        onDaySwipe={(delta) => {
          const newDay = addDays(selectedDay, delta);
          setWeekStart(weekStartOf(newDay));
          setSelectedDay(newDay);
        }}
        emptyHint={t('clientCal.emptyDay')}
        dayEmpty={(day) => bookingsOn(day).length === 0}
        dayHeaderText={formatWeekdayDayMonth}
        dayHeaderToday={isToday}
        renderDay={(day) => (
          <ClientDayGrid day={day} bookings={bookingsOn(day)} onTap={setTapped} />
        )}
      />

      <BottomSheet
        open={tapped !== null}
        onOpenChange={(open) => !open && setTapped(null)}
        title={
          tapped
            ? `${formatWeekdayDayMonth(new Date(tapped.startsAt))}, ${formatTime(new Date(tapped.startsAt))}`
            : ''
        }
      >
        {tapped && (
          <div className="flex flex-col gap-3 pb-2">
            <p className="text-sm text-muted-foreground">
              {tapped.trainerName}
              {tapped.gymName ? ` · ${tapped.gymName}` : ''}
            </p>
            <Button
              className="h-12 rounded-xl font-bold"
              onClick={() => navigate(`/plan/${tapped.id}`)}
            >
              {t('clientCal.openPlan')}
            </Button>
            {tapped.canceling ? (
              <p className="text-sm font-bold text-warn">{t('clientCal.requestSent')}</p>
            ) : (
              <>
                <p className="text-xs text-muted-foreground">{t('clientCal.cancelInWindow')}</p>
                <p className="text-xs text-muted-foreground">{t('clientCal.cancelOutWindow')}</p>
                <Button
                  variant="outline"
                  className="h-12 rounded-xl font-bold text-bad"
                  disabled={cancel.isPending}
                  onClick={() => cancel.mutate(tapped.id)}
                >
                  {t('clientCal.cancel')}
                </Button>
              </>
            )}
          </div>
        )}
      </BottomSheet>
    </div>
  );
}

export default function ClientCalendarPage() {
  const { t } = useTranslation();
  const [searchParams] = useSearchParams();
  const [segment, setSegment] = useState<Segment>(
    searchParams.get('tab') === 'availability' ? 'availability' : 'schedule',
  );
  const [weekStart, setWeekStart] = useState(() => weekStartOf(new Date()));
  const [selectedDay, setSelectedDay] = useState(() => new Date());

  return (
    <div className="flex flex-col gap-4">
      {/* Prototype `cCalTitle`: the schedule is titled by the visible week's month. */}
      <h1 className="text-2xl font-extrabold">
        {segment === 'schedule' ? formatWeekTitle(weekStart) : t('nav.calendar')}
      </h1>
      <div className="grid grid-cols-2 gap-1 rounded-xl bg-surf-2 p-1">
        {(['schedule', 'availability'] as Segment[]).map((option) => (
          <button
            key={option}
            type="button"
            onClick={() => setSegment(option)}
            className={cn(
              'min-h-10 rounded-lg text-sm font-bold transition-colors',
              segment === option ? 'bg-card text-tint-tx shadow-sm' : 'text-muted-foreground',
            )}
          >
            {t(`clientCal.${option}`)}
          </button>
        ))}
      </div>
      {segment === 'schedule' && (
        <p className="text-xs leading-relaxed text-muted-foreground">{t('clientCal.readOnlyNote')}</p>
      )}
      {segment === 'schedule' ? (
        <Schedule
          weekStart={weekStart}
          setWeekStart={setWeekStart}
          selectedDay={selectedDay}
          setSelectedDay={setSelectedDay}
        />
      ) : (
        <AvailabilityEditor />
      )}
    </div>
  );
}
