import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { ChevronRight, LogOut } from 'lucide-react';
import type { TrainerLinkItem } from '@fitness/shared';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { BottomSheet } from '@/components/BottomSheet';
import { InitialsAvatar } from '@/components/InitialsAvatar';
import { RestartTour } from '@/components/RestartTour';
import { LanguageToggle } from '@/components/LanguageToggle';
import { ThemeToggle } from '@/components/ThemeToggle';
import { api } from '@/lib/api';
import { authClient } from '@/lib/auth-client';
import { formatDate } from '@/lib/format';
import { useActiveRole } from '@/lib/role';
import { cn } from '@/lib/utils';

function HealthCard({ initial }: { initial: string | null }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(initial ?? '');

  const save = useMutation({
    mutationFn: () =>
      api('/me/health', { method: 'PATCH', body: { healthRestrictions: value.trim() || null } }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['my-trainers'] });
      setOpen(false);
      toast.success(t('profile.saved'));
    },
    onError: () => toast.error(t('common.error')),
  });

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex flex-col gap-1.5 rounded-xl bg-card p-4 text-left shadow-sm"
      >
        <div className="flex items-center gap-2">
          <span className="flex-1 text-xs font-bold uppercase tracking-wide text-muted-foreground">
            {t('profile.health')}
          </span>
          <span className="text-xs font-bold text-tint-tx">{t('common.edit')}</span>
        </div>
        {initial ? (
          <p className="text-sm leading-relaxed">{initial}</p>
        ) : (
          <p className="text-xs text-muted-foreground">{t('profile.healthHint')}</p>
        )}
      </button>

      <BottomSheet
        open={open}
        onOpenChange={setOpen}
        title={t('profile.health')}
        description={t('profile.healthHint')}
      >
        <div className="flex flex-col gap-3 pb-2">
          <Textarea
            value={value}
            onChange={(event) => setValue(event.target.value)}
            placeholder={t('profile.healthPlaceholder')}
            rows={4}
            className="rounded-xl"
          />
          <Button
            className="h-12 rounded-xl font-bold"
            disabled={save.isPending}
            onClick={() => save.mutate()}
          >
            {t('common.save')}
          </Button>
        </div>
      </BottomSheet>
    </>
  );
}

function TrainerCard({ trainer }: { trainer: TrainerLinkItem }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [goalOpen, setGoalOpen] = useState(false);
  const [goal, setGoal] = useState(trainer.goal ?? '');

  const invalidate = () => void queryClient.invalidateQueries({ queryKey: ['my-trainers'] });

  const saveGoal = useMutation({
    mutationFn: () =>
      api(`/me/trainers/${trainer.trainerId}/goal`, {
        method: 'PATCH',
        body: { goal: goal.trim() || null },
      }),
    onSuccess: () => {
      setGoalOpen(false);
      invalidate();
    },
    onError: () => toast.error(t('common.error')),
  });

  const renew = useMutation({
    mutationFn: () => api(`/me/trainers/${trainer.trainerId}/renew`, { method: 'POST' }),
    onSuccess: () => toast.success(t('profile.renewRequested')),
    onError: () => toast.error(t('common.error')),
  });

  const ended = trainer.packRemaining <= 0;
  const pct =
    trainer.packTotal > 0
      ? Math.min(100, Math.round((trainer.packRemaining / trainer.packTotal) * 100))
      : 0;
  const leftColor = ended ? 'text-bad' : trainer.packRemaining <= 2 ? 'text-warn' : 'text-ok';

  return (
    <section className="flex flex-col gap-3 rounded-xl bg-card p-4 shadow-sm">
      <div className="flex items-center gap-3">
        <InitialsAvatar name={trainer.name} className="size-10 text-xs" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-bold">{trainer.name}</p>
          <p className="truncate text-xs text-muted-foreground">
            {trainer.spec ?? t('home.since', { date: formatDate(trainer.joinedAt) })}
          </p>
        </div>
      </div>

      {/* My goal for this trainer — tap to edit */}
      <button
        type="button"
        onClick={() => setGoalOpen(true)}
        className="flex flex-col gap-1 rounded-xl bg-surf-2 p-3 text-left"
      >
        <div className="flex items-center gap-2">
          <span className="flex-1 text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
            {t('profile.goal')}
          </span>
          <span className="text-xs font-bold text-tint-tx">{t('common.edit')}</span>
        </div>
        {trainer.goal ? (
          <p className="text-sm font-semibold leading-snug">{trainer.goal}</p>
        ) : (
          <p className="text-xs text-muted-foreground">{t('profile.goalEmpty')}</p>
        )}
      </button>

      {/* Abonement */}
      <div data-tour="profile-pack" className="flex flex-col gap-2">
        <div className="flex items-baseline gap-2">
          <span className="flex-1 text-xs font-bold">{t('profile.pack')}</span>
          <span className={cn('text-sm font-extrabold tabular-nums', leftColor)}>
            {trainer.packTotal > 0
              ? t('client.packLeftOf', {
                  remaining: trainer.packRemaining,
                  total: trainer.packTotal,
                })
              : t('profile.packEnded')}
          </span>
        </div>
        {trainer.packTotal > 0 && (
          <div className="h-1.5 overflow-hidden rounded-full bg-surf-2">
            <div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
          </div>
        )}
        <div className="flex items-center gap-2">
          <span className="flex-1 text-xs text-muted-foreground">
            {ended ? t('profile.packEnded') : t('profile.packBought', { total: trainer.packTotal })}
          </span>
          {ended && (
            <Button
              size="sm"
              className="rounded-full font-bold"
              onClick={() => renew.mutate()}
              disabled={renew.isPending}
            >
              {t('profile.renew')}
            </Button>
          )}
        </div>
      </div>

      <BottomSheet open={goalOpen} onOpenChange={setGoalOpen} title={t('profile.goal')}>
        <div className="flex flex-col gap-3 pb-2">
          <Textarea
            value={goal}
            onChange={(event) => setGoal(event.target.value)}
            placeholder={t('profile.goalPlaceholder')}
            rows={3}
            className="rounded-xl"
          />
          <Button
            className="h-12 rounded-xl font-bold"
            disabled={saveGoal.isPending}
            onClick={() => saveGoal.mutate()}
          >
            {t('common.save')}
          </Button>
        </div>
      </BottomSheet>
    </section>
  );
}

