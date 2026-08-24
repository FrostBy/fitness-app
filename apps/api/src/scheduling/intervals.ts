export interface Interval {
  start: number;
  end: number;
}

export function mergeIntervals(intervals: Interval[]): Interval[] {
  if (intervals.length === 0) return [];
  const sorted = [...intervals].sort((a, b) => a.start - b.start);
  const merged: Interval[] = [{ ...sorted[0] }];
  for (const current of sorted.slice(1)) {
    const last = merged[merged.length - 1];
    if (current.start <= last.end) {
      last.end = Math.max(last.end, current.end);
    } else {
      merged.push({ ...current });
    }
  }
  return merged;
}

/** Intersection of two disjoint-sorted interval sets. */
export function intersectIntervals(a: Interval[], b: Interval[]): Interval[] {
  const result: Interval[] = [];
  let i = 0;
  let j = 0;
  const ma = mergeIntervals(a);
  const mb = mergeIntervals(b);
  while (i < ma.length && j < mb.length) {
    const start = Math.max(ma[i].start, mb[j].start);
    const end = Math.min(ma[i].end, mb[j].end);
    if (start < end) result.push({ start, end });
    if (ma[i].end < mb[j].end) i++;
    else j++;
  }
  return result;
}

export function subtractIntervals(base: Interval[], busy: Interval[]): Interval[] {
  const mergedBusy = mergeIntervals(busy);
  const result: Interval[] = [];
  for (const interval of mergeIntervals(base)) {
    let cursor = interval.start;
    for (const block of mergedBusy) {
      if (block.end <= cursor || block.start >= interval.end) continue;
      if (block.start > cursor) result.push({ start: cursor, end: Math.min(block.start, interval.end) });
      cursor = Math.max(cursor, block.end);
      if (cursor >= interval.end) break;
    }
    if (cursor < interval.end) result.push({ start: cursor, end: interval.end });
  }
  return result;
}

/** First slot of `durationMs` fitting inside any free interval, aligned to `stepMs`. */
export function firstSlot(free: Interval[], durationMs: number, stepMs: number): Interval | null {
  for (const interval of free) {
    const start = Math.ceil(interval.start / stepMs) * stepMs;
    if (start + durationMs <= interval.end) {
      return { start, end: start + durationMs };
    }
  }
  return null;
}
