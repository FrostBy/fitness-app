import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { addDays, isToday } from 'date-fns';
import {
  GRID_HEIGHT_PX,
  GRID_START_MIN,
  PX_PER_MIN,
  formatWeekdayDayMonth,
  isSameLocalDay,
  minutesOfDay,
  weekDays,
} from '@/lib/time';
import { useNow } from '@/lib/useNow';
import { cn } from '@/lib/utils';

const HEADER_PX = 32;
const PAD_TOP = 12; // clears the first hour label from under the sticky header
const PAD_BOTTOM = 16; // separates one day's grid from the next day's header
const SECTION_PX = HEADER_PX + PAD_TOP + GRID_HEIGHT_PX + PAD_BOTTOM;

interface DayColumnProps {
  day: Date;
  /** false for slide buffers, where the header floats with the buffer rather than sticking. */
  sticky?: boolean;
  empty: boolean;
  emptyHint?: string;
  headerText: string;
  today: boolean;
  renderDay: (day: Date) => ReactNode;
}

function DayColumn({ day, sticky = true, empty, emptyHint, headerText, today, renderDay }: DayColumnProps) {
  const { t } = useTranslation();
  return (
    <div>
      <div
        className={cn(
          'z-20 flex h-8 items-center gap-2 border-b border-border bg-background px-1',
          sticky && 'sticky top-0',
        )}
      >
        <span
          className={cn(
            'text-[11px] font-bold uppercase tracking-wide',
            today ? 'text-tint-tx' : 'text-muted-foreground',
          )}
        >
          {headerText}
          {today ? ` · ${t('calendar.todayMark')}` : ''}
        </span>
        {empty && emptyHint && (
          <span className="text-[10px] font-semibold text-muted-foreground">{emptyHint}</span>
        )}
      </div>
      <div className="pt-3 pb-4">{renderDay(day)}</div>
    </div>
  );
}

interface WeekScrollGridProps {
  weekStart: Date;
  selectedDay: Date;
  /** Fired when vertical scroll brings a different day to the top (syncs the strip). */
  onSelectDay: (day: Date) => void;
  /** Horizontal swipe on the grid body: +1 = next day, -1 = previous day. */
  onDaySwipe: (delta: 1 | -1) => void;
  /** Renders the per-day body (DayGrid for bookings, WorkDayGrid for work hours, …). */
  renderDay: (day: Date) => ReactNode;
  /** Whether a day has no content (shows the emptyHint in its sticky header). */
  dayEmpty?: (day: Date) => boolean;
  emptyHint?: string;
  /** Sticky-header label for a day (default: weekday + day + month). */
  dayHeaderText?: (day: Date) => string;
  /** Whether a day is "today" for header highlighting (default: isToday). */
  dayHeaderToday?: (day: Date) => boolean;
}

/**
 * Prototype-faithful week grid (AquaFit.html `calDays`/`dsw`/buffers): all 7 days
 * stacked in one vertical scroll with sticky headers; scroll syncs the strip; a
 * horizontal swipe slides the day (live translateX + adjacent-day buffers) to the
 * next/previous day, crossing the week boundary. The per-day body is delegated via
 * `renderDay`, so the same engine backs both the calendar and the work-hours screen.
 */
