import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { addDays } from 'date-fns';
import { ArrowLeft, Check } from 'lucide-react';
import type {
  AvailabilityResponse,
  BookingResponse,
  ClientBusyBlock,
  ClientDetailResponse,
  GymResponse,
  SlotSuggestion,
} from '@fitness/shared';
import { Button } from '@/components/ui/button';
import { BottomSheet } from '@/components/BottomSheet';
import { InitialsAvatar } from '@/components/InitialsAvatar';
import { DayGrid } from '@/components/calendar/DayGrid';
import { WeekStrip } from '@/components/calendar/WeekStrip';
import { Stepper } from '@/components/Stepper';
import { api, ApiError } from '@/lib/api';
import { useSwipe } from '@/lib/useSwipe';
import {
  formatDayMonth,
  formatTime,
  formatWeekdayDayMonth,
  isSameLocalDay,
  minutesOfDay,
  slotsFromApi,
  weekRangeIso,
  weekStartOf,
} from '@/lib/time';
import { cn } from '@/lib/utils';

export default function BookClientPage() {
  const { t } = useTranslation();
  const { clientId } = useParams<{ clientId: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [weekStart, setWeekStart] = useState(() => weekStartOf(new Date()));
  const [selectedDay, setSelectedDay] = useState(() => new Date());
  const [durationMin, setDurationMin] = useState(60);
  const [gymChoice, setGymChoice] = useState<string | null>(null);
  const [gymTouched, setGymTouched] = useState(false);
  const [pickedStart, setPickedStart] = useState<Date | null>(null);
  const [showYellow, setShowYellow] = useState(false);
  const [oneOff, setOneOff] = useState(false);
  const [confErr, setConfErr] = useState(false);
  const pickSlot = (date: Date) => {
    setConfErr(false);
    setPickedStart(date);
  };

  const { from, to } = weekRangeIso(weekStart);

  const { data: client } = useQuery({
    queryKey: ['client', clientId],
    queryFn: () => api<ClientDetailResponse>(`/workspace/clients/${clientId}`),
  });
  const { data: gyms } = useQuery({
    queryKey: ['gyms'],
    queryFn: () => api<GymResponse[]>('/workspace/gyms'),
  });
  const { data: availability } = useQuery({
    queryKey: ['client-availability', clientId],
    queryFn: async () => {
      const response = await api<AvailabilityResponse>(
        `/workspace/clients/${clientId}/availability`,
      );
      return { slots: slotsFromApi(response.slots) } satisfies AvailabilityResponse;
    },
  });
  const { data: busy } = useQuery({
    queryKey: ['client-busy', clientId, from],
    queryFn: () => api<ClientBusyBlock[]>(`/workspace/clients/${clientId}/busy?from=${from}&to=${to}`),
  });
  const { data: calendar } = useQuery({
    queryKey: ['calendar', from],
    queryFn: () => api<BookingResponse[]>(`/workspace/calendar?from=${from}&to=${to}`),
  });
  const { data: suggestions } = useQuery({
    queryKey: ['suggestions', clientId, from, durationMin],
    queryFn: () =>
      api<SlotSuggestion[]>(
        `/workspace/suggestions?clientIds=${clientId}&durationMin=${durationMin}&from=${from}&to=${to}`,
      ),
  });

  // Default gym = first, until the trainer picks one explicitly.
  const gymId = gymTouched ? gymChoice : (gyms?.[0]?.id ?? null);
  const setGymId = (value: string | null) => {
    setGymTouched(true);
    setGymChoice(value);
  };

  const create = useMutation({
    mutationFn: () =>
      api<BookingResponse>('/workspace/bookings', {
        method: 'POST',
        body: {
          clientIds: [clientId],
          startsAt: pickedStart!.toISOString(),
          durationMin,
          ...(gymId && { gymId }),
          ...(oneOff && { oneOff: true }),
        },
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['calendar'] });
      void queryClient.invalidateQueries({ queryKey: ['clients'] });
      toast.success(t('booking.created'));
      navigate('/calendar');
    },
    onError: (error) => {
      // First-win conflict → inline banner in the sheet; other errors → toast.
      if (error instanceof ApiError && error.code === 'BOOKING_CONFLICT') setConfErr(true);
      else toast.error(t('common.error'));
    },
  });

  const daySuggestions = (suggestions ?? []).filter((slot) =>
    isSameLocalDay(new Date(slot.startsAt), selectedDay),
  );
  const greenDay = daySuggestions.filter((slot) => slot.full);
  const yellowDay = daySuggestions.filter((slot) => !slot.full);

  const dayBusy = (busy ?? [])
    .filter((block) => isSameLocalDay(new Date(block.startsAt), selectedDay))
    .map((block) => ({
      startMin: minutesOfDay(new Date(block.startsAt)),
      endMin: minutesOfDay(new Date(block.endsAt)),
    }));
  const dayBookings = (calendar ?? []).filter((booking) =>
    isSameLocalDay(new Date(booking.startsAt), selectedDay),
  );

  // Soft overlap notice: existing sessions overlapping the picked slot.
  const overlapNames =
    pickedStart !== null
      ? [
          ...new Set(
            dayBookings
              .filter((booking) => {
                const bStart = new Date(booking.startsAt).getTime();
                const bEnd = new Date(booking.endsAt).getTime();
                const sStart = pickedStart.getTime();
                const sEnd = sStart + durationMin * 60_000;
                return bStart < sEnd && bEnd > sStart;
              })
              .flatMap((booking) => booking.participants.map((participant) => participant.name)),
          ),
        ]
      : [];

  const daySwipe = useSwipe({
    onSwipeLeft: () => setSelectedDay((day) => addDays(day, 1)),
    onSwipeRight: () => setSelectedDay((day) => addDays(day, -1)),
  });

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-2">
        <Button variant="ghost" size="icon" onClick={() => navigate(-1)} aria-label={t('common.back')}>
          <ArrowLeft className="size-5" />
        </Button>
        <div className="min-w-0">
          <h1 className="text-lg font-extrabold">
            {t('booking.bookTitle', { name: client?.name ?? '' })}
          </h1>
          <p className="text-xs text-muted-foreground">{t('booking.bookHint')}</p>
        </div>
      </div>

      <WeekStrip
        weekStart={weekStart}
        selectedDay={selectedDay}
        onSelectDay={setSelectedDay}
        onWeekChange={(next) => {
          setWeekStart(next);
          setSelectedDay(next);
        }}
      />

      <section className="flex flex-col gap-2">
        <h2 className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
          {t('booking.suggestTitle')}
        </h2>
        {daySuggestions.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('booking.noSuggestions')}</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {greenDay.map((slot) => (
              <button
                key={slot.startsAt}
                type="button"
                onClick={() => pickSlot(new Date(slot.startsAt))}
                className="rounded-full bg-ok-tint px-3 py-1.5 text-xs font-bold text-ok"
              >
                {formatTime(new Date(slot.startsAt))}
              </button>
            ))}
            {showYellow &&
              yellowDay.map((slot) => (
                <button
                  key={slot.startsAt}
                  type="button"
                  onClick={() => pickSlot(new Date(slot.startsAt))}
                  className="rounded-full bg-warn-tint px-3 py-1.5 text-xs font-bold text-warn"
                  title={t('booking.missing', { names: slot.missingNames.join(', ') })}
                >
                  {formatTime(new Date(slot.startsAt))}
                </button>
              ))}
            {!showYellow && yellowDay.length > 0 && (
              <button
                type="button"
                onClick={() => setShowYellow(true)}
                className="rounded-full bg-surf-2 px-3 py-1.5 text-xs font-bold text-muted-foreground"
              >
                {t('booking.showMore')} ({yellowDay.length})
              </button>
            )}
          </div>
        )}
      </section>

      <p className="pb-1 text-xs font-bold uppercase tracking-wide text-tint-tx">
        {formatWeekdayDayMonth(selectedDay)}
      </p>
      <div {...daySwipe}>
        <DayGrid
          day={selectedDay}
          bookings={dayBookings}
          workSlots={undefined}
          availabilityOverlay={availability?.slots}
          busyOverlay={dayBusy}
          onEmptyTap={pickSlot}
        />
      </div>

      <BottomSheet
        open={pickedStart !== null}
        onOpenChange={(open) => {
          if (!open) {
            setPickedStart(null);
            setOneOff(false);
          }
        }}
        title={t('booking.confirmTitle')}
        description={
          pickedStart ? `${formatDayMonth(pickedStart)}, ${formatTime(pickedStart)}` : undefined
        }
      >
        <div className="flex flex-col gap-4 pb-2">
          <div className="flex items-center gap-3 rounded-xl bg-surf-2 p-3">
            <InitialsAvatar name={client?.name ?? ''} className="size-9 text-xs" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-bold">{client?.name}</p>
              <p className="text-xs text-muted-foreground">
                {pickedStart
                  ? `${formatWeekdayDayMonth(pickedStart)}, ${formatTime(pickedStart)}`
                  : ''}
              </p>
            </div>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-sm font-bold">{t('booking.duration')}</span>
            <Stepper
              value={durationMin}
              min={30}
              max={240}
              step={30}
              onChange={setDurationMin}
              format={(value) => t('booking.minutes', { count: value })}
            />
          </div>
          {gyms && gyms.length > 0 && (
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

          {overlapNames.length > 0 && (
            <p className="rounded-xl bg-surf-2 p-3 text-xs font-semibold text-muted-foreground">
              {t('booking.overlapWarn', { names: overlapNames.join(', ') })}
            </p>
          )}

          {confErr && (
            <p className="rounded-xl bg-bad-tint p-3 text-xs font-semibold text-bad">
              {t('booking.conflict')}
            </p>
          )}

          <Button
            className="h-12 rounded-xl font-bold"
            disabled={create.isPending}
            onClick={() => create.mutate()}
          >
            {t('booking.confirm')}
          </Button>
        </div>
      </BottomSheet>
    </div>
  );
}
