import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { addDays, isToday } from 'date-fns';
import type { AvailabilityImpactResponse, DroppedBooking, WorkHoursResponse, WorkSlot } from '@fitness/shared';
import { api } from '@/lib/api';
import { BottomSheet } from '@/components/BottomSheet';
import { Button } from '@/components/ui/button';
import { WeekStrip } from '@/components/calendar/WeekStrip';
import { WeekScrollGrid } from '@/components/calendar/WeekScrollGrid';
import { WorkDayGrid } from '@/components/calendar/WorkDayGrid';
import { WorkSlotSheet, type EditingSlot } from '@/components/schedule/WorkSlotSheet';
import {
  GRID_END_MIN,
  GRID_START_MIN,
  STEP_MIN,
  clampToWeek,
  formatDuration,
  formatMinutes,
  formatWeekday,
  formatWeekdayDayMonth,
  formatWeekTitle,
  isoDateOf,
  mergeRuns,
  minutesOfDay,
  slotsFromApi,
  slotsToApi,
  weekDays,
  weekStartOf,
  weekdayIndex,
} from '@/lib/time';
import { cn } from '@/lib/utils';

type Scope = 'template' | 'week';
type ViewMode = 'grid' | 'list';
type Run = [number, number];

const cap = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);

/**
 * The single recurring-hours engine: tap-to-add / drag / resize on the shared calendar grid,
 * with a "Шаблон" (recurring) and "Эта неделя" (per-week override) scope. Backs both the trainer's
 * work hours and the client's availability — data source is injected via props.
 */