export default function ProfilePage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { data: session } = authClient.useSession();
  const { isBoth, switchTo } = useActiveRole();
  const [becomeOpen, setBecomeOpen] = useState(false);

  const { data: trainers } = useQuery({
    queryKey: ['my-trainers'],
    queryFn: () => api<TrainerLinkItem[]>('/me/trainers'),
  });

  const becomeTrainer = useMutation({
    mutationFn: () => authClient.updateUser({ role: 'both' }),
    onSuccess: () => {
      setBecomeOpen(false);
      switchTo('trainer');
      navigate('/', { replace: true });
      toast.success(t('profile.becameTrainer'));
    },
    onError: () => toast.error(t('common.error')),
  });

  const logout = async () => {
    await authClient.signOut();
    navigate('/login', { replace: true });
  };

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-extrabold">{t('profile.title')}</h1>

      <section className="flex items-center gap-3 rounded-xl bg-card p-4 shadow-sm">
        <InitialsAvatar name={session?.user.name ?? '?'} />
        <div className="min-w-0">
          <p className="truncate font-bold">{session?.user.name}</p>
          <p className="truncate text-xs text-muted-foreground">
            {t('profile.roleClient', { count: trainers?.length ?? 0 })}
          </p>
        </div>
      </section>

      <HealthCard initial={trainers?.[0]?.healthRestrictions ?? null} key={trainers?.[0]?.healthRestrictions ?? 'empty'} />

      {trainers && trainers.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
            {t('profile.trainers')}
          </h2>
          {trainers.map((trainer) => (
            <TrainerCard key={trainer.linkId} trainer={trainer} />
          ))}
        </section>
      )}

      {isBoth ? (
        <button
          type="button"
          onClick={() => {
            switchTo('trainer');
            navigate('/', { replace: true });
          }}
          className="flex min-h-12 items-center gap-3 rounded-xl bg-card px-4 py-3 text-left shadow-sm"
        >
          <span className="flex-1 text-sm font-bold">{t('profile.switchToTrainer')}</span>
          <ChevronRight className="size-4 text-muted-foreground" />
        </button>
      ) : (
        <button
          type="button"
          onClick={() => setBecomeOpen(true)}
          className="flex min-h-12 items-center gap-3 rounded-xl bg-card px-4 py-3 text-left shadow-sm"
        >
          <span className="flex-1 text-sm font-bold">{t('profile.becomeTrainer')}</span>
          <ChevronRight className="size-4 text-muted-foreground" />
        </button>
      )}

      <RestartTour />

      <LanguageToggle />

      <ThemeToggle />

      <Button variant="outline" onClick={logout} className="text-bad">
        <LogOut className="size-4" />
        {t('profile.logout')}
      </Button>

      <BottomSheet
        open={becomeOpen}
        onOpenChange={setBecomeOpen}
        title={t('profile.becomeTrainer')}
        description={t('profile.becomeTrainerHint')}
      >
        <div className="flex flex-col gap-3 pb-2">
          <Button
            className="h-12 rounded-xl font-bold"
            disabled={becomeTrainer.isPending}
            onClick={() => becomeTrainer.mutate()}
          >
            {t('profile.becomeTrainerConfirm')}
          </Button>
        </div>
      </BottomSheet>
    </div>
  );
}
