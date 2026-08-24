import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { addDays } from 'date-fns';
import { CalendarDays } from 'lucide-react';
import type {
  AutoplanResult,
  BookingResponse,
  CancelRequestResponse,
  ClientListItem,
  DraftPreviewClient,
  DraftSummary,
  GymResponse,
  TrainerSettingsResponse,
  WorkHoursResponse,
} from '@fitness/shared';
import { Button } from '@/components/ui/button';
import { BottomSheet } from '@/components/BottomSheet';
import { EmptyState } from '@/components/EmptyState';
import { BookingSheet } from '@/components/calendar/BookingSheet';
import { DayGrid } from '@/components/calendar/DayGrid';
import { NewBookingSheet } from '@/components/calendar/NewBookingSheet';
import { MatchSheet } from '@/components/calendar/MatchSheet';
import { WeekScrollGrid } from '@/components/calendar/WeekScrollGrid';
import { WeekStrip } from '@/components/calendar/WeekStrip';
import { api, ApiError } from '@/lib/api';
import { useActiveRole } from '@/lib/role';
import {
  formatTime,
  formatWeekdayDayMonth,
  formatWeekTitle,
  isSameLocalDay,
  isoDateOf,
  slotsFromApi,
  weekDays,
  weekRangeIso,
  weekStartOf,
} from '@/lib/time';
import { cn } from '@/lib/utils';

type ViewMode = 'grid' | 'list';

