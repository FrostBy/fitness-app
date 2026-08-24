import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Check, Minus, Plus } from 'lucide-react';
import type {
  CreateExercisePayload,
  ExerciseFacetsResponse,
  ExerciseResponse,
} from '@fitness/shared';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { BottomSheet } from '@/components/BottomSheet';
import { api } from '@/lib/api';
import { taxLabel } from '@/lib/taxonomy';
import { cn } from '@/lib/utils';

/** Taxonomy select: dataset values with localized labels instead of raw text input. */
export function TaxonomySelect({
  value,
  options,
  kind,
  placeholder,
  onChange,
  disabled = false,
}: {
  value: string;
  options: string[] | undefined;
  kind: 'bodyPart' | 'equipment' | 'muscle';
  placeholder: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  return (
    <select
      value={value}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value)}
      className={cn(
        'h-12 w-full rounded-lg bg-surf-2 px-3 text-sm font-semibold',
        value === '' ? 'text-muted-foreground' : 'text-foreground',
        disabled && 'opacity-50',
      )}
    >
      <option value="" disabled>
        {placeholder}
      </option>
      {/* Keep a stale value selectable even if it's not in the facets anymore. */}
      {value && !options?.includes(value) && <option value={value}>{taxLabel(kind, value)}</option>}
      {options?.map((option) => (
        <option key={option} value={option}>
          {taxLabel(kind, option)}
        </option>
      ))}
    </select>
  );
}

function NumberField({
  label,
  value,
  min,
  max,
  step = 1,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (value: number) => void;
}) {
  return (
    <div className="flex-1">
      <div className="mb-1.5 text-[11px] font-extrabold uppercase tracking-wide text-muted-foreground">
        {label}
      </div>
      <div className="flex items-center gap-1.5">
        <Button
          variant="outline"
          size="icon"
          className="size-9 rounded-lg"
          disabled={value <= min}
          onClick={() => onChange(Math.max(min, value - step))}
        >
          <Minus className="size-4" />
        </Button>
        <span className="flex-1 text-center text-base font-extrabold tabular-nums">{value}</span>
        <Button
          variant="outline"
          size="icon"
          className="size-9 rounded-lg"
          disabled={value >= max}
          onClick={() => onChange(Math.min(max, value + step))}
        >
          <Plus className="size-4" />
        </Button>
      </div>
    </div>
  );
}

/**
 * The single full exercise form: creates a custom exercise when `exercise` is
 * omitted, edits (or privately forks a library one) when it is passed.
 */
