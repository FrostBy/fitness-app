import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { ArrowLeft, Dumbbell, GripVertical, LineChart, Lock, Minus, Plus, RotateCcw, Trash2 } from 'lucide-react';
import type {
  ExerciseResponse,
  PlanItemResponse,
  SessionPlanResponse,
  SetFactResponse,
  StructuralParams,
} from '@fitness/shared';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { BottomSheet } from '@/components/BottomSheet';
import { EmptyState } from '@/components/EmptyState';
import { ExerciseMedia } from '@/components/ExerciseMedia';
import { ExerciseProgressChart } from '@/components/ExerciseProgressChart';
import { ExerciseList } from '@/pages/LibraryPage';
import { api } from '@/lib/api';
import { taxLabel } from '@/lib/taxonomy';
import { authClient } from '@/lib/auth-client';
import { useActiveRole } from '@/lib/role';
import { formatDayMonth, formatTime } from '@/lib/time';
import { cn } from '@/lib/utils';

function restLabel(sec: number, t: (key: string, opts?: Record<string, unknown>) => string): string {
  if (sec === 0) return t('plan.restNo');
  const min = Math.floor(sec / 60);
  const s = sec % 60;
  const minPart = `${min} ${t('plan.minShort')}`;
  const secPart = `${s} ${t('plan.sShort')}`;
  const value = min > 0 ? (s > 0 ? `${minPart} ${secPart}` : minPart) : secPart;
  return t('plan.rest', { value });
}

/** Resolved structural params for a client: their adaptation, else the exercise base. */
function resolveParams(item: PlanItemResponse, clientId: string): StructuralParams {
  const adaptation = item.adaptations.find((entry) => entry.clientId === clientId);
  return adaptation ?? item.base;
}

function MiniStepper({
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
    <div className="flex flex-col items-center gap-1">
      <span className="text-[10px] font-bold uppercase text-muted-foreground">{label}</span>
      <div className="flex items-center gap-1.5">
        <Button
          variant="outline"
          size="icon"
          className="size-7"
          disabled={value <= min}
          onClick={() => onChange(Math.max(min, Math.round((value - step) * 10) / 10))}
        >
          <Minus className="size-3" />
        </Button>
        <span className="w-8 text-center text-sm font-extrabold tabular-nums">{value}</span>
        <Button
          variant="outline"
          size="icon"
          className="size-7"
          disabled={value >= max}
          onClick={() => onChange(Math.min(max, Math.round((value + step) * 10) / 10))}
        >
          <Plus className="size-3" />
        </Button>
      </div>
    </div>
  );
}

function FactField({
  value,
  step,
  unit,
  onChange,
}: {
  value: number | null;
  step: number;
  unit: string;
  onChange: (value: number) => void;
}) {
  return (
    <div className="flex flex-1 items-center gap-1 rounded-lg bg-surf-2 px-1.5 py-1">
      <Button
        variant="ghost"
        size="icon"
        className="size-6"
        onClick={() => onChange(Math.max(0, Math.round(((value ?? 0) - step) * 10) / 10))}
      >
        <Minus className="size-3" />
      </Button>
      <span className="flex-1 text-center text-sm font-bold tabular-nums">
        {value ?? 0}
        <span className="ml-0.5 text-[10px] font-normal text-muted-foreground">{unit}</span>
      </span>
      <Button
        variant="ghost"
        size="icon"
        className="size-6"
        onClick={() => onChange(Math.round(((value ?? 0) + step) * 10) / 10)}
      >
        <Plus className="size-3" />
      </Button>
    </div>
  );
}

