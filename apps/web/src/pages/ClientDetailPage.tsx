import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { ArrowLeft, CalendarPlus, Trash2 } from 'lucide-react';
import type {
  ClientDetailResponse,
  NoteCategory,
  TrainerSettingsResponse,
} from '@fitness/shared';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { BottomSheet } from '@/components/BottomSheet';
import { InitialsAvatar } from '@/components/InitialsAvatar';
import { Stepper } from '@/components/Stepper';
import { ProgressView } from '@/components/ProgressView';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { cn } from '@/lib/utils';

const NOTE_CATEGORIES: NoteCategory[] = ['health', 'nutrition', 'other'];

function IntakeSection({ client }: { client: ClientDetailResponse }) {
  const { t } = useTranslation();
  const experienceLabel = client.intake?.experienceLevel
    ? t(
        `client.experience${client.intake.experienceLevel.charAt(0).toUpperCase()}${client.intake.experienceLevel.slice(1)}`,
      )
    : null;
  return (
    <section className="rounded-xl bg-card p-4 shadow-sm">
      <h2 className="pb-2 text-xs font-bold uppercase tracking-wide text-muted-foreground">
        {t('client.intakeTitle')}
      </h2>
      <div className="flex flex-col gap-3 text-sm">
        <div>
          <p className="text-xs text-muted-foreground">{t('client.goals')}</p>
          <p className="font-medium">{client.goal || client.intake?.goals || t('common.emptyDash')}</p>
        </div>
        <div>
          <p className="text-xs text-muted-foreground">{t('client.healthRestrictions')}</p>
          <p className="font-medium">{client.intake?.healthRestrictions || t('common.emptyDash')}</p>
        </div>
        <div>
          <p className="text-xs text-muted-foreground">{t('client.experience')}</p>
          <p className="font-medium">{experienceLabel ?? t('common.emptyDash')}</p>
        </div>
      </div>
    </section>
  );
}