export default function CalendarPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { isTrainer } = useActiveRole();
  const [weekStart, setWeekStart] = useState(() => weekStartOf(new Date()));
  const [selectedDay, setSelectedDay] = useState(() => new Date());
  const [view, setView] = useState<ViewMode>('grid');
  const [newStart, setNewStart] = useState<Date | null>(null);
  const [matchOpen, setMatchOpen] = useState(false);
  const [activeBooking, setActiveBooking] = useState<BookingResponse | null>(null);
  const [planResult, setPlanResult] = useState<AutoplanResult | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);

  const { from, to } = weekRangeIso(weekStart);
  const weekStartIso = isoDateOf(weekStart);

  const { data: bookings } = useQuery({
    queryKey: ['calendar', from],
    queryFn: () => api<BookingResponse[]>(`/workspace/calendar?from=${from}&to=${to}`),
    enabled: isTrainer,
  });
  const { data: cancelReqs } = useQuery({
    queryKey: ['cancel-requests'],
    queryFn: () => api<CancelRequestResponse[]>('/workspace/cancel-requests'),
    enabled: isTrainer,
  });
  const cancelSet = useMemo(
    () => new Set((cancelReqs ?? []).map((request) => request.bookingId)),
    [cancelReqs],
  );
  // Slot caches under ['work-hours', …] always hold LOCAL wall-clock (API is UTC).
  const { data: workHours } = useQuery({
    queryKey: ['work-hours', weekStartIso],
    queryFn: async () => {
      const response = await api<WorkHoursResponse>(
        `/workspace/work-hours?weekStart=${weekStartIso}`,
      );
      return {
        template: slotsFromApi(response.template),
        override: response.override ? slotsFromApi(response.override) : null,
        effective: slotsFromApi(response.effective),
      } satisfies WorkHoursResponse;
    },
    enabled: isTrainer,
  });
  const { data: gyms } = useQuery({
    queryKey: ['gyms'],
    queryFn: () => api<GymResponse[]>('/workspace/gyms'),
    enabled: isTrainer,
  });
  const { data: clients } = useQuery({
    queryKey: ['clients'],
    queryFn: () => api<ClientListItem[]>('/workspace/clients'),
    enabled: isTrainer,
  });
  const { data: settings } = useQuery({
    queryKey: ['trainer-settings'],
    queryFn: () => api<TrainerSettingsResponse>('/workspace/settings'),
    enabled: isTrainer,
  });
  const { data: draftSummary } = useQuery({
    queryKey: ['drafts', from],
    queryFn: () => api<DraftSummary>(`/workspace/drafts/summary?from=${from}&to=${to}`),
    enabled: isTrainer,
  });
  const { data: draftPreview } = useQuery({
    queryKey: ['draft-preview', from],
    queryFn: () => api<DraftPreviewClient[]>(`/workspace/drafts/preview?from=${from}&to=${to}`),
    enabled: isTrainer && previewOpen,
  });

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['calendar'] });
    void queryClient.invalidateQueries({ queryKey: ['drafts'] });
  };

  const planWeek = useMutation({
    mutationFn: () =>
      api<AutoplanResult>('/workspace/plan-week', {
        method: 'POST',
        body: { weekStart: weekStartIso },
      }),
    onSuccess: (result) => {
      invalidate();
      setPlanResult(result);
    },
    onError: () => toast.error(t('common.error')),
  });

  const confirmDrafts = useMutation({
    mutationFn: () =>
      api('/workspace/drafts/confirm', { method: 'POST', body: { weekStart: weekStartIso } }),
    onSuccess: () => {
      setPreviewOpen(false);
      invalidate();
      void queryClient.invalidateQueries({ queryKey: ['clients'] });
      toast.success(t('draft.confirmed'));
    },
    onError: () => toast.error(t('common.error')),
  });

  const resetDrafts = useMutation({
    mutationFn: () =>
      api('/workspace/drafts/reset', { method: 'POST', body: { weekStart: weekStartIso } }),
    onSuccess: () => {
      invalidate();
      toast.success(t('draft.reset_done'));
    },
    onError: () => toast.error(t('common.error')),
  });

  const mutationError = (error: unknown) => {
    if (error instanceof ApiError && error.code === 'BOOKING_CONFLICT') {
      toast.error(t('booking.conflict'));
    } else if (error instanceof ApiError && error.code === 'PAST_TIME') {
      toast.error(t('booking.pastTime'));
    } else {
      toast.error(t('common.error'));
    }
  };

  const create = useMutation({
    mutationFn: (payload: {
      clientIds: string[];
      startsAt: string;
      durationMin: number;
      gymId: string | null;
      oneOff?: boolean;
    }) =>
      api<BookingResponse>('/workspace/bookings', {
        method: 'POST',
        body: {
          clientIds: payload.clientIds,
          startsAt: payload.startsAt,
          durationMin: payload.durationMin,
          ...(payload.gymId && { gymId: payload.gymId }),
          ...(payload.oneOff && { oneOff: true }),
        },
      }),
    onSuccess: () => {
      setNewStart(null);
      invalidate();
      toast.success(t('booking.created'));
    },
    onError: mutationError,
  });

  const update = useMutation({
    mutationFn: (payload: { id: string; startsAt?: string; durationMin?: number }) =>
      api(`/workspace/bookings/${payload.id}`, {
        method: 'PATCH',
        body: { startsAt: payload.startsAt, durationMin: payload.durationMin },
      }),
    onSuccess: invalidate,
    onError: (error) => {
      invalidate();
      mutationError(error);
    },
  });

  const remove = useMutation({
    mutationFn: (bookingId: string) => api(`/workspace/bookings/${bookingId}`, { method: 'DELETE' }),
    onError: () => toast.error(t('common.error')),
  });

  const deleteWithUndo = (booking: BookingResponse) => {
    setActiveBooking(null);
    remove.mutate(booking.id, {
      onSuccess: () => {
        invalidate();
        toast(t('booking.deleted'), {
          action: {
            label: t('common.undo'),
            onClick: () =>
              create.mutate({
                clientIds: booking.participants.map((participant) => participant.clientId),
                startsAt: booking.startsAt,
                durationMin: Math.round(
                  (new Date(booking.endsAt).getTime() - new Date(booking.startsAt).getTime()) /
                    60_000,
                ),
                gymId: booking.gymId,
              }),
          },
          duration: 4000,
        });
      },
    });
  };

  const density = useMemo(() => {
    const map: Record<string, number> = {};
    for (const booking of bookings ?? []) {
      const key = isoDateOf(new Date(booking.startsAt));
      map[key] = (map[key] ?? 0) + 1;
    }
    return map;
  }, [bookings]);

  const dayBookings = (bookings ?? []).filter((booking) =>
    isSameLocalDay(new Date(booking.startsAt), selectedDay),
  );

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-extrabold">{formatWeekTitle(weekStart)}</h1>
        <div className="grid grid-cols-2 gap-1 rounded-xl bg-surf-2 p-1">
          {(['grid', 'list'] as ViewMode[]).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => setView(mode)}
              className={cn(
                'min-h-8 rounded-lg px-3 text-xs font-bold transition-colors',
                view === mode ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground',
              )}
            >
              {t(`calendar.${mode}`)}
            </button>
          ))}
        </div>
      </div>

      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => {
            setWeekStart(weekStartOf(new Date()));
            setSelectedDay(new Date());
          }}
          className="shrink-0 rounded-full bg-tint px-3.5 py-1.5 text-xs font-bold text-tint-tx"
        >
          {t('calendar.today')}
        </button>
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            className="rounded-full font-bold"
            onClick={() => setMatchOpen(true)}
          >
            {t('match.open')}
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="rounded-full border-dashed font-bold text-tint-tx"
            disabled={planWeek.isPending}
            onClick={() => planWeek.mutate()}
          >
            {planWeek.isPending ? t('draft.planning') : t('draft.planWeek')}
          </Button>
        </div>
      </div>

      <WeekStrip
        weekStart={weekStart}
        selectedDay={selectedDay}
        onSelectDay={setSelectedDay}
        onWeekChange={(next) => {
          // Prototype rule: going back lands on Sunday, forward lands on Monday.
          const back = next.getTime() < weekStart.getTime();
          setWeekStart(next);
          setSelectedDay(back ? addDays(next, 6) : next);
        }}
        density={density}
      />

      {view === 'grid' ? (
        <WeekScrollGrid
          weekStart={weekStart}
          selectedDay={selectedDay}
          onSelectDay={setSelectedDay}
          onDaySwipe={(delta) => {
            // Horizontal day swipe: ±1 day, crossing the week boundary when needed.
            const newDay = addDays(selectedDay, delta);
            setWeekStart(weekStartOf(newDay));
            setSelectedDay(newDay);
          }}
          emptyHint={t('calendar.freeSlot')}
          dayEmpty={(day) =>
            !(bookings ?? []).some((booking) => isSameLocalDay(new Date(booking.startsAt), day))
          }
          renderDay={(day) => (
            <DayGrid
              day={day}
              bookings={(bookings ?? []).filter((booking) =>
                isSameLocalDay(new Date(booking.startsAt), day),
              )}
              workSlots={workHours?.effective}
              cancelSet={cancelSet}
              onEmptyTap={setNewStart}
              onBookingTap={setActiveBooking}
              onBookingMove={(booking, start) =>
                update.mutate({ id: booking.id, startsAt: start.toISOString() })
              }
              onBookingResize={(booking, durationMin) =>
                update.mutate({ id: booking.id, durationMin })
              }
            />
          )}
        />
      ) : (
        <div className="flex flex-col gap-3">
          {(bookings ?? []).length === 0 && (
            <EmptyState icon={CalendarDays} text={t('calendar.emptyWeek')} />
          )}
          {weekDays(weekStart).map((day) => {
            const list = (bookings ?? []).filter((booking) =>
              isSameLocalDay(new Date(booking.startsAt), day),
            );
            if (list.length === 0) return null;
            return (
              <section key={day.toISOString()} className="flex flex-col gap-1.5">
                <h2 className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
                  {formatWeekdayDayMonth(day)}
                </h2>
                <div className="overflow-hidden rounded-xl bg-card shadow-sm">
                  {list.map((booking) => (
                    <button
                      key={booking.id}
                      type="button"
                      onClick={() => setActiveBooking(booking)}
                      className="flex min-h-14 w-full items-center gap-3 border-b border-border px-4 py-2 text-left last:border-b-0"
                    >
                      <span className="w-11 shrink-0 text-sm font-extrabold tabular-nums text-tint-tx">
                        {formatTime(new Date(booking.startsAt))}
                      </span>
                      <span
                        className={cn(
                          'h-8 w-0.5 shrink-0 rounded-full',
                          booking.participants.length <= 1 ? 'bg-tint-tx' : 'bg-ok',
                        )}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-bold">
                          {booking.participants.map((participant) => participant.name).join(', ')}
                        </span>
                        {booking.gymName && (
                          <span className="block text-xs text-muted-foreground">
                            {booking.gymName}
                          </span>
                        )}
                      </span>
                      {cancelSet.has(booking.id) && (
                        <span className="shrink-0 rounded-md bg-bad-tint px-2 py-0.5 text-[10px] font-bold text-bad">
                          {t('home.cancelPending')}
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}

      <NewBookingSheet
        key={newStart?.toISOString() ?? 'closed'}
        start={newStart}
        clients={clients ?? []}
        gyms={gyms ?? []}
        defaultDurationMin={settings?.defaultSessionDurationMin ?? 60}
        dayBookings={dayBookings}
        pending={create.isPending}
        onClose={() => setNewStart(null)}
        onSubmit={(clientIds, durationMin, gymId, oneOff) =>
          newStart &&
          create.mutate({
            clientIds,
            startsAt: newStart.toISOString(),
            durationMin,
            gymId,
            oneOff,
          })
        }
      />

      <MatchSheet
        open={matchOpen}
        onClose={() => setMatchOpen(false)}
        clients={clients ?? []}
        defaultDurationMin={settings?.defaultSessionDurationMin ?? 60}
        gymId={gyms?.[0]?.id ?? null}
      />

      <BookingSheet
        booking={
          activeBooking
            ? ((bookings ?? []).find((item) => item.id === activeBooking.id) ?? activeBooking)
            : null
        }
        pending={remove.isPending}
        onClose={() => setActiveBooking(null)}
        onDelete={deleteWithUndo}
      />

      {(draftSummary?.draftCount ?? 0) > 0 && (
        <div className="fixed inset-x-0 bottom-14 z-30 mx-auto max-w-md px-4 pb-2">
          <div className="flex items-center gap-2 rounded-2xl border border-dashed border-tint-tx bg-card p-2.5 shadow-lg">
            <span className="flex-1 pl-1 text-sm font-bold text-tint-tx">
              {t('draft.bar', { count: draftSummary?.draftCount })}
            </span>
            <Button
              size="sm"
              variant="ghost"
              className="rounded-full font-bold text-bad"
              disabled={resetDrafts.isPending}
              onClick={() => resetDrafts.mutate()}
            >
              {t('draft.reset')}
            </Button>
            <Button
              size="sm"
              className="rounded-full font-bold"
              onClick={() => setPreviewOpen(true)}
            >
              {t('draft.confirm')}
            </Button>
          </div>
        </div>
      )}

      <BottomSheet
        open={previewOpen}
        onOpenChange={setPreviewOpen}
        title={t('draft.previewTitle')}
        description={t('draft.previewHint')}
      >
        <div className="flex flex-col gap-3 pb-2">
          <div className="flex max-h-72 flex-col gap-2 overflow-y-auto">
            {(draftPreview ?? []).map((entry) => (
              <div key={entry.clientName} className="rounded-xl bg-surf-2 p-3">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-bold">{entry.clientName}</p>
                  <span className="text-xs text-muted-foreground">
                    {t('draft.sessionsCount', { count: entry.slots.length })}
                  </span>
                </div>
                <div className="flex flex-col gap-0.5 pt-1">
                  {entry.slots.map((slot) => (
                    <p key={slot.startsAt} className="text-xs text-muted-foreground">
                      {formatWeekdayDayMonth(new Date(slot.startsAt))},{' '}
                      {formatTime(new Date(slot.startsAt))}
                      {slot.gymName ? ` · ${slot.gymName}` : ''}
                    </p>
                  ))}
                </div>
              </div>
            ))}
          </div>
          <Button
            className="h-12 rounded-xl font-bold"
            disabled={confirmDrafts.isPending}
            onClick={() => confirmDrafts.mutate()}
          >
            {t('draft.send')}
          </Button>
        </div>
      </BottomSheet>

      <BottomSheet
        open={planResult !== null}
        onOpenChange={(open) => !open && setPlanResult(null)}
        title={t('draft.resultTitle')}
      >
        {planResult && (
          <div className="flex flex-col gap-3 pb-2">
            <p className="text-sm font-bold text-ok">
              {t('draft.placed', { count: planResult.placed })}
            </p>
            {planResult.unplaced.length > 0 && (
              <div className="flex flex-col gap-1.5">
                <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
                  {t('draft.unplacedTitle')}
                </p>
                {planResult.unplaced.map((entry) => (
                  <div
                    key={entry.clientName}
                    className="flex items-center justify-between rounded-lg bg-surf-2 px-3 py-2"
                  >
                    <span className="text-sm font-bold">{entry.clientName}</span>
                    <span className="text-xs text-muted-foreground">
                      {entry.reason === 'partial'
                        ? t('draft.reasonPartial', {
                            planned: entry.planned,
                            needed: entry.needed,
                          })
                        : entry.reason === 'no_availability'
                          ? t('draft.reasonNoAvailability')
                          : entry.reason === 'pack_empty'
                            ? t('draft.reasonPackEmpty')
                            : t('draft.reasonNoOverlap')}
                    </span>
                  </div>
                ))}
              </div>
            )}
            <Button
              className="h-12 rounded-xl font-bold"
              onClick={() => setPlanResult(null)}
            >
              {t('draft.close')}
            </Button>
          </div>
        )}
      </BottomSheet>
    </div>
  );
}