export function WeekScrollGrid({
  weekStart,
  selectedDay,
  onSelectDay,
  onDaySwipe,
  renderDay,
  dayEmpty,
  emptyHint,
  dayHeaderText = formatWeekdayDayMonth,
  dayHeaderToday = isToday,
}: WeekScrollGridProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const progRef = useRef(false); // ignore scroll events during programmatic scroll
  const mountedRef = useRef(false);
  const instantRef = useRef(false); // next scroll-to-day should be instant (after a day-swipe)
  const dragRef = useRef<{ x: number; y: number; mode: 'h' | 'v' | null; w: number } | null>(null);
  const [slideX, setSlideX] = useState(0);
  const [sliding, setSliding] = useState(false);
  const [bufTop, setBufTop] = useState(0); // buffer aligns to the current scroll position
  const now = useNow();
  const days = weekDays(weekStart);
  const selectedIdx = Math.max(
    0,
    days.findIndex((day) => isSameLocalDay(day, selectedDay)),
  );
  const isEmpty = (day: Date) => (dayEmpty ? dayEmpty(day) : false);

  // Scroll to the selected day when it changes via the strip / week change / day-swipe.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const instant = instantRef.current;
    instantRef.current = false;
    const currentIdx = Math.floor((el.scrollTop + 300) / SECTION_PX);
    if (currentIdx === selectedIdx && mountedRef.current && !instant) return;
    const target = days[selectedIdx];
    const base = HEADER_PX + PAD_TOP;
    const offset =
      target && isToday(target)
        ? base + Math.max(0, (minutesOfDay(new Date(now)) - GRID_START_MIN) * PX_PER_MIN - 160)
        : base;
    progRef.current = true;
    el.scrollTo({
      top: selectedIdx * SECTION_PX + offset,
      behavior: mountedRef.current && !instant ? 'smooth' : 'auto',
    });
    mountedRef.current = true;
    const timer = window.setTimeout(() => {
      progRef.current = false;
    }, 600);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedIdx, weekStart]);

  const handleScroll = () => {
    if (progRef.current) return;
    const el = scrollRef.current;
    if (!el) return;
    const idx = Math.min(6, Math.max(0, Math.floor((el.scrollTop + 300) / SECTION_PX)));
    if (idx !== selectedIdx && days[idx]) onSelectDay(days[idx]);
  };

  // Horizontal day-swipe: content follows the finger, adjacent day shows as a buffer.
  const onPointerDown = (event: React.PointerEvent) => {
    dragRef.current = {
      x: event.clientX,
      y: event.clientY,
      mode: null,
      w: event.currentTarget.clientWidth || 390,
    };
  };
  const onPointerMove = (event: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag || drag.mode === 'v') return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!drag.mode) {
      if (Math.abs(dx) > 14 && Math.abs(dx) > Math.abs(dy) * 1.4) {
        drag.mode = 'h';
        progRef.current = true; // freeze scroll-sync for the whole swipe
        setBufTop(scrollRef.current?.scrollTop ?? 0);
      } else if (Math.abs(dy) > 14) {
        drag.mode = 'v'; // let the browser scroll vertically
        return;
      } else return;
    }
    setSliding(false);
    setSlideX(dx);
  };
  const endDrag = (event: React.PointerEvent) => {
    const drag = dragRef.current;
    dragRef.current = null;
    if (!drag || drag.mode !== 'h') {
      if (slideX !== 0) {
        setSliding(true);
        setSlideX(0);
      }
      return;
    }
    const dx = event.clientX - drag.x;
    const width = drag.w;
    if (Math.abs(dx) <= width * 0.5) {
      setSliding(true);
      setSlideX(0);
      window.setTimeout(() => {
        progRef.current = false; // spring-back, no day change — resume scroll-sync
      }, 220);
      return;
    }
    const dir: 1 | -1 = dx < 0 ? 1 : -1;
    setSliding(true);
    setSlideX(-dir * width);
    window.setTimeout(() => {
      instantRef.current = true; // reposition to the new day without a smooth scroll
      onDaySwipe(dir);
      setSliding(false);
      setSlideX(0);
    }, 190);
  };

  return (
    <div
      className="overflow-hidden rounded-xl"
      style={{ touchAction: 'pan-y' }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
    >
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="select-none overflow-y-auto overflow-x-hidden overscroll-contain"
        style={{ maxHeight: 'calc(100dvh - 15rem)' }}
      >
        <div
          className="relative"
          style={{
            transform: `translateX(${slideX}px)`,
            transition: sliding ? 'transform .18s ease-out' : 'none',
          }}
        >
          {slideX !== 0 && (
            <>
              <div className="absolute w-full" style={{ left: '-100%', top: bufTop }}>
                <DayColumn
                  day={addDays(selectedDay, -1)}
                  sticky={false}
                  empty={isEmpty(addDays(selectedDay, -1))}
                  emptyHint={emptyHint}
                  headerText={dayHeaderText(addDays(selectedDay, -1))}
                  today={dayHeaderToday(addDays(selectedDay, -1))}
                  renderDay={renderDay}
                />
              </div>
              <div className="absolute w-full" style={{ left: '100%', top: bufTop }}>
                <DayColumn
                  day={addDays(selectedDay, 1)}
                  sticky={false}
                  empty={isEmpty(addDays(selectedDay, 1))}
                  emptyHint={emptyHint}
                  headerText={dayHeaderText(addDays(selectedDay, 1))}
                  today={dayHeaderToday(addDays(selectedDay, 1))}
                  renderDay={renderDay}
                />
              </div>
            </>
          )}
          {days.map((day) => (
            <DayColumn
              key={day.toISOString()}
              day={day}
              empty={isEmpty(day)}
              emptyHint={emptyHint}
              headerText={dayHeaderText(day)}
              today={dayHeaderToday(day)}
              renderDay={renderDay}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