function ApproveWizard({ client }: { client: ClientDetailResponse }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [step, setStep] = useState<1 | 2>(1);

  const { data: settings } = useQuery({
    queryKey: ['trainer-settings'],
    queryFn: () => api<TrainerSettingsResponse>('/workspace/settings'),
  });
  const { data: availability } = useQuery({
    queryKey: ['client-availability', client.clientId],
    queryFn: () => api<{ slots: unknown[] }>(`/workspace/clients/${client.clientId}/availability`),
  });
  const hasAvailability = (availability?.slots.length ?? 0) > 0;

  const [planPerWeek, setPlanPerWeek] = useState(2);
  const [durationMin, setDurationMin] = useState(settings?.defaultSessionDurationMin ?? 60);
  const [pack, setPack] = useState(10);

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['client', client.clientId] });
    void queryClient.invalidateQueries({ queryKey: ['clients'] });
    void queryClient.invalidateQueries({ queryKey: ['calendar'] });
    void queryClient.invalidateQueries({ queryKey: ['drafts'] });
  };

  const doApprove = () =>
    api(`/workspace/clients/${client.clientId}/approve`, {
      method: 'POST',
      body: { planPerWeek, sessionDurationMin: durationMin, packSize: pack },
    });

  const approve = useMutation({
    mutationFn: doApprove,
    onSuccess: () => {
      invalidate();
      toast.success(t('approve.accepted'));
    },
    onError: () => toast.error(t('common.error')),
  });

  const approveAndPlan = useMutation({
    mutationFn: async () => {
      await doApprove();
      const monday = new Date();
      monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
      const weekStart = `${monday.getFullYear()}-${String(monday.getMonth() + 1).padStart(2, '0')}-${String(monday.getDate()).padStart(2, '0')}`;
      await api('/workspace/plan-week', { method: 'POST', body: { weekStart } });
    },
    onSuccess: () => {
      invalidate();
      toast.success(t('approve.accepted'));
    },
    onError: () => toast.error(t('common.error')),
  });

  const reject = useMutation({
    mutationFn: () => api(`/workspace/clients/${client.clientId}`, { method: 'DELETE' }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['clients'] });
      toast.success(t('approve.rejected'));
      navigate('/clients', { replace: true });
    },
    onError: () => toast.error(t('common.error')),
  });

  if (step === 1) {
    return (
      <>
        <p className="text-xs font-bold uppercase tracking-wide text-tint-tx">
          {t('approve.title')} · {t('approve.stepOf', { n: 1 })}
        </p>
        <IntakeSection client={client} />
        <div className="flex flex-col gap-2">
          <Button className="h-12 rounded-xl font-bold" onClick={() => setStep(2)}>
            {t('approve.next')}
          </Button>
          <Button
            variant="outline"
            className="h-12 rounded-xl font-bold text-bad"
            onClick={() => reject.mutate()}
            disabled={reject.isPending}
          >
            {t('approve.reject')}
          </Button>
        </div>
      </>
    );
  }

  return (
    <section className="flex flex-col gap-4 rounded-xl bg-card p-4 shadow-sm">
      <div className="flex items-center justify-between">
        <h2 className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
          {t('approve.step2')}
        </h2>
        <span className="text-xs font-bold text-tint-tx">{t('approve.stepOf', { n: 2 })}</span>
      </div>
      <div className="flex items-center justify-between">
        <span className="text-sm font-bold">{t('approve.planPerWeek')}</span>
        <Stepper value={planPerWeek} min={1} max={7} onChange={setPlanPerWeek} />
      </div>
      <div className="flex items-center justify-between">
        <span className="text-sm font-bold">{t('approve.duration')}</span>
        <Stepper value={durationMin} min={30} max={240} step={30} onChange={setDurationMin} />
      </div>
      <div className="flex items-center justify-between">
        <span className="text-sm font-bold">{t('approve.pack')}</span>
        <Stepper value={pack} min={0} max={200} onChange={setPack} />
      </div>
      <p className="text-xs text-muted-foreground">{t('approve.packHint')}</p>
      <Button
        className="h-12 rounded-xl font-bold"
        onClick={() => approveAndPlan.mutate()}
        disabled={!hasAvailability || approveAndPlan.isPending || approve.isPending}
      >
        {t('approve.acceptAndPlan')}
      </Button>
      <Button
        variant="outline"
        className="h-12 rounded-xl font-bold"
        onClick={() => approve.mutate()}
        disabled={approve.isPending || approveAndPlan.isPending}
      >
        {t('approve.acceptLater')}
      </Button>
      {!hasAvailability && (
        <p className="text-xs text-warn">{t('approve.noAvailability')}</p>
      )}
      <Button
        variant="ghost"
        className="font-bold text-muted-foreground"
        onClick={() => setStep(1)}
      >
        {t('approve.backToIntake')}
      </Button>
    </section>
  );
}