export function HoursEditor({
  baseKey,
  fetchWeek,
  save,
  resetWeek,
  hint,
  confirm = false,
  tourWindow,
}: {
  baseKey: unknown[];
  fetchWeek: (weekStartIso: string) => Promise<WorkHoursResponse>;
  save: (scope: 'template' | string, slots: WorkSlot[]) => Promise<void>;
  resetWeek: (weekStartIso: string) => Promise<void>;
  hint?: string;
  /**
   * Client-availability mode: edits stay local until «Готово»; narrowing that
   * drops upcoming sessions shows a confirmation sheet before saving.
   */
  confirm?: boolean;
  /** Onboarding only: the band the tour highlights inside the day grid. */
  tourWindow?: [number, number];
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [weekStart, setWeekStart] = useState(() => weekStartOf(new Date()));
  const [selectedDay, setSelectedDay] = useState(() => new Date());
  const [scope, setScope] = useState<Scope>('template');
  const [view, setView] = useState<ViewMode>('grid');
  const [editing, setEditing] = useState<EditingSlot | null>(null);
  const [draft, setDraft] = useState<WorkSlot[] | null>(null);
  const [dropped, setDropped] = useState<DroppedBooking[] | null>(null);
  const dirty = confirm && draft !== null;

  const templateMode = scope === 'template';
  const weekStartIso = isoDateOf(weekStart);
  const invalidate = () => void queryClient.invalidateQueries({ queryKey: baseKey });

  // The API speaks UTC slots; the whole editor works in local wall-clock.
  const { data } = useQuery({
    queryKey: [...baseKey, weekStartIso],
    queryFn: async () => {
      const response = await fetchWeek(weekStartIso);
      return {
        template: slotsFromApi(response.template),
        override: response.override ? slotsFromApi(response.override) : null,
        effective: slotsFromApi(response.effective),
      } satisfies WorkHoursResponse;
    },
  });

  const savedSlots: WorkSlot[] = templateMode
    ? (data?.template ?? [])
    : (data?.override ?? data?.template ?? []);
  const activeSlots: WorkSlot[] = dirty ? (draft ?? []) : savedSlots;

  const saveMut = useMutation({
    mutationFn: (slots: WorkSlot[]) => save(templateMode ? 'template' : weekStartIso, slotsToApi(slots)),
    onSuccess: () => {
      setDraft(null);
      setDropped(null);
      invalidate();
    },
    onError: () => toast.error(t('common.error')),
  });

  // «Готово» in confirm mode: dry-run first; a narrowing that drops sessions
  // must be confirmed by the client before it is applied (prototype availwarn).
  const impactMut = useMutation({
    mutationFn: (slots: WorkSlot[]) =>
      api<AvailabilityImpactResponse>('/me/availability/impact', {
        method: 'POST',
        body: { scope: templateMode ? 'template' : weekStartIso, slots: slotsToApi(slots) },
      }),
    onSuccess: (impact) => {
      if (!draft) return;
      if (impact.dropped.length > 0) setDropped(impact.dropped);
      else saveMut.mutate(draft);
    },
    onError: () => toast.error(t('common.error')),
  });
  const resetMut = useMutation({
    mutationFn: () => resetWeek(weekStartIso),
    onSuccess: () => {
      invalidate();
      toast.success(t('work.saved'));
    },
    onError: () => toast.error(t('common.error')),
  });

  const slotsFor = (weekday: number): Run[] =>
    activeSlots
      .filter((slot) => slot.weekday === weekday)
      .map((slot) => [slot.startMin, slot.endMin] as Run)
      .sort((a, b) => a[0] - b[0]);

  const commit = (weekday: number, dayRuns: Run[]) => {
    const otherDays = activeSlots.filter((slot) => slot.weekday !== weekday);
    const updated = dayRuns.map(
      ([startMin, endMin]) => ({ weekday, startMin, endMin }) satisfies WorkSlot,
    );
    const next = [...otherDays, ...updated];
    if (confirm) setDraft(next);
    else saveMut.mutate(next);
  };
  const addBlock = (weekday: number, start: number) =>
    commit(weekday, mergeRuns([...slotsFor(weekday), [start, Math.min(GRID_END_MIN, start + 60)]]));
  const removeBlock = (weekday: number, index: number) =>
    commit(weekday, slotsFor(weekday).filter((_, i) => i !== index));
  const resizeBlock = (weekday: number, index: number, end: number) =>
    commit(weekday, mergeRuns(slotsFor(weekday).map((run, i) => (i === index ? [run[0], end] : run))));
  const moveBlock = (weekday: number, index: number, start: number) => {
    const runs = slotsFor(weekday);
    const run = runs[index];
    if (!run) return;
    const dur = run[1] - run[0];
    commit(weekday, mergeRuns(runs.map((r, i) => (i === index ? [start, start + dur] : r))));
  };

  const openEdit = (weekday: number, index: number) => {
    const run = slotsFor(weekday)[index];
    if (!run) return;
    setEditing({ weekday, index, start: run[0], end: run[1] });
  };
  const adjustStart = (delta: number) =>
    setEditing((e) =>
      e ? { ...e, start: Math.max(GRID_START_MIN, Math.min(e.end - STEP_MIN, e.start + delta)) } : e,
    );
  const adjustEnd = (delta: number) =>
    setEditing((e) =>
      e ? { ...e, end: Math.max(e.start + STEP_MIN, Math.min(GRID_END_MIN, e.end + delta)) } : e,
    );
  const saveEdit = () => {
    if (!editing) return;
    commit(
      editing.weekday,
      mergeRuns(
        slotsFor(editing.weekday).map((run, i) =>
          i === editing.index ? [editing.start, editing.end] : run,
        ),
      ),
    );
    setEditing(null);
    toast.success(t('work.slotSaved'));
  };
  const removeEdit = () => {
    if (!editing) return;
    removeBlock(editing.weekday, editing.index);
    setEditing(null);
    toast.success(t('work.slotRemoved'));
  };

  const editDate = editing ? weekDays(weekStart)[editing.weekday] : null;
  const editLabel = editDate
    ? cap(templateMode ? formatWeekday(editDate) : formatWeekdayDayMonth(editDate))
    : '';

  const density: Record<string, number> = {};
  for (const day of weekDays(weekStart)) {
    density[isoDateOf(day)] = slotsFor(weekdayIndex(day)).length > 0 ? 1 : 0;
  }

  return (
    <div className="flex flex-col gap-3">
      {hint && <p className="text-[11.5px] text-muted-foreground">{hint}</p>}

      <div className="flex items-center gap-2">
        <span className="flex-1 text-2xl font-extrabold capitalize tracking-tight">
          {formatWeekTitle(weekStart)}
        </span>
        <div className="flex gap-1 rounded-[10px] bg-surf-2 p-[3px]">
          {(['grid', 'list'] as ViewMode[]).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => setView(mode)}
              className={cn(
                'h-[30px] rounded-lg px-3 text-[11.5px] font-extrabold transition-colors',
                view === mode ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground',
              )}
            >
              {t(`calendar.${mode}`)}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <div className="grid grid-cols-2 gap-1 rounded-xl bg-surf-2 p-[3px]">
          {(['template', 'week'] as Scope[]).map((option) => (
            <button
              key={option}
              type="button"
              disabled={dirty}
              onClick={() => setScope(option)}
              className={cn(
                'min-h-9 rounded-lg text-[12.5px] font-extrabold transition-colors',
                scope === option ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground',
                dirty && scope !== option && 'opacity-40',
              )}
            >
              {t(option === 'template' ? 'work.scopeTemplate' : 'work.scopeWeek')}
            </button>
          ))}
        </div>
        {dirty && (
          <div className="flex items-center gap-2 rounded-xl border border-tint-tx/40 bg-tint px-3 py-2">
            <span className="flex-1 text-[11.5px] font-bold text-tint-tx">
              {t('clientCal.unsaved')}
            </span>
            <Button
              variant="outline"
              size="sm"
              className="h-[30px] shrink-0 rounded-lg font-extrabold text-muted-foreground"
              onClick={() => setDraft(null)}
            >
              {t('clientCal.discard')}
            </Button>
            <Button
              size="sm"
              className="h-[30px] shrink-0 rounded-lg font-extrabold"
              disabled={impactMut.isPending || saveMut.isPending}
              onClick={() => draft && impactMut.mutate(draft)}
            >
              {t('clientCal.done')}
            </Button>
          </div>
        )}
        {!templateMode && data?.override && !dirty && (
          <div className="flex items-center gap-2 rounded-xl bg-tint px-3 py-2">
            <span className="flex-1 text-[11.5px] font-bold text-tint-tx">{t('work.resetBanner')}</span>
            <Button
              variant="outline"
              size="sm"
              className="h-[30px] shrink-0 rounded-lg font-extrabold text-muted-foreground"
              disabled={resetMut.isPending}
              onClick={() => resetMut.mutate()}
            >
              {t('work.resetWeek')}
            </Button>
          </div>
        )}
      </div>

      <WeekStrip
        weekStart={weekStart}
        selectedDay={selectedDay}
        onSelectDay={setSelectedDay}
        onWeekChange={(next) => {
          if (templateMode || dirty) return;
          const back = next.getTime() < weekStart.getTime();
          setWeekStart(next);
          setSelectedDay(back ? addDays(next, 6) : next);
        }}
        density={density}
        weekLocked={templateMode}
        hideDates={templateMode}
        mutedActive={templateMode}
      />

      {view === 'grid' ? (
        <WeekScrollGrid
          weekStart={weekStart}
          selectedDay={selectedDay}
          onSelectDay={setSelectedDay}
          onDaySwipe={(delta) => {
            if (templateMode || dirty) {
              setSelectedDay((prev) => clampToWeek(addDays(prev, delta), weekStart));
              return;
            }
            const newDay = addDays(selectedDay, delta);
            setWeekStart(weekStartOf(newDay));
            setSelectedDay(newDay);
          }}
          emptyHint={t('work.emptyGridHint')}
          dayEmpty={(day) => slotsFor(weekdayIndex(day)).length === 0}
          dayHeaderText={templateMode ? formatWeekday : formatWeekdayDayMonth}
          dayHeaderToday={templateMode ? () => false : isToday}
          renderDay={(day) => {
            const wd = weekdayIndex(day);
            return (
              <WorkDayGrid
                day={day}
                showNow={!templateMode}
                tourWindow={tourWindow}
                slots={slotsFor(wd)}
                onAdd={(start) => addBlock(wd, start)}
                onEdit={(index) => openEdit(wd, index)}
                onMove={(index, start) => moveBlock(wd, index, start)}
                onResize={(index, end) => resizeBlock(wd, index, end)}
              />
            );
          }}
        />
      ) : (
        <div className="flex flex-col gap-3">
          {weekDays(weekStart).map((day) => {
            const wd = weekdayIndex(day);
            const ranges = slotsFor(wd);
            const today = !templateMode && isToday(day);
            return (
              <section key={day.toISOString()} className="flex flex-col gap-1.5">
                <h2
                  className={cn(
                    'text-xs font-extrabold uppercase tracking-wide',
                    today ? 'text-tint-tx' : 'text-muted-foreground',
                  )}
                >
                  {templateMode ? formatWeekday(day) : formatWeekdayDayMonth(day)}
                  {today ? ` · ${t('calendar.todayMark')}` : ''}
                </h2>
                {ranges.length === 0 ? (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedDay(day);
                      setView('grid');
                    }}
                    className="rounded-xl border border-border bg-card px-4 py-3 text-left text-sm font-semibold text-muted-foreground"
                  >
                    {t('work.agendaEmpty')}
                  </button>
                ) : (
                  <div className="flex flex-col gap-1.5">
                    {ranges.map(([start, end], index) => (
                      <button
                        key={index}
                        type="button"
                        onClick={() => openEdit(wd, index)}
                        className="flex items-center gap-3 rounded-xl border border-border bg-card px-3 py-3 text-left"
                      >
                        <span className="h-8 w-0.5 shrink-0 self-stretch rounded-full bg-tint-tx" />
                        <span className="text-sm font-extrabold tabular-nums text-tint-tx">
                          {formatMinutes(start)} – {formatMinutes(end)}
                        </span>
                        <span className="flex-1" />
                        <span className="text-[11.5px] font-bold text-muted-foreground">
                          {t('work.hoursShort', { value: formatDuration(start, end) })}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}

      <WorkSlotSheet
        editing={editing}
        dayLabel={editLabel}
        onAdjustStart={adjustStart}
        onAdjustEnd={adjustEnd}
        onSave={saveEdit}
        onRemove={removeEdit}
        onClose={() => setEditing(null)}
      />

      {/* Prototype availwarn: confirm a narrowing that drops upcoming sessions. */}
      <BottomSheet
        open={dropped !== null}
        onOpenChange={(open) => !open && setDropped(null)}
        title={t('clientCal.availWarnTitle')}
      >
        <div className="flex flex-col gap-3 pb-2">
          <p className="text-sm leading-relaxed text-muted-foreground">
            {t('clientCal.availWarnBody', { count: dropped?.length ?? 0 })}
          </p>
          <div className="flex max-h-56 flex-col gap-1.5 overflow-y-auto">
            {(dropped ?? []).map((row) => (
              <div
                key={row.bookingId}
                className="flex items-center gap-3 rounded-xl border border-bad bg-bad-tint px-3 py-2.5"
              >
                <span className="h-8 w-0.5 shrink-0 rounded-full bg-bad" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-extrabold">
                    {formatWeekdayDayMonth(new Date(row.startsAt))},{' '}
                    {formatMinutes(minutesOfDay(new Date(row.startsAt)))}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">{row.trainerName}</p>
                </div>
              </div>
            ))}
          </div>
          <div className="flex gap-2">
            <Button
              variant="outline"
              className="h-12 flex-1 rounded-xl font-bold"
              onClick={() => setDropped(null)}
            >
              {t('clientCal.availWarnBack')}
            </Button>
            <Button
              className="h-12 flex-[1.4] rounded-xl font-bold"
              disabled={saveMut.isPending}
              onClick={() => draft && saveMut.mutate(draft)}
            >
              {t('clientCal.availWarnApply')}
            </Button>
          </div>
        </div>
      </BottomSheet>
    </div>
  );
}
