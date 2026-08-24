import { addDays, startOfWeek } from 'date-fns';
import type { WorkSlot } from '@fitness/shared';
import i18n from '@/i18n';

export const GRID_START_HOUR = 6;
export const GRID_END_HOUR = 23;
export const STEP_MIN = 30;
export const PX_PER_MIN = 1.2;

export const GRID_START_MIN = GRID_START_HOUR * 60;
export const GRID_END_MIN = GRID_END_HOUR * 60;
export const GRID_HEIGHT_PX = (GRID_END_MIN - GRID_START_MIN) * PX_PER_MIN;

export function weekStartOf(date: Date): Date {
  return startOfWeek(date, { weekStartsOn: 1 });
}

export function weekDays(weekStart: Date): Date[] {
  return Array.from({ length: 7 }, (_, index) => addDays(weekStart, index));
}

/** 0 = Monday … 6 = Sunday (local time). */
export function weekdayIndex(date: Date): number {
  return (date.getDay() + 6) % 7;
}

/** Minutes since local midnight. */
export function minutesOfDay(date: Date): number {
  return date.getHours() * 60 + date.getMinutes();
}

export function dateAtMinutes(day: Date, minutes: number): Date {
  const result = new Date(day);
  result.setHours(0, minutes, 0, 0);
  return result;
}

export function isoDateOf(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function isSameLocalDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

export function weekRangeIso(weekStart: Date): { from: string; to: string } {
  return { from: weekStart.toISOString(), to: addDays(weekStart, 7).toISOString() };
}

export function snapToStep(minutes: number): number {
  return Math.round(minutes / STEP_MIN) * STEP_MIN;
}

/** Merge overlapping/adjacent [start,end] runs into a normalized, sorted list. */
export function mergeRuns(runs: Array<[number, number]>): Array<[number, number]> {
  const sorted = runs.filter(([start, end]) => end > start).sort((a, b) => a[0] - b[0]);
  const out: Array<[number, number]> = [];
  for (const [start, end] of sorted) {
    const last = out[out.length - 1];
    if (last && start <= last[1]) last[1] = Math.max(last[1], end);
    else out.push([start, end]);
  }
  return out;
}

// --- API slot conversion (UTC convention) ---
// The API stores and computes WorkSlot weekday/minutes in UTC wall-clock; the UI
// paints and displays them in the user's local time. Conversion assumes a FIXED
// UTC offset (target regions have no DST) and uses a reference Monday
// (2024-01-01 is a Monday in both local and UTC calendars). A slot that crosses
// a day (or week) boundary after the shift is split; merging back happens via
// mergeRuns, so a round-trip is lossless.

const WEEK_MIN = 7 * 1440;

/** Split absolute week-minute runs into per-weekday slots at day boundaries. */
function chunkByDay(runs: Array<[number, number]>): WorkSlot[] {
  const slots: WorkSlot[] = [];
  for (const [start, end] of runs) {
    let cursor = start;
    while (cursor < end) {
      const weekday = Math.floor(cursor / 1440);
      const chunkEnd = Math.min(end, (weekday + 1) * 1440);
      slots.push({ weekday, startMin: cursor - weekday * 1440, endMin: chunkEnd - weekday * 1440 });
      cursor = chunkEnd;
    }
  }
  return slots;
}

function convertSlots(slots: WorkSlot[], direction: 'toUtc' | 'fromUtc'): WorkSlot[] {
  const runs: Array<[number, number]> = [];
  for (const slot of slots) {
    let start: number;
    if (direction === 'toUtc') {
      const d = new Date(2024, 0, 1 + slot.weekday, 0, slot.startMin);
      start = ((d.getUTCDay() + 6) % 7) * 1440 + d.getUTCHours() * 60 + d.getUTCMinutes();
    } else {
      const d = new Date(Date.UTC(2024, 0, 1 + slot.weekday, 0, slot.startMin));
      start = ((d.getDay() + 6) % 7) * 1440 + d.getHours() * 60 + d.getMinutes();
    }
    const end = start + (slot.endMin - slot.startMin);
    if (end <= WEEK_MIN) {
      runs.push([start, end]);
    } else {
      runs.push([start, WEEK_MIN]);
      runs.push([0, end - WEEK_MIN]);
    }
  }
  return chunkByDay(mergeRuns(runs));
}

/** UTC slots from the API → local wall-clock slots for the grid. */
export function slotsFromApi(slots: WorkSlot[]): WorkSlot[] {
  return convertSlots(slots, 'fromUtc');
}

/** Local wall-clock slots painted on the grid → UTC slots for the API. */
export function slotsToApi(slots: WorkSlot[]): WorkSlot[] {
  return convertSlots(slots, 'toUtc');
}

/** Clamp a day within the given week (a recurring/template scope never leaves the week). */
export function clampToWeek(day: Date, weekStart: Date): Date {
  const days = weekDays(weekStart);
  if (day < days[0]) return days[0];
  if (day > days[6]) return days[6];
  return day;
}

/** Duration of a [start,end] minute range in hours: "2" / "1,5" in ru, "1.5" in en. */
export function formatDuration(startMin: number, endMin: number): string {
  const hours = (endMin - startMin) / 60;
  return new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 1 }).format(hours);
}

