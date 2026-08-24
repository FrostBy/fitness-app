import type { BodyMetricPoint } from '@fitness/shared';
import { formatDate } from '@/lib/format';

/** Compact inline SVG line chart of one body metric over time. */
export function MetricChart({
  points,
  decimals = 1,
}: {
  points: BodyMetricPoint[];
  decimals?: number;
}) {
  if (points.length < 2) return null;

  const width = 300;
  const height = 70;
  const pad = 8;
  const values = points.map((point) => point.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min || 1;
  const stepX = (width - pad * 2) / (points.length - 1);

  const coords = points.map((point, index) => ({
    x: pad + index * stepX,
    y: pad + (height - pad * 2) * (1 - (point.value - min) / range),
  }));
  const path = coords.map((c, index) => `${index === 0 ? 'M' : 'L'}${c.x},${c.y}`).join(' ');
  const first = points[0];
  const last = points[points.length - 1];

  return (
    <div className="flex flex-col gap-1">
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full" preserveAspectRatio="none">
        <path d={path} fill="none" stroke="var(--acc)" strokeWidth="2" strokeLinecap="round" />
        {coords.map((c, index) => (
          <circle key={index} cx={c.x} cy={c.y} r="2.5" fill="var(--acc)" />
        ))}
      </svg>
      <div className="flex justify-between text-[10px] text-muted-foreground">
        <span>
          {formatDate(first.measuredAt)} · {first.value.toFixed(decimals)}
        </span>
        <span>
          {formatDate(last.measuredAt)} · {last.value.toFixed(decimals)}
        </span>
      </div>
    </div>
  );
}
