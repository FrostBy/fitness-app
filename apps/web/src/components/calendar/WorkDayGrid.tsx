import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { isToday } from 'date-fns';
import {
  GRID_END_MIN,
  GRID_HEIGHT_PX,
  GRID_START_MIN,
  PX_PER_MIN,
  STEP_MIN,
  formatMinutes,
  minutesOfDay,
} from '@/lib/time';
import { useNow } from '@/lib/useNow';

interface WorkDayGridProps {
  day: Date;
  /** Show grey-past + now-line (only in the "this week" scope on today). */
  showNow?: boolean;
  /** Work-hour runs for the day, [startMin, endMin]. */
  slots: Array<[number, number]>;
  /** Tap empty grid → add a 1-hour block starting at (snapped) startMin. */
  onAdd: (startMin: number) => void;
  /** Tap a block → open the edit sheet. */
  onEdit: (index: number) => void;
  /** Drag the block body → shift the whole run to a new start (keeps duration). */
  onMove: (index: number, startMin: number) => void;
  /** Drag the bottom edge → stretch the run to a new end. */
  onResize: (index: number, endMin: number) => void;
  /**
   * Onboarding only: [startMin, endMin] of the band the tour points at. The grid
   * has no per-slot DOM (the minute is derived from the tap's Y), so without this
   * there is simply nothing for the tour to highlight.
   */
  tourWindow?: [number, number];
}

interface DragState {
  index: number;
  mode: 'move' | 'resize';
  startY: number;
  startMin: number;
  endMin: number;
  pointerId: number;
  moved: boolean;
}

/**
 * Trainer work-hours on the calendar day-grid (prototype `wCalDays`/`wSlotDown`): tap
 * empty = add an hour, tap a block = edit sheet, drag body = move, drag bottom edge = stretch.
 */