export function clampGridMinutes(minutes: number, durationMin = 0): number {
  return Math.min(Math.max(minutes, GRID_START_MIN), GRID_END_MIN - durationMin);
}

export function formatTime(date: Date): string {
  // 24h regardless of locale: the grid's time labels are sized for "09:00",
  // and an AM/PM suffix overflows the booking blocks.
  return date.toLocaleTimeString(i18n.language, {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function formatMinutes(minutes: number): string {
  const hours = String(Math.floor(minutes / 60)).padStart(2, '0');
  const mins = String(minutes % 60).padStart(2, '0');
  return `${hours}:${mins}`;
}

export function formatDayMonth(date: Date): string {
  return date.toLocaleDateString(i18n.language, { day: 'numeric', month: 'long' });
}

export function formatWeekday(date: Date): string {
  return date.toLocaleDateString(i18n.language, { weekday: 'short' });
}

/** Locale-driven short weekday name by grid index (0 = Monday … 6 = Sunday). */
export function weekdayShortByIndex(index: number): string {
  // 2024-01-01 is a Monday; any known Monday works as the base.
  return formatWeekday(addDays(new Date(2024, 0, 1), index));
}

export function formatMonthYear(date: Date): string {
  return date.toLocaleDateString(i18n.language, { month: 'long', year: 'numeric' });
}

/**
 * Calendar week title like the prototype's `calTitle`: month + year of the week,
 * spanning two months when the week straddles them ("Июль – Август 2026"). No "г.".
 */
export function formatWeekTitle(weekStart: Date): string {
  const weekEnd = addDays(weekStart, 6);
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  const startMonth = cap(weekStart.toLocaleDateString(i18n.language, { month: 'long' }));
  const year = weekEnd.getFullYear();
  if (weekStart.getMonth() === weekEnd.getMonth()) return `${startMonth} ${year}`;
  const endMonth = cap(weekEnd.toLocaleDateString(i18n.language, { month: 'long' }));
  return `${startMonth} – ${endMonth} ${year}`;
}

export function formatWeekdayDayMonth(date: Date): string {
  return date.toLocaleDateString(i18n.language, {
    weekday: 'short',
    day: 'numeric',
    month: 'long',
  });
}

/**
 * Localized relative time between `targetMs` and `nowMs` (both epoch ms):
 * future → "через 40 мин", past → "2 ч назад", days → "вчера" / "3 дня назад".
 * Pure — pass `nowMs` from `useNow()` so it stays react-compiler safe.
 */
export function formatRelative(targetMs: number, nowMs: number): string {
  const diffMin = Math.round((targetMs - nowMs) / 60_000);
  if (Math.abs(diffMin) < 1) return i18n.t('time.now');
  const rtf = new Intl.RelativeTimeFormat(i18n.language, { numeric: 'auto', style: 'short' });
  if (Math.abs(diffMin) < 60) return rtf.format(diffMin, 'minute');
  const diffHour = Math.round(diffMin / 60);
  if (Math.abs(diffHour) < 24) return rtf.format(diffHour, 'hour');
  return rtf.format(Math.round(diffHour / 24), 'day');
}
