import { addDays, isSameDay, isToday } from 'date-fns';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { formatWeekday, weekDays } from '@/lib/time';
import { useSwipe } from '@/lib/useSwipe';
import { cn } from '@/lib/utils';

interface WeekStripProps {
  weekStart: Date;
  selectedDay: Date;
  onSelectDay: (day: Date) => void;
  onWeekChange: (weekStart: Date) => void;
  /** Bookings count per iso date (YYYY-MM-DD) to render density dots. */
  density?: Record<string, number>;
  /** Lock week navigation (grey arrows, no swipe) — used by the work-hours template scope. */
  weekLocked?: boolean;
  /** Hide day numbers, show only the weekday label — work-hours template (abstract week). */
  hideDates?: boolean;
  /** Muted active-day styling (surf2) instead of the accent fill — template scope. */
  mutedActive?: boolean;
}

export function WeekStrip({
  weekStart,
  selectedDay,
  onSelectDay,
  onWeekChange,
  density = {},
  weekLocked = false,
  hideDates = false,
  mutedActive = false,
}: WeekStripProps) {
  const days = weekDays(weekStart);
  const swipe = useSwipe({
    onSwipeLeft: () => !weekLocked && onWeekChange(addDays(weekStart, 7)),
    onSwipeRight: () => !weekLocked && onWeekChange(addDays(weekStart, -7)),
  });

  return (
    <div className="flex items-center gap-1" {...(weekLocked ? {} : swipe)}>
      <Button
        variant="ghost"
        size="icon"
        className={cn('size-8 shrink-0', weekLocked && 'text-muted-foreground/40')}
        disabled={weekLocked}
        onClick={() => onWeekChange(addDays(weekStart, -7))}
        aria-label="previous week"
      >
        <ChevronLeft className="size-5" />
      </Button>
      <div className="grid flex-1 grid-cols-7 gap-1">
        {days.map((day) => {
          const selected = isSameDay(day, selectedDay);
          const isoDate = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
          const dots = Math.min(density[isoDate] ?? 0, 3);
          const accentActive = selected && !mutedActive;
          return (
            <button
              key={day.toISOString()}
              type="button"
              onClick={() => onSelectDay(day)}
              className={cn(
                'flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-xl border transition-colors',
                accentActive
                  ? 'border-primary bg-primary text-primary-foreground shadow-sm'
                  : selected
                    ? 'border-border bg-surf-2 text-foreground'
                    : 'border-transparent bg-card',
              )}
            >
              <span
                className={cn(
                  'text-[10px] font-bold uppercase',
                  accentActive ? 'opacity-80' : 'text-muted-foreground',
                )}
              >
                {formatWeekday(day)}
              </span>
              {!hideDates && (
                <span
                  className={cn(
                    'text-sm font-extrabold leading-none',
                    !selected && isToday(day) && 'text-tint-tx',
                  )}
                >
                  {day.getDate()}
                </span>
              )}
              <span className="flex h-1 items-center gap-0.5">
                {Array.from({ length: dots }, (_, index) => (
                  <span
                    key={index}
                    className={cn(
                      'size-1 rounded-full',
                      accentActive ? 'bg-primary-foreground/80' : 'bg-tint-tx',
                    )}
                  />
                ))}
              </span>
            </button>
          );
        })}
      </div>
      <Button
        variant="ghost"
        size="icon"
        className={cn('size-8 shrink-0', weekLocked && 'text-muted-foreground/40')}
        disabled={weekLocked}
        onClick={() => onWeekChange(addDays(weekStart, 7))}
        aria-label="next week"
      >
        <ChevronRight className="size-5" />
      </Button>
    </div>
  );
}