export function WorkDayGrid({
  day,
  showNow = false,
  slots,
  onAdd,
  onEdit,
  onMove,
  onResize,
  tourWindow,
}: WorkDayGridProps) {
  const { t } = useTranslation();
  const now = useNow();
  const today = showNow && isToday(day);
  const nowMin = minutesOfDay(new Date(now));
  const containerRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const didDragRef = useRef(false);
  const [drag, setDrag] = useState<{ index: number; mode: 'move' | 'resize'; deltaMin: number } | null>(
    null,
  );

  const minuteAt = (clientY: number): number => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return GRID_START_MIN;
    const raw = GRID_START_MIN + (clientY - rect.top) / PX_PER_MIN;
    return Math.round(raw / STEP_MIN) * STEP_MIN;
  };

  const handleEmptyTap = (event: React.MouseEvent) => {
    if (didDragRef.current) return;
    const start = Math.max(GRID_START_MIN, Math.min(GRID_END_MIN - 60, minuteAt(event.clientY)));
    onAdd(start);
  };

  const startDrag = (event: React.PointerEvent, index: number, start: number, end: number) => {
    event.stopPropagation();
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const mode: 'move' | 'resize' = event.clientY > rect.bottom - 16 ? 'resize' : 'move';
    try {
      (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    } catch {
      // capture can fail for synthetic/relinquished pointers — safe to ignore
    }
    dragRef.current = {
      index,
      mode,
      startY: event.clientY,
      startMin: start,
      endMin: end,
      pointerId: event.pointerId,
      moved: false,
    };
    setDrag({ index, mode, deltaMin: 0 });
  };
  const onDragMove = (event: React.PointerEvent) => {
    const state = dragRef.current;
    if (!state || state.pointerId !== event.pointerId) return;
    if (Math.abs(event.clientY - state.startY) > 4) state.moved = true;
    const deltaMin = Math.round((event.clientY - state.startY) / PX_PER_MIN / STEP_MIN) * STEP_MIN;
    setDrag({ index: state.index, mode: state.mode, deltaMin });
  };
  const onDragEnd = (event: React.PointerEvent) => {
    const state = dragRef.current;
    dragRef.current = null;
    setDrag(null);
    if (!state) return;
    const deltaMin = Math.round((event.clientY - state.startY) / PX_PER_MIN / STEP_MIN) * STEP_MIN;
    if (state.mode === 'resize') {
      const newEnd = Math.max(state.startMin + STEP_MIN, Math.min(GRID_END_MIN, state.endMin + deltaMin));
      if (newEnd !== state.endMin) onResize(state.index, newEnd);
    } else {
      const dur = state.endMin - state.startMin;
      const newStart = Math.max(GRID_START_MIN, Math.min(GRID_END_MIN - dur, state.startMin + deltaMin));
      if (newStart !== state.startMin) onMove(state.index, newStart);
    }
    if (state.moved) {
      didDragRef.current = true;
      window.setTimeout(() => {
        didDragRef.current = false;
      }, 80);
    }
  };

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
        ref={containerRef}
        data-tour="work-grid"
        className="relative flex-1 overflow-hidden rounded-xl bg-card"
        style={{ height: GRID_HEIGHT_PX }}
        onClick={handleEmptyTap}
      >
        {tourWindow && (
          // Taps must still reach the grid underneath — this is a hint, not a control.
          <div
            data-tour="avail-window"
            className="pointer-events-none absolute inset-x-1 z-[2] rounded-lg border-2 border-dashed border-tint-tx/70 bg-tint/30"
            style={{
              top: (tourWindow[0] - GRID_START_MIN) * PX_PER_MIN,
              height: (tourWindow[1] - tourWindow[0]) * PX_PER_MIN,
            }}
          />
        )}
        {hours.map((min) => (
          <div
            key={min}
            className="pointer-events-none absolute inset-x-0 border-t border-border"
            style={{ top: (min - GRID_START_MIN) * PX_PER_MIN }}
          />
        ))}

        {today && nowMin > GRID_START_MIN && (
          <div
            className="pointer-events-none absolute inset-x-0 top-0 z-[1] bg-surf-2/50"
            style={{ height: (Math.min(nowMin, GRID_END_MIN) - GRID_START_MIN) * PX_PER_MIN }}
          />
        )}
        {today && nowMin >= GRID_START_MIN && nowMin <= GRID_END_MIN && (
          <div
            className="pointer-events-none absolute inset-x-0 z-20"
            style={{ top: (nowMin - GRID_START_MIN) * PX_PER_MIN }}
          >
            <div className="relative border-t-2 border-bad">
              <span className="absolute -left-0.5 -top-[5px] size-2 rounded-full bg-bad" />
            </div>
          </div>
        )}

        {slots.map(([start, end], index) => {
          const dragging = drag?.index === index ? drag : null;
          let shownStart = start;
          let shownEnd = end;
          if (dragging?.mode === 'resize') {
            shownEnd = Math.max(start + STEP_MIN, Math.min(GRID_END_MIN, end + dragging.deltaMin));
          } else if (dragging?.mode === 'move') {
            const dur = end - start;
            shownStart = Math.max(GRID_START_MIN, Math.min(GRID_END_MIN - dur, start + dragging.deltaMin));
            shownEnd = shownStart + dur;
          }
          const top = (shownStart - GRID_START_MIN) * PX_PER_MIN;
          const height = (shownEnd - shownStart) * PX_PER_MIN;
          return (
            <div
              key={index}
              className="absolute inset-x-1 flex touch-none select-none flex-col justify-center overflow-hidden rounded-lg border-[1.5px] border-tint-tx bg-tint px-2.5"
              style={{ top, height }}
              onClick={(event) => {
                event.stopPropagation();
                if (didDragRef.current) return;
                onEdit(index);
              }}
              onPointerDown={(event) => startDrag(event, index, start, end)}
              onPointerMove={onDragMove}
              onPointerUp={onDragEnd}
              onPointerCancel={onDragEnd}
            >
              <p className="text-xs font-bold text-tint-tx">
                {formatMinutes(shownStart)}–{formatMinutes(shownEnd)}
              </p>
              {height > 44 && <p className="text-[10px] text-tint-tx/70">{t('work.blockHint')}</p>}
              <div className="absolute inset-x-0 bottom-0 flex h-4 items-end justify-center pb-0.5">
                <span className="h-1 w-8 rounded-full bg-tint-tx" />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