export function ExerciseFormSheet({
  exercise,
  onClose,
}: {
  exercise?: ExerciseResponse;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { data: facets } = useQuery({
    queryKey: ['exercise-facets'],
    queryFn: () => api<ExerciseFacetsResponse>('/exercises/facets'),
  });
  const [name, setName] = useState(exercise?.name ?? '');
  const [bodyPart, setBodyPart] = useState(exercise?.bodyPart ?? '');
  const [equipment, setEquipment] = useState(exercise?.equipment ?? '');
  const [target, setTarget] = useState(exercise?.target ?? '');
  const [instructions, setInstructions] = useState(exercise?.instructions.join('\n') ?? '');
  const [measure, setMeasure] = useState(exercise?.measure ?? 'reps');
  const [sets, setSets] = useState(exercise?.baseSets ?? 3);
  const [reps, setReps] = useState(exercise?.baseReps ?? 12);
  const [weighted, setWeighted] = useState(exercise ? exercise.baseWeightKg != null : false);
  const [weight, setWeight] = useState(exercise?.baseWeightKg ?? 20);

  const save = useMutation({
    mutationFn: (body: CreateExercisePayload) =>
      exercise
        ? api<ExerciseResponse>(`/exercises/${exercise.id}`, { method: 'PATCH', body })
        : api<ExerciseResponse>('/exercises', { method: 'POST', body }),
    onSuccess: (saved) => {
      void queryClient.invalidateQueries({ queryKey: ['exercises'] });
      toast.success(exercise ? t('exercise.saved') : t('library.created'));
      onClose();
      // A create or a private fork of a library exercise lands on a new id — open it.
      if (saved.id !== exercise?.id) navigate(`/exercises/${saved.id}`);
      else void queryClient.invalidateQueries({ queryKey: ['exercise', exercise.id] });
    },
    onError: () => toast.error(t('common.error')),
  });

  const submit = () =>
    save.mutate({
      name: name.trim(),
      bodyPart: bodyPart.trim() || undefined,
      equipment: equipment.trim() || undefined,
      target: target.trim() || undefined,
      instructions: instructions
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean),
      measure,
      baseSets: sets,
      baseReps: reps,
      baseWeightKg: weighted ? weight : null,
    });

  return (
    <BottomSheet
      open
      onOpenChange={(open) => !open && onClose()}
      title={exercise ? t('exercise.editTitle') : t('library.createTitle')}
      description={exercise && !exercise.custom ? t('exercise.forkHint') : undefined}
      className="h-[92dvh]"
    >
      <div className="flex flex-col gap-3 pb-2">
        <Input value={name} onChange={(event) => setName(event.target.value)} placeholder={t('exercise.namePlaceholder')} maxLength={120} className="rounded-lg bg-surf-2" />
        <div className="flex gap-2">
          <TaxonomySelect
            value={bodyPart}
            options={facets?.bodyParts}
            kind="bodyPart"
            placeholder={t('exercise.bodyPartPlaceholder')}
            onChange={(next) => {
              setBodyPart(next);
              // The dataset ties each target muscle to one body part — drop a
              // target that does not belong to the newly picked part.
              if (target && !facets?.targetsByBodyPart[next]?.includes(target)) setTarget('');
            }}
          />
          <TaxonomySelect value={equipment} options={facets?.equipment} kind="equipment" placeholder={t('exercise.equipmentPlaceholder')} onChange={setEquipment} />
        </div>
        <TaxonomySelect
          value={target}
          options={bodyPart ? facets?.targetsByBodyPart[bodyPart] : undefined}
          kind="muscle"
          placeholder={bodyPart ? t('exercise.targetPlaceholder') : t('exercise.targetNeedsBodyPart')}
          onChange={setTarget}
          disabled={!bodyPart}
        />

        <div>
          <div className="mb-1.5 text-[11px] font-extrabold uppercase tracking-wide text-muted-foreground">
            {t('exercise.measure')}
          </div>
          <div className="grid grid-cols-3 gap-1 rounded-xl bg-surf-2 p-1">
            {(['reps', 'seconds', 'meters'] as const).map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => setMeasure(option)}
                className={cn(
                  'min-h-9 rounded-lg text-xs font-bold transition-colors',
                  measure === option ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground',
                )}
              >
                {option === 'reps'
                  ? t('exercise.measureReps')
                  : option === 'seconds'
                    ? t('exercise.measureSeconds')
                    : t('exercise.measureMeters')}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-end gap-3">
          <NumberField label={t('plan.sets')} value={sets} min={1} max={20} onChange={setSets} />
          <NumberField
            label={
              measure === 'seconds'
                ? t('exercise.measureSeconds')
                : measure === 'meters'
                  ? t('exercise.measureMeters')
                  : t('plan.reps')
            }
            value={reps}
            min={1}
            max={120}
            onChange={setReps}
          />
        </div>

        <button
          type="button"
          onClick={() => setWeighted((value) => !value)}
          className="flex items-center gap-3 rounded-xl bg-surf-2 p-3 text-left"
        >
          <span
            className={cn(
              'flex size-6 shrink-0 items-center justify-center rounded-md border-2',
              !weighted ? 'border-primary bg-primary text-primary-foreground' : 'border-border',
            )}
          >
            {!weighted && <Check className="size-4" />}
          </span>
          <span className="flex-1 text-sm font-bold">{t('exercise.bodyweight')}</span>
        </button>
        {weighted && (
          <NumberField label={t('plan.weight')} value={weight} min={0} max={500} step={2.5} onChange={setWeight} />
        )}

        <div>
          <div className="mb-1.5 text-[11px] font-extrabold uppercase tracking-wide text-muted-foreground">
            {t('exercise.instructionsLabel')}
          </div>
          <Textarea
            value={instructions}
            onChange={(event) => setInstructions(event.target.value)}
            placeholder={t('exercise.instructionsPlaceholder')}
            rows={4}
            className="rounded-lg text-sm"
          />
        </div>

        <Button
          className="h-12 rounded-xl font-bold"
          disabled={name.trim().length === 0 || save.isPending}
          onClick={submit}
        >
          {exercise ? t('common.save') : t('library.create')}
        </Button>
      </div>
    </BottomSheet>
  );
}
