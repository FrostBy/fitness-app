import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { BookingResponse, WorkSlot } from '@fitness/shared';
import {
  GRID_END_MIN,
  GRID_START_MIN,
  GRID_HEIGHT_PX,
  PX_PER_MIN,
  STEP_MIN,
  dateAtMinutes,
  formatMinutes,
  isSameLocalDay,
  minutesOfDay,
  snapToStep,
  weekdayIndex,
} from '@/lib/time';
import { useNow } from '@/lib/useNow';
import { cn } from '@/lib/utils';

const LONG_PRESS_MS = 220;
const MOUSE_DRAG_THRESHOLD_PX = 5;

interface DragState {
  bookingId: string;
  mode: 'move' | 'resize';
  deltaMin: number;
  lifted: boolean;
}

interface DayGridProps {
  day: Date;
  bookings: BookingResponse[];
  workSlots?: WorkSlot[];
  /** Green shading: the client's recurring availability (booking flow). */
  availabilityOverlay?: WorkSlot[];
  /** Grey "busy" blocks: the client's cross-trainer busy times (booking flow). */
  busyOverlay?: Array<{ startMin: number; endMin: number }>;
  /** Booking ids with a pending cancel request → cancel badge. */
  cancelSet?: Set<string>;
  onEmptyTap?: (start: Date) => void;
  onBookingTap?: (booking: BookingResponse) => void;
  onBookingMove?: (booking: BookingResponse, newStart: Date) => void;
  onBookingResize?: (booking: BookingResponse, newDurationMin: number) => void;
}

function nonWorkIntervals(workSlots: WorkSlot[], weekday: number): Array<[number, number]> {
  const slots = workSlots
    .filter((slot) => slot.weekday === weekday)
    .map((slot) => [Math.max(slot.startMin, GRID_START_MIN), Math.min(slot.endMin, GRID_END_MIN)])
    .filter(([start, end]) => end > start)
    .sort((a, b) => a[0] - b[0]);
  const gaps: Array<[number, number]> = [];
  let cursor = GRID_START_MIN;
  for (const [start, end] of slots) {
    if (start > cursor) gaps.push([cursor, start]);
    cursor = Math.max(cursor, end);
  }
  if (cursor < GRID_END_MIN) gaps.push([cursor, GRID_END_MIN]);
  return gaps;
}

/** Column layout for overlapping bookings: {col, cols} per booking id. */
function computeColumns(bookings: BookingResponse[]): Map<string, { col: number; cols: number }> {
  const items = bookings
    .map((booking) => ({
      id: booking.id,
      start: new Date(booking.startsAt).getTime(),
      end: new Date(booking.endsAt).getTime(),
    }))
    .sort((a, b) => a.start - b.start || a.end - b.end);

  const layout = new Map<string, { col: number; cols: number }>();
  let group: string[] = [];
  let columnsEnd: number[] = []; // last end time per column in the current group
  let groupMaxEnd = -Infinity;

  const closeGroup = () => {
    for (const id of group) {
      const entry = layout.get(id)!;
      entry.cols = columnsEnd.length;
    }
    group = [];
    columnsEnd = [];
    groupMaxEnd = -Infinity;
  };

  for (const item of items) {
    if (item.start >= groupMaxEnd && group.length > 0) closeGroup();
    let col = columnsEnd.findIndex((end) => end <= item.start);
    if (col === -1) {
      col = columnsEnd.length;
      columnsEnd.push(item.end);
    } else {
      columnsEnd[col] = item.end;
    }
    layout.set(item.id, { col, cols: 1 });
    group.push(item.id);
    groupMaxEnd = Math.max(groupMaxEnd, item.end);
  }
  if (group.length > 0) closeGroup();
  return layout;
}