function TrainingSection({ client }: { client: ClientDetailResponse }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const invalidate = () =>
    void queryClient.invalidateQueries({ queryKey: ['client', client.clientId] });

  const patch = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      api(`/workspace/clients/${client.clientId}`, { method: 'PATCH', body }),
    onSuccess: invalidate,
    onError: () => toast.error(t('common.error')),
  });

  return (
    <section className="flex flex-col gap-4 rounded-xl bg-card p-4 shadow-sm">
      <div className="flex items-center justify-between">
        <h2 className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
          {t('client.trainingTitle')}
        </h2>
        <span className="rounded-full bg-tint px-2.5 py-1 text-xs font-bold text-tint-tx">
          {t('client.weekProgress', { done: client.doneThisWeek, plan: client.planPerWeek })}
        </span>
      </div>
      <div className="-mt-2 h-1.5 overflow-hidden rounded-full bg-surf-2">
        <div
          className="h-full rounded-full bg-ok transition-[width]"
          style={{
            width: `${Math.min(100, Math.round((client.doneThisWeek / Math.max(1, client.planPerWeek)) * 100))}%`,
          }}
        />
      </div>

      <div className="flex items-center justify-between">
        <div>
          <p className="text-sm font-bold">{t('client.planPerWeek')}</p>
          <p className="text-xs text-muted-foreground">{t('client.planHint')}</p>
        </div>
        <Stepper
          value={client.planPerWeek}
          min={1}
          max={7}
          onChange={(value) => patch.mutate({ planPerWeek: value })}
        />
      </div>

      <div className="flex items-center justify-between">
        <div>
          <p className="text-sm font-bold">{t('client.packSize')}</p>
          <p className="text-xs text-muted-foreground">{t('client.packHint')}</p>
        </div>
        <Stepper
          value={client.packTotal}
          min={0}
          max={200}
          onChange={(value) => patch.mutate({ packTotal: value })}
        />
      </div>

      {client.packTotal > 0 && (
        <div className="flex items-center justify-between rounded-xl bg-surf-2 px-3 py-2">
          <span className="text-xs font-bold text-muted-foreground">
            {t('client.packLeftOf', { remaining: client.packRemaining, total: client.packTotal })}
          </span>
          <Stepper
            value={client.packRemaining}
            min={0}
            max={client.packTotal}
            onChange={(value) => patch.mutate({ packRemaining: value })}
          />
        </div>
      )}

      {client.packRemaining <= 2 && (
        <div className="rounded-xl bg-warn-tint p-3">
          <p className="text-xs font-semibold text-warn">
            {t(client.packRemaining === 0 ? 'client.packEmptyHint' : 'client.packLowHint')}
          </p>
        </div>
      )}

      <Button className="h-12 rounded-xl font-bold" asChild>
        <Link to={`/clients/${client.clientId}/book`}>
          <CalendarPlus className="size-4" />
          {t('client.bookButton')}
        </Link>
      </Button>
    </section>
  );
}

function ProgressSection({ client }: { client: ClientDetailResponse }) {
  return <ProgressView clientId={client.clientId} />;
}

function NotesSection({ client }: { client: ClientDetailResponse }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [noteBody, setNoteBody] = useState('');
  const [noteCategory, setNoteCategory] = useState<NoteCategory>('health');

  const invalidate = () =>
    void queryClient.invalidateQueries({ queryKey: ['client', client.clientId] });

  const addNote = useMutation({
    mutationFn: () =>
      api(`/workspace/clients/${client.clientId}/notes`, {
        method: 'POST',
        body: { category: noteCategory, body: noteBody.trim() },
      }),
    onSuccess: () => {
      setNoteBody('');
      invalidate();
    },
    onError: () => toast.error(t('common.error')),
  });

  const deleteNote = useMutation({
    mutationFn: (noteId: string) => api(`/workspace/notes/${noteId}`, { method: 'DELETE' }),
    onSuccess: invalidate,
    onError: () => toast.error(t('common.error')),
  });

  const categoryLabel = (category: NoteCategory) =>
    t(`client.noteCategory${category.charAt(0).toUpperCase()}${category.slice(1)}`);

  return (
    <section className="rounded-xl bg-card p-4 shadow-sm">
      <h2 className="pb-2 text-xs font-bold uppercase tracking-wide text-muted-foreground">
        {t('client.notesTitle')}
      </h2>
      <div className="flex flex-col gap-2 pb-4">
        <div className="flex gap-1.5">
          {NOTE_CATEGORIES.map((category) => (
            <button
              key={category}
              type="button"
              onClick={() => setNoteCategory(category)}
              className={cn(
                'min-h-9 rounded-full px-3.5 text-xs font-bold transition-colors',
                noteCategory === category ? 'bg-tint text-tint-tx' : 'bg-surf-2 text-muted-foreground',
              )}
            >
              {categoryLabel(category)}
            </button>
          ))}
        </div>
        <Textarea
          value={noteBody}
          onChange={(event) => setNoteBody(event.target.value)}
          placeholder={t('client.notePlaceholder')}
          rows={3}
          className="rounded-xl"
        />
        <Button
          size="sm"
          className="self-start rounded-full font-bold"
          disabled={noteBody.trim().length === 0 || addNote.isPending}
          onClick={() => addNote.mutate()}
        >
          {t('client.addNote')}
        </Button>
      </div>

      {client.notes.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('client.notesEmpty')}</p>
      ) : (
        client.notes.map((note) => (
          <div key={note.id} className="border-b border-border py-3 last:border-b-0">
            <div className="flex items-center justify-between pb-1">
              <div className="flex items-center gap-2">
                <Badge className="rounded-full bg-tint font-bold text-tint-tx">
                  {categoryLabel(note.category)}
                </Badge>
                <span className="text-xs text-muted-foreground">{formatDate(note.createdAt)}</span>
              </div>
              <Button
                variant="ghost"
                size="icon"
                className="size-8"
                onClick={() => deleteNote.mutate(note.id)}
                aria-label={t('common.delete')}
              >
                <Trash2 className="size-4" />
              </Button>
            </div>
            <p className="whitespace-pre-wrap text-sm">{note.body}</p>
          </div>
        ))
      )}
    </section>
  );
}

