import { useRef } from 'react';

interface SwipeHandlers {
  onSwipeLeft: () => void;
  onSwipeRight: () => void;
}

const DISTANCE_PX = 45;
const VELOCITY = 0.35; // px per ms

/**
 * Horizontal swipe with velocity flick. Returns pointer handlers to spread onto
 * a container; a fast or long horizontal drag fires the matching direction.
 */
export function useSwipe({ onSwipeLeft, onSwipeRight }: SwipeHandlers) {
  const start = useRef<{ x: number; y: number; t: number; id: number } | null>(null);

  return {
    onPointerDown: (event: React.PointerEvent) => {
      start.current = { x: event.clientX, y: event.clientY, t: event.timeStamp, id: event.pointerId };
    },
    onPointerUp: (event: React.PointerEvent) => {
      const s = start.current;
      start.current = null;
      if (!s || s.id !== event.pointerId) return;
      const dx = event.clientX - s.x;
      const dy = event.clientY - s.y;
      const dt = Math.max(event.timeStamp - s.t, 1);
      if (Math.abs(dx) < Math.abs(dy)) return; // vertical scroll, ignore
      const velocity = Math.abs(dx) / dt;
      if (Math.abs(dx) < DISTANCE_PX && velocity < VELOCITY) return;
      if (dx < 0) onSwipeLeft();
      else onSwipeRight();
    },
  };
}