export function DayGrid({
  day,
  bookings,
  workSlots,
  availabilityOverlay,
  busyOverlay,
  cancelSet,
  onEmptyTap,
  onBookingTap,
  onBookingMove,
  onBookingResize,
}: DayGridProps) {
  const { t } = useTranslation();
  const containerRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<DragState | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const gestureRef = useRef<{
    pointerId: number;
    startY: number;
    booking: BookingResponse;
    mode: 'move' | 'resize';
    isTouch: boolean;
    timer: number | null;
    moved: boolean;
    canDrag: boolean;
  } | null>(null);

  const now = useNow();
  const nowDate = new Date(now);
  const isToday = isSameLocalDay(day, nowDate);
  const nowMin = minutesOfDay(nowDate);
  const dayInPast = dateAtMinutes(day, GRID_END_MIN).getTime() < now;

  useEffect(() => {
    // Block page scroll while a block is lifted (touch drag).
    if (!drag?.lifted) return;
    const prevent = (event: TouchEvent) => event.preventDefault();
    document.addEventListener('touchmove', prevent, { passive: false });
    return () => document.removeEventListener('touchmove', prevent);
  }, [drag?.lifted]);

  const setDragBoth = (value: DragState | null) => {
    dragRef.current = value;
    setDrag(value);
  };

  const startGesture = (
    event: React.PointerEvent,
    booking: BookingResponse,
    mode: 'move' | 'resize',
  ) => {
    const startsAt = new Date(booking.startsAt);
    // Past sessions (and grids without a move handler) are tap-only: no drag/resize,
    // but the tap still opens the (read-only) detail sheet.
    const canDrag = !!onBookingMove && startsAt.getTime() >= now;
    event.stopPropagation();
    const isTouch = event.pointerType === 'touch';
    try {
      (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    } catch {
      // capture can fail for synthetic/relinquished pointers — safe to ignore
    }
    const gesture = {
      pointerId: event.pointerId,
      startY: event.clientY,
      booking,
      mode,
      isTouch,
      timer: null as number | null,
      moved: false,
      canDrag,
    };
    gestureRef.current = gesture;
    if (!canDrag) return; // tap-only: onPointerEnd fires onBookingTap
    if (isTouch && mode === 'move') {
      gesture.timer = window.setTimeout(() => {
        gesture.timer = null;
        setDragBoth({ bookingId: booking.id, mode, deltaMin: 0, lifted: true });
      }, LONG_PRESS_MS);
    } else if (mode === 'resize') {
      setDragBoth({ bookingId: booking.id, mode, deltaMin: 0, lifted: true });
    }
  };

  const onPointerMove = (event: React.PointerEvent) => {
    const gesture = gestureRef.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    if (!gesture.canDrag) return; // tap-only booking: ignore movement
    const deltaY = event.clientY - gesture.startY;

    if (!dragRef.current?.lifted) {
      if (gesture.isTouch) {
        // Finger moved before long-press fired → treat as scroll, cancel.
        if (gesture.timer !== null && Math.abs(deltaY) > 8) {
          window.clearTimeout(gesture.timer);
          gestureRef.current = null;
        }
        return;
      }
      if (Math.abs(deltaY) < MOUSE_DRAG_THRESHOLD_PX) return;
      setDragBoth({ bookingId: gesture.booking.id, mode: gesture.mode, deltaMin: 0, lifted: true });
    }

    gesture.moved = true;
    const deltaMin = snapToStep(deltaY / PX_PER_MIN);
    const current = dragRef.current;
    if (current && current.deltaMin !== deltaMin) {
      setDragBoth({ ...current, deltaMin });
    }
  };

  const onPointerEnd = (event: React.PointerEvent) => {
    const gesture = gestureRef.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    if (gesture.timer !== null) window.clearTimeout(gesture.timer);
    const current = dragRef.current;
    gestureRef.current = null;

    if (!current?.lifted) {
      setDragBoth(null);
      onBookingTap?.(gesture.booking);
      return;
    }
    setDragBoth(null);

    const booking = gesture.booking;
    const startMin = minutesOfDay(new Date(booking.startsAt));
    const durationMin = Math.round(
      (new Date(booking.endsAt).getTime() - new Date(booking.startsAt).getTime()) / 60_000,
    );

    if (current.mode === 'move') {
      if (current.deltaMin === 0) {
        if (!gesture.moved) onBookingTap?.(booking);
        return;
      }
      const newStart = Math.min(
        Math.max(startMin + current.deltaMin, GRID_START_MIN),
        GRID_END_MIN - durationMin,
      );
      onBookingMove?.(booking, dateAtMinutes(day, newStart));
    } else {
      const newDuration = Math.min(
        Math.max(durationMin + current.deltaMin, STEP_MIN),
        GRID_END_MIN - startMin,
      );
      if (newDuration !== durationMin) onBookingResize?.(booking, newDuration);
    }
  };

  const handleEmptyClick = (event: React.MouseEvent) => {
    if (!onEmptyTap || !containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const minutes =
      GRID_START_MIN + Math.floor((event.clientY - rect.top) / PX_PER_MIN / STEP_MIN) * STEP_MIN;
    const start = dateAtMinutes(day, minutes);
    if (start.getTime() < now) return;
    onEmptyTap(start);
  };

  const hours = [];
  for (let min = GRID_START_MIN; min <= GRID_END_MIN; min += 60) hours.push(min);
  const gaps = workSlots ? nonWorkIntervals(workSlots, weekdayIndex(day)) : [];
  const columns = computeColumns(bookings);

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
        ref={containerRef}
        className={cn(
          'relative flex-1 overflow-hidden rounded-xl bg-background',
          dayInPast && 'opacity-70',
        )}
        style={{ height: GRID_HEIGHT_PX }}
        onClick={handleEmptyClick}
      >
        {/* Client availability shading (booking flow) */}
        {availabilityOverlay
          ?.filter((slot) => slot.weekday === weekdayIndex(day))
          .map((slot, index) => (
            <div
              key={`avail-${index}`}
              className="pointer-events-none absolute inset-x-0 bg-ok-tint"
              style={{
                top: (Math.max(slot.startMin, GRID_START_MIN) - GRID_START_MIN) * PX_PER_MIN,
                height:
                  (Math.min(slot.endMin, GRID_END_MIN) - Math.max(slot.startMin, GRID_START_MIN)) *
                  PX_PER_MIN,
              }}
            />
          ))}

        {/* Client cross-trainer busy blocks (booking flow) */}
        {busyOverlay?.map((block, index) => (
          <div
            key={`busy-${index}`}
            className="pointer-events-none absolute inset-x-1 z-[5] flex items-center rounded-md bg-surf-2 px-2 text-[10px] font-bold text-muted-foreground opacity-90"
            style={{
              top: (Math.max(block.startMin, GRID_START_MIN) - GRID_START_MIN) * PX_PER_MIN,
              height:
                (Math.min(block.endMin, GRID_END_MIN) - Math.max(block.startMin, GRID_START_MIN)) *
                PX_PER_MIN,
              backgroundImage:
                'repeating-linear-gradient(-45deg, var(--surf2), var(--surf2) 6px, var(--line) 6px, var(--line) 12px)',
            }}
          >
            {t('calendar.busy')}
          </div>
        ))}

        {hours.map((min) => (
          <div
            key={min}
            className="absolute inset-x-0 border-t border-border"
            style={{ top: (min - GRID_START_MIN) * PX_PER_MIN }}
          />
        ))}

        {gaps.map(([start, end]) => (
          <div
            key={`${start}-${end}`}
            className="pointer-events-none absolute inset-x-0 opacity-60"
            style={{
              top: (start - GRID_START_MIN) * PX_PER_MIN,
              height: (end - start) * PX_PER_MIN,
              backgroundImage:
                'repeating-linear-gradient(-45deg, transparent, transparent 6px, var(--surf2) 6px, var(--surf2) 12px)',
            }}
          />
        ))}

        {isToday && nowMin > GRID_START_MIN && (
          <div
            className="pointer-events-none absolute inset-x-0 top-0 z-[1] bg-surf-2/50"
            style={{ height: (Math.min(nowMin, GRID_END_MIN) - GRID_START_MIN) * PX_PER_MIN }}
          />
        )}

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
          const dragging = drag?.bookingId === booking.id ? drag : null;
          const top =
            (startMin - GRID_START_MIN + (dragging?.mode === 'move' ? dragging.deltaMin : 0)) *
            PX_PER_MIN;
          const height =
            Math.max(
              durationMin + (dragging?.mode === 'resize' ? dragging.deltaMin : 0),
              STEP_MIN,
            ) * PX_PER_MIN;
          const past = startsAt.getTime() < now;
          const names = booking.participants.map((participant) => participant.name).join(', ');
          const flagged = booking.outOfWork || booking.conflict;
          const { col, cols } = columns.get(booking.id) ?? { col: 0, cols: 1 };
          // While lifted, the block spans full width; otherwise it sits in its column.
          const columnStyle = dragging?.lifted
            ? { left: '4px', right: '4px' }
            : {
                left: `calc(${(col / cols) * 100}% + 2px)`,
                width: `calc(${100 / cols}% - 4px)`,
              };

          return (
            <div
              key={booking.id}
              className={cn(
                'absolute z-10 touch-pan-y select-none overflow-hidden rounded-lg border py-1.5 pl-3 pr-2.5',
                booking.draft ? 'border-dashed bg-tint' : 'bg-card',
                flagged || cancelSet?.has(booking.id)
                  ? 'border-bad'
                  : booking.draft
                    ? 'border-tint-tx'
                    : booking.outsideAvailability
                      ? 'border-warn'
                      : 'border-border',
                past && 'opacity-60',
                dragging?.lifted && 'z-30 shadow-lg ring-2 ring-primary',
              )}
              style={{ top, height, ...columnStyle }}
              onClick={(event) => event.stopPropagation()}
              onPointerDown={(event) => {
                event.stopPropagation(); // don't let the week-grid day-swipe start on a block
                startGesture(event, booking, 'move');
              }}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerEnd}
              onPointerCancel={onPointerEnd}
            >
              <span
                className={cn(
                  'pointer-events-none absolute inset-y-1 left-0 w-[3px] rounded-full',
                  booking.participants.length <= 1 ? 'bg-tint-tx' : 'bg-ok',
                )}
              />
              <p className="truncate text-xs font-bold text-foreground">
                {names}
                {booking.oneOff && (
                  <span className="ml-1 rounded bg-surf px-1 py-0.5 text-[9px] font-bold text-muted-foreground">
                    {t('booking.oneOffBadge')}
                  </span>
                )}
                {cancelSet?.has(booking.id) && (
                  <span className="ml-1 rounded bg-bad-tint px-1 py-0.5 text-[9px] font-bold text-bad">
                    {t('home.cancelPending')}
                  </span>
                )}
                {booking.outOfWork && (
                  <span className="ml-1 rounded bg-bad px-1 py-0.5 text-[9px] font-bold text-white">
                    {t('calendar.outOfHours')}
                  </span>
                )}
                {booking.outsideAvailability &&
                  !booking.outOfWork &&
                  !cancelSet?.has(booking.id) && (
                    <span className="ml-1 rounded bg-warn-tint px-1 py-0.5 text-[9px] font-bold text-warn">
                      {t('clientCal.outsideSlot')}
                    </span>
                  )}
              </p>
              <p className="text-[10px] font-semibold tabular-nums text-muted-foreground">
                {formatMinutes(startMin + (dragging?.mode === 'move' ? dragging.deltaMin : 0))}–
                {formatMinutes(
                  startMin +
                    (dragging?.mode === 'move' ? dragging.deltaMin : 0) +
                    durationMin +
                    (dragging?.mode === 'resize' ? dragging.deltaMin : 0),
                )}
                {booking.gymName ? ` · ${booking.gymName}` : ''}
              </p>
              {!past && onBookingResize && (
                <div
                  className="absolute inset-x-0 bottom-0 flex h-4 touch-none items-end justify-center pb-0.5"
                  onPointerDown={(event) => {
                    event.stopPropagation();
                    startGesture(event, booking, 'resize');
                  }}
                  onPointerMove={onPointerMove}
                  onPointerUp={onPointerEnd}
                  onPointerCancel={onPointerEnd}
                >
                  <span className="h-1 w-8 rounded-full bg-tint-tx/40" />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