export default function ClientDetailPage() {
  const { t } = useTranslation();
  const { clientId } = useParams<{ clientId: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [kickSheetOpen, setKickSheetOpen] = useState(false);

  const { data: client, isError } = useQuery({
    queryKey: ['client', clientId],
    queryFn: () => api<ClientDetailResponse>(`/workspace/clients/${clientId}`),
  });

  const kick = useMutation({
    mutationFn: () => api(`/workspace/clients/${clientId}`, { method: 'DELETE' }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['clients'] });
      toast.success(t('client.kicked'));
      navigate('/clients', { replace: true });
    },
    onError: () => toast.error(t('common.error')),
  });

  if (isError) {
    return <p className="py-10 text-center text-sm text-muted-foreground">{t('common.notFound')}</p>;
  }
  if (!client) {
    return (
      <div className="flex flex-col gap-3">
        <Skeleton className="h-14" />
        <Skeleton className="h-40" />
        <Skeleton className="h-56" />
      </div>
    );
  }

  const isNew = client.status === 'new';

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-2">
        <Button
          variant="ghost"
          size="icon"
          onClick={() => navigate(-1)}
          aria-label={t('common.back')}
        >
          <ArrowLeft className="size-5" />
        </Button>
        <InitialsAvatar name={client.name} className="size-10 text-xs" />
        <div className="min-w-0">
          <h1 className="truncate text-lg font-extrabold">{client.name}</h1>
          <p className="truncate text-xs text-muted-foreground">{client.email}</p>
        </div>
      </div>

      {isNew ? (
        <ApproveWizard client={client} />
      ) : (
        <>
          <IntakeSection client={client} />
          <TrainingSection client={client} />
          <ProgressSection client={client} />
          <NotesSection client={client} />
          <Button
            variant="outline"
            className="text-bad"
            onClick={() => setKickSheetOpen(true)}
          >
            {t('client.kick')}
          </Button>
        </>
      )}

      <BottomSheet
        open={kickSheetOpen}
        onOpenChange={setKickSheetOpen}
        title={t('client.kickConfirmTitle')}
        description={t('client.kickConfirmText', { name: client.name })}
      >
        <div className="flex flex-col gap-2 pb-2">
          <Button
            variant="destructive"
            className="h-12 rounded-xl font-bold"
            onClick={() => kick.mutate()}
            disabled={kick.isPending}
          >
            {t('client.kickConfirm')}
          </Button>
          <Button
            variant="outline"
            className="h-12 rounded-xl font-bold"
            onClick={() => setKickSheetOpen(false)}
          >
            {t('common.cancel')}
          </Button>
        </div>
      </BottomSheet>
    </div>
  );
}