function PlanItem({
  item,
  clientId,
  editable,
  isGroup,
  isLast,
  bookingId,
  onDragStart,
}: {
  item: PlanItemResponse;
  clientId: string;
  editable: boolean;
  isGroup: boolean;
  isLast: boolean;
  bookingId: string;
  onDragStart: (event: React.PointerEvent, itemId: string) => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const invalidate = () => void queryClient.invalidateQueries({ queryKey: ['plan', bookingId] });

  const params = resolveParams(item, clientId);
  const adaptation = item.adaptations.find((entry) => entry.clientId === clientId);
  // Bodyweight exercises (no base weight) hide the weight controls entirely.
  const hasWeight = item.base.weightKg != null;
  // Measure drives the second control: reps / seconds / meters.
  const measureUnit =
    item.measure === 'seconds' ? t('plan.secShort') : item.measure === 'meters' ? t('plan.mShort') : '';
  const measureLabel =
    item.measure === 'seconds'
      ? t('exercise.measureSeconds')
      : item.measure === 'meters'
        ? t('exercise.measureMeters')
        : t('plan.reps');
  const [note, setNote] = useState(adaptation?.note ?? '');
  const [showProgress, setShowProgress] = useState(false);

  const rest = useMutation({
    mutationFn: (restSec: number) =>
      api(`/plans/items/${item.id}`, { method: 'PATCH', body: { restSec } }),
    onSuccess: invalidate,
    onError: () => toast.error(t('common.error')),
  });

  const remove = useMutation({
    mutationFn: () => api(`/plans/items/${item.id}`, { method: 'DELETE' }),
    onSuccess: invalidate,
    onError: () => toast.error(t('common.error')),
  });

  const adapt = useMutation({
    mutationFn: (next: StructuralParams & { note: string | null }) =>
      api(`/plans/items/${item.id}/adaptation`, {
        method: 'PUT',
        body: { clientId, sets: next.sets, reps: next.reps, weightKg: next.weightKg, note: next.note },
      }),
    onSuccess: invalidate,
    onError: () => toast.error(t('common.error')),
  });

  const resetAdaptation = useMutation({
    mutationFn: () => api(`/plans/items/${item.id}/adaptation/${clientId}`, { method: 'DELETE' }),
    onSuccess: () => {
      setNote('');
      invalidate();
    },
    onError: () => toast.error(t('common.error')),
  });

  const recordFact = useMutation({
    mutationFn: (fact: { setIndex: number; weightKg: number | null; reps: number | null }) =>
      api(`/plans/items/${item.id}/facts`, { method: 'POST', body: { clientId, ...fact } }),
    onSuccess: invalidate,
    onError: () => toast.error(t('common.error')),
  });

  const changeParam = (patch: Partial<StructuralParams>) =>
    adapt.mutate({ ...params, note: note || null, ...patch });

  const facts = item.facts
    .filter((fact) => fact.clientId === clientId)
    .sort((a, b) => a.setIndex - b.setIndex);

  const prefillFromPlan = () => {
    for (let index = 0; index < params.sets; index++) {
      if (!facts.some((fact) => fact.setIndex === index)) {
        recordFact.mutate({ setIndex: index, weightKg: params.weightKg, reps: params.reps });
      }
    }
  };

  const addSet = () => {
    const last = facts[facts.length - 1];
    recordFact.mutate({
      setIndex: facts.length,
      weightKg: last?.weightKg ?? params.weightKg,
      reps: last?.reps ?? params.reps,
    });
  };

  const updateFact = (fact: SetFactResponse, patch: Partial<SetFactResponse>) =>
    recordFact.mutate({
      setIndex: fact.setIndex,
      weightKg: patch.weightKg ?? fact.weightKg,
      reps: patch.reps ?? fact.reps,
    });

  return (
    <div className="rounded-xl bg-card p-3 shadow-sm">
      <div className="flex gap-3">
        <ExerciseMedia exercise={item} animate className="size-16 shrink-0 overflow-hidden rounded-lg" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold">{item.name}</p>
          <p className="text-xs text-muted-foreground">
            {params.sets}×{params.reps}
            {measureUnit ? ` ${measureUnit}` : ''}
            {hasWeight && params.weightKg ? ` · ${params.weightKg} ${t('plan.kg')}` : ''}
            {item.bodyPart ? ` · ${taxLabel('bodyPart', item.bodyPart)}` : ''}
          </p>
          {adaptation && !isGroup && editable && (
            <span className="mt-1 inline-block rounded bg-tint px-1.5 py-0.5 text-[10px] font-bold text-tint-tx">
              {t('plan.adapted')}
            </span>
          )}
        </div>
        {editable && (
          <div className="flex shrink-0 flex-col items-center gap-1">
            <button
              type="button"
              className="flex size-8 touch-none items-center justify-center text-muted-foreground"
              onPointerDown={(event) => onDragStart(event, item.id)}
              aria-label="reorder"
            >
              <GripVertical className="size-4" />
            </button>
            <Button
              variant="ghost"
              size="icon"
              className="size-8"
              onClick={() => remove.mutate()}
              aria-label={t('plan.removeItem')}
            >
              <Trash2 className="size-4" />
            </Button>
          </div>
        )}
      </div>

      {/* Client's read-only view of the trainer's adaptation */}
      {!editable && !isGroup && adaptation && (
        <div
          data-tour="plan-adaptation"
          className="mt-3 flex flex-col gap-1 rounded-xl border border-ok bg-ok-tint p-3"
        >
          <span className="text-[11px] font-bold uppercase tracking-wide text-ok">
            {t('plan.adaptedForYou')}
          </span>
          {adaptation.note && <span className="text-sm leading-snug">{adaptation.note}</span>}
        </div>
      )}

      {/* Per-client adaptation (personal / split only) */}
      {editable && !isGroup && (
        <div className="flex flex-col gap-3 border-t border-border pt-3">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <MiniStepper
              label={t('plan.sets')}
              value={params.sets}
              min={1}
              max={20}
              onChange={(value) => changeParam({ sets: value })}
            />
            <MiniStepper
              label={measureLabel}
              value={params.reps}
              min={1}
              max={100}
              onChange={(value) => changeParam({ reps: value })}
            />
            {hasWeight && (
              <MiniStepper
                label={t('plan.weight')}
                value={params.weightKg ?? 0}
                min={0}
                max={500}
                step={2.5}
                onChange={(value) => changeParam({ weightKg: value })}
              />
            )}
          </div>
          <Textarea
            value={note}
            onChange={(event) => setNote(event.target.value)}
            onBlur={() => {
              if ((note || null) !== (adaptation?.note ?? null)) changeParam({});
            }}
            placeholder={t('plan.notePlaceholder')}
            rows={2}
            className="rounded-xl text-sm"
          />
          {adaptation && (
            <Button
              variant="ghost"
              size="sm"
              className="self-start font-bold text-muted-foreground"
              onClick={() => resetAdaptation.mutate()}
            >
              <RotateCcw className="size-3.5" />
              {t('plan.resetToBase')}
            </Button>
          )}
        </div>
      )}

      {/* Rest — only between exercises, not after the last one */}
      {!isLast && (
        <div className="flex items-center justify-center gap-3 border-t border-border py-2">
          <Button
            variant="ghost"
            size="icon"
            className="size-7"
            disabled={!editable || item.restSec <= 0}
            onClick={() => rest.mutate(Math.max(0, item.restSec - 15))}
          >
            <Minus className="size-3.5" />
          </Button>
          <span className="text-xs font-semibold text-muted-foreground">
            {restLabel(item.restSec, t)}
          </span>
          <Button
            variant="ghost"
            size="icon"
            className="size-7"
            disabled={!editable || item.restSec >= 600}
            onClick={() => rest.mutate(item.restSec + 15)}
          >
            <Plus className="size-3.5" />
          </Button>
        </div>
      )}

      {/* Execution tracker (personal / split only). Read-only recap when not editable. */}
      {!isGroup && (editable || facts.length > 0) && (
        <div data-tour="plan-facts" className="border-t border-border pt-3">
          <p className="pb-2 text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
            {editable ? t('plan.execution') : t('plan.lastTime')}
          </p>
          {facts.length === 0 ? (
            <Button
              variant="outline"
              size="sm"
              className="w-full rounded-full font-bold"
              onClick={prefillFromPlan}
            >
              {t('plan.byPlan')}
            </Button>
          ) : (
            <div className="flex flex-col gap-1.5">
              {facts.map((fact) => (
                <div key={fact.setIndex} className="flex items-center gap-2">
                  <span className="w-16 text-xs font-semibold text-muted-foreground">
                    {t('plan.set', { n: fact.setIndex + 1 })}
                  </span>
                  {editable ? (
                    <>
                      {hasWeight && (
                        <FactField
                          value={fact.weightKg}
                          step={2.5}
                          unit={t('plan.kg')}
                          onChange={(value) => updateFact(fact, { weightKg: value })}
                        />
                      )}
                      <FactField
                        value={fact.reps}
                        step={1}
                        unit={measureUnit || t('plan.reps_short')}
                        onChange={(value) => updateFact(fact, { reps: value })}
                      />
                    </>
                  ) : (
                    <span className="text-sm font-bold tabular-nums">
                      {hasWeight && fact.weightKg != null ? `${fact.weightKg} ${t('plan.kg')} · ` : ''}
                      {fact.reps ?? '—'} {measureUnit || t('plan.reps_short')}
                    </span>
                  )}
                </div>
              ))}
              {editable && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="self-start font-bold text-tint-tx"
                  onClick={addSet}
                >
                  {t('plan.addSet')}
                </Button>
              )}
            </div>
          )}

          <Button
            variant="ghost"
            size="sm"
            className="mt-1 font-bold text-muted-foreground"
            onClick={() => setShowProgress((value) => !value)}
          >
            <LineChart className="size-3.5" />
            {showProgress ? t('plan.hideProgress') : t('plan.showProgress')}
          </Button>
          {showProgress && <ExerciseProgressChart clientId={clientId} exerciseId={item.exerciseId} />}
        </div>
      )}
    </div>
  );
}

