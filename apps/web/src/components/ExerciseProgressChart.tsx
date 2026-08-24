import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type { ExerciseProgressPoint } from '@fitness/shared';
import { api } from '@/lib/api';
import { useActiveRole } from '@/lib/role';
import { formatDate } from '@/lib/format';

/** Inline SVG line of top working weight per session for one exercise. */
export function ExerciseProgressChart({
  clientId,
  exerciseId,
}: {
  clientId: string;
  exerciseId: string;
}) {
  const { t } = useTranslation();
  const { isTrainer } = useActiveRole();
  const { data } = useQuery({
    queryKey: ['exercise-progress', clientId, exerciseId, isTrainer],
    queryFn: () =>
      api<ExerciseProgressPoint[]>(
        isTrainer
          ? `/exercises/progress?clientId=${clientId}&exerciseId=${exerciseId}`
          : `/me/exercise-progress?exerciseId=${exerciseId}`,
      ),
  });

  const points = (data ?? []).filter((point) => point.topWeightKg !== null);
  if (points.length < 2) {
    return <p className="py-2 text-xs text-muted-foreground">{t('progress.notEnough')}</p>;
  }

  const width = 300;
  const height = 70;
  const pad = 8;
  const weights = points.map((point) => point.topWeightKg!);
  const min = Math.min(...weights);
  const max = Math.max(...weights);
  const range = max - min || 1;
  const stepX = (width - pad * 2) / (points.length - 1);
  const coords = points.map((point, index) => ({
    x: pad + index * stepX,
    y: pad + (height - pad * 2) * (1 - (point.topWeightKg! - min) / range),
  }));
  const path = coords.map((c, i) => `${i === 0 ? 'M' : 'L'}${c.x},${c.y}`).join(' ');
  const first = points[0];
  const last = points[points.length - 1];

  return (
    <div className="flex flex-col gap-1 py-2">
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full" preserveAspectRatio="none">
        <path d={path} fill="none" stroke="var(--acc)" strokeWidth="2" strokeLinecap="round" />
        {coords.map((c, i) => (
          <circle key={i} cx={c.x} cy={c.y} r="2.5" fill="var(--acc)" />
        ))}
      </svg>
      <div className="flex justify-between text-[10px] text-muted-foreground">
        <span>
          {formatDate(first.date)} · {first.topWeightKg} {t('plan.kg')}
        </span>
        <span>
          {formatDate(last.date)} · {last.topWeightKg} {t('plan.kg')}
        </span>
      </div>
    </div>
  );
}
