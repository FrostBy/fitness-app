import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { ArrowLeft } from 'lucide-react';
import type { ExerciseResponse } from '@fitness/shared';
import { Button } from '@/components/ui/button';
import { ExerciseFormSheet } from '@/components/ExerciseFormSheet';
import { ExerciseMedia } from '@/components/ExerciseMedia';
import { api } from '@/lib/api';
import { taxLabel } from '@/lib/taxonomy';
import { cn } from '@/lib/utils';

function Chip({ children, tone }: { children: React.ReactNode; tone?: 'tint' }) {
  return (
    <span
      className={cn(
        'rounded-full px-3 py-1 text-xs font-bold',
        tone === 'tint' ? 'bg-tint text-tint-tx' : 'bg-surf-2 text-muted-foreground',
      )}
    >
      {children}
    </span>
  );
}

export default function ExerciseDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [editing, setEditing] = useState(false);

  const { data: exercise, isLoading } = useQuery({
    queryKey: ['exercise', id],
    queryFn: () => api<ExerciseResponse>(`/exercises/${id}`),
    enabled: Boolean(id),
  });

  if (isLoading || !exercise) {
    return <div className="h-40 animate-pulse rounded-2xl bg-surf-2" />;
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-2">
        <Button variant="ghost" size="icon" onClick={() => navigate(-1)} aria-label={t('common.back')}>
          <ArrowLeft className="size-5" />
        </Button>
        <h1 className="flex-1 truncate text-lg font-extrabold">{exercise.name}</h1>
        <Button
          variant="outline"
          size="sm"
          className="shrink-0 rounded-lg font-bold"
          onClick={() => setEditing(true)}
        >
          {t('common.edit')}
        </Button>
      </div>

      <div className="overflow-hidden rounded-2xl border border-border bg-white">
        <ExerciseMedia exercise={exercise} animate fit="contain" className="h-64 w-full" />
      </div>

      <div className="flex flex-wrap gap-1.5">
        {exercise.bodyPart && <Chip tone="tint">{taxLabel('bodyPart', exercise.bodyPart)}</Chip>}
        {exercise.equipment && <Chip>{taxLabel('equipment', exercise.equipment)}</Chip>}
        {exercise.target && <Chip>{taxLabel('muscle', exercise.target)}</Chip>}
        {exercise.custom && !exercise.isOverride && <Chip tone="tint">{t('library.mine')}</Chip>}
        {exercise.isOverride && <Chip tone="tint">{t('exercise.yourVersion')}</Chip>}
      </div>

      {exercise.secondaryMuscles.length > 0 && (
        <p className="text-xs text-muted-foreground">
          {t('exercise.secondary')}:{' '}
          {exercise.secondaryMuscles.map((muscle) => taxLabel('muscle', muscle)).join(', ')}
        </p>
      )}

      {exercise.instructions.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
            {t('exercise.technique')}
          </h2>
          <ol className="flex flex-col gap-2">
            {exercise.instructions.map((step, index) => (
              <li key={index} className="flex gap-3">
                <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-tint text-xs font-bold text-tint-tx">
                  {index + 1}
                </span>
                <span className="text-sm leading-relaxed">{step}</span>
              </li>
            ))}
          </ol>
        </section>
      )}

      <section className="flex items-center gap-2 rounded-xl bg-card p-4 shadow-sm">
        <h2 className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
          {t('exercise.type')}
        </h2>
        <span className="rounded-full bg-surf-2 px-3 py-1 text-xs font-bold">
          {exercise.measure === 'seconds'
            ? t('exercise.typeTime')
            : exercise.measure === 'meters'
              ? t('exercise.typeDistance')
              : exercise.baseWeightKg != null
                ? t('exercise.typeWeighted')
                : t('exercise.typeBodyweight')}
        </span>
        <span className="flex-1" />
        <span className="text-sm font-extrabold tabular-nums">
          {exercise.baseSets}×{exercise.baseReps}
          {exercise.measure === 'seconds'
            ? ` ${t('plan.secShort')}`
            : exercise.measure === 'meters'
              ? ` ${t('plan.mShort')}`
              : ''}
          {exercise.baseWeightKg != null ? ` · ${exercise.baseWeightKg} ${t('plan.kg')}` : ''}
        </span>
      </section>

      {editing && <ExerciseFormSheet exercise={exercise} onClose={() => setEditing(false)} />}
    </div>
  );
}