export default function PlanPage() {
  const { t } = useTranslation();
  const { bookingId } = useParams<{ bookingId: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { data: session } = authClient.useSession();
  const { isTrainer } = useActiveRole();
  const [addOpen, setAddOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [activeClient, setActiveClient] = useState<string | null>(null);
  const [order, setOrder] = useState<string[] | null>(null);
  const [groupComment, setGroupComment] = useState<string | null>(null);
  const dragRef = useRef<{ itemId: string; startY: number } | null>(null);

  const { data: plan, isError } = useQuery({
    queryKey: ['plan', bookingId],
    queryFn: () => api<SessionPlanResponse>(`/plans/${bookingId}`),
  });

  const addItem = useMutation({
    mutationFn: (exerciseId: string) =>
      api(`/plans/${bookingId}/items`, { method: 'POST', body: { exerciseId } }),
    onSuccess: () => {
      setAddOpen(false);
      void queryClient.invalidateQueries({ queryKey: ['plan', bookingId] });
    },
    onError: () => toast.error(t('common.error')),
  });

  const reorder = useMutation({
    mutationFn: (itemIds: string[]) =>
      api(`/plans/${bookingId}/reorder`, { method: 'PUT', body: { itemIds } }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['plan', bookingId] }),
    onError: () => toast.error(t('common.error')),
  });

  const saveGroupComment = useMutation({
    mutationFn: (comment: string | null) =>
      api(`/plans/${bookingId}/group-comment`, { method: 'PATCH', body: { comment } }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['plan', bookingId] }),
    onError: () => toast.error(t('common.error')),
  });

  const cancelSession = useMutation({
    mutationFn: () => api<{ canceled: boolean }>(`/me/bookings/${bookingId}/cancel`, { method: 'POST' }),
    onSuccess: (result) => {
      setCancelOpen(false);
      void queryClient.invalidateQueries({ queryKey: ['plan', bookingId] });
      void queryClient.invalidateQueries({ queryKey: ['my-bookings'] });
      void queryClient.invalidateQueries({ queryKey: ['my-upcoming'] });
      toast.success(result.canceled ? t('clientCal.canceled') : t('clientCal.cancelRequested'));
      if (result.canceled) navigate(-1);
    },
    onError: () => toast.error(t('common.error')),
  });

  if (isError) {
    return <p className="py-10 text-center text-sm text-muted-foreground">{t('common.notFound')}</p>;
  }
  if (!plan) {
    return (
      <div className="flex flex-col gap-3">
        <Skeleton className="h-12" />
        <Skeleton className="h-40" />
      </div>
    );
  }

  // The client keeps their MOST RECENT past session readable — between visits they
  // should be able to repeat a fresh workout. Older ones close, so the whole
  // program can't be carried to another gym.
  if (
    !plan.editable &&
    plan.past &&
    !plan.latestPast &&
    !plan.isGroup &&
    plan.participants.length <= 1
  ) {
    return (
      <div className="flex flex-col gap-4">
        <PlanHeader plan={plan} onBack={() => navigate(-1)} />
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-border bg-card p-8 text-center">
          <div className="flex size-11 items-center justify-center rounded-full bg-surf-2">
            <Lock className="size-5 text-muted-foreground" />
          </div>
          <p className="text-sm font-bold">{t('plan.pastHidden')}</p>
          <p className="max-w-[280px] text-xs leading-relaxed text-muted-foreground">
            {t('plan.pastHiddenBody')}
          </p>
        </div>
      </div>
    );
  }

  const orderedItems = order
    ? [...plan.items].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id))
    : plan.items;

  const currentClient = activeClient ?? plan.participants[0]?.clientId ?? '';
  const trackClient = isTrainer ? currentClient : (session?.user.id ?? '');
  const commentValue = groupComment ?? plan.groupComment ?? '';

  const onDragStart = (event: React.PointerEvent, itemId: string) => {
    if (!plan.editable) return;
    event.preventDefault();
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    dragRef.current = { itemId, startY: event.clientY };
    setOrder(orderedItems.map((item) => item.id));
  };

  const onDragMove = (event: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag || !order) return;
    const cards = document.querySelectorAll('[data-plan-card]');
    let targetIndex = order.length - 1;
    for (let i = 0; i < cards.length; i++) {
      const rect = cards[i].getBoundingClientRect();
      if (event.clientY < rect.top + rect.height / 2) {
        targetIndex = i;
        break;
      }
    }
    const current = order.indexOf(drag.itemId);
    if (current !== targetIndex && targetIndex >= 0) {
      const next = [...order];
      next.splice(current, 1);
      next.splice(targetIndex, 0, drag.itemId);
      setOrder(next);
    }
  };

  const onDragEnd = () => {
    if (dragRef.current && order) reorder.mutate(order);
    dragRef.current = null;
  };

  return (
    <div className="flex flex-col gap-4" onPointerMove={onDragMove} onPointerUp={onDragEnd}>
      <PlanHeader plan={plan} onBack={() => navigate(-1)} />

      {/* Client self-cancel from the plan screen (prototype planCancel/planCrPend) */}
      {plan.cancelable && (
        <Button
          variant="outline"
          className="h-11 rounded-xl font-bold text-bad"
          onClick={() => setCancelOpen(true)}
        >
          {t('plan.cancelSession')}
        </Button>
      )}
      {plan.canceling && (
        <div className="rounded-xl bg-warn-tint px-4 py-3">
          <p className="text-sm font-bold text-warn">{t('plan.cancelPending')}</p>
        </div>
      )}

      {/* Participant switcher is the trainer's tool; a client always sees their own track. */}
      {plan.editable && !plan.isGroup && plan.participants.length > 1 && (
        <div className="flex gap-1.5 overflow-x-auto rounded-xl bg-surf-2 p-1">
          {plan.participants.map((participant) => (
            <button
              key={participant.clientId}
              type="button"
              onClick={() => setActiveClient(participant.clientId)}
              className={cn(
                'min-h-9 shrink-0 rounded-lg px-3 text-xs font-bold transition-colors',
                trackClient === participant.clientId
                  ? 'bg-card text-tint-tx shadow-sm'
                  : 'text-muted-foreground',
              )}
            >
              {participant.name.split(' ')[0]}
            </button>
          ))}
        </div>
      )}

      {orderedItems.length === 0 ? (
        <EmptyState icon={Dumbbell} text={plan.editable ? t('plan.empty') : t('plan.readOnly')} />
      ) : (
        <div className="flex flex-col gap-2">
          {orderedItems.map((item, index) => (
            <div key={item.id} data-plan-card>
              <PlanItem
                item={item}
                clientId={trackClient}
                editable={plan.editable}
                isGroup={plan.isGroup}
                isLast={index === orderedItems.length - 1}
                bookingId={bookingId!}
                onDragStart={onDragStart}
              />
            </div>
          ))}
        </div>
      )}

      {/* Group (3+): single common comment instead of per-user tracking */}
      {plan.isGroup && (
        <div className="flex flex-col gap-2 rounded-xl bg-card p-4 shadow-sm">
          <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
            {t('plan.groupComment')}
          </p>
          <p className="-mt-1 text-xs text-muted-foreground">{t('plan.groupCommentHint')}</p>
          <Textarea
            value={commentValue}
            onChange={(event) => setGroupComment(event.target.value)}
            onBlur={() => saveGroupComment.mutate(commentValue || null)}
            placeholder={t('plan.groupCommentPlaceholder')}
            rows={3}
            className="rounded-xl"
            readOnly={!plan.editable}
          />
        </div>
      )}

      {plan.editable && (
        <Button
          data-tour="plan-add"
          className="h-12 rounded-xl font-bold"
          onClick={() => setAddOpen(true)}
        >
          <Plus className="size-4" />
          {t('plan.addExercise')}
        </Button>
      )}

      <BottomSheet
        open={addOpen}
        onOpenChange={setAddOpen}
        title={t('plan.addExercise')}
        className="h-[85dvh]"
      >
        <ExerciseList onPick={(exercise: ExerciseResponse) => addItem.mutate(exercise.id)} />
      </BottomSheet>

      <BottomSheet open={cancelOpen} onOpenChange={setCancelOpen} title={t('clientCal.cancelTitle')}>
        <div className="flex flex-col gap-3 pb-2">
          <p className="text-sm text-muted-foreground">{t('clientCal.cancelInWindow')}</p>
          <p className="text-sm text-muted-foreground">{t('clientCal.cancelOutWindow')}</p>
          <Button
            variant="destructive"
            className="h-12 rounded-xl font-bold"
            disabled={cancelSession.isPending}
            onClick={() => cancelSession.mutate()}
          >
            {t('clientCal.cancelConfirm')}
          </Button>
        </div>
      </BottomSheet>
    </div>
  );
}

function PlanHeader({ plan, onBack }: { plan: SessionPlanResponse; onBack: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="flex items-center gap-2">
      <Button variant="ghost" size="icon" onClick={onBack} aria-label={t('common.back')}>
        <ArrowLeft className="size-5" />
      </Button>
      <div className="min-w-0">
        <h1 className="text-lg font-extrabold">
          {plan.editable ? t('plan.title') : t('plan.titleClient')}
        </h1>
        <p className="truncate text-xs text-muted-foreground">
          {plan.participants.map((participant) => participant.name).join(', ')} ·{' '}
          {formatDayMonth(new Date(plan.startsAt))}, {formatTime(new Date(plan.startsAt))}
        </p>
      </div>
    </div>
  );
}
