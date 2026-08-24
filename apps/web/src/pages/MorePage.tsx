import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { ChevronRight, Dumbbell, LogOut, X } from 'lucide-react';
import type {
  ClientListItem,
  GymResponse,
  TrainerSettingsResponse,
  WorkHoursResponse,
  WorkSlot,
} from '@fitness/shared';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Stepper } from '@/components/Stepper';
import { InitialsAvatar } from '@/components/InitialsAvatar';
import { BottomSheet } from '@/components/BottomSheet';
import { RestartTour } from '@/components/RestartTour';
import { ApiError, api } from '@/lib/api';
import { authClient } from '@/lib/auth-client';
import { LANGUAGES, LANGUAGE_LABELS } from '@/i18n';
import { useLanguageSwitch } from '@/lib/language';
import { useActiveRole } from '@/lib/role';
import { applyTheme, getTheme, type Theme } from '@/lib/theme';
import { formatMinutes, isoDateOf, slotsFromApi, weekStartOf, weekdayShortByIndex } from '@/lib/time';
import { cn } from '@/lib/utils';

const THEME_OPTIONS: { value: Theme; label: 'themeLight' | 'themeDark' | 'themeSystem' }[] = [
  { value: 'light', label: 'themeLight' },
  { value: 'dark', label: 'themeDark' },
  { value: 'system', label: 'themeSystem' },
];

/** Compact recurring-hours summary: "Mon 10:00–18:00 · Tue 10:00–18:00 · …". */
function workSummary(template: WorkSlot[] | undefined, none: string): string {
  if (!template || template.length === 0) return none;
  const byDay = new Map<number, { start: number; end: number }>();
  for (const slot of template) {
    const cur = byDay.get(slot.weekday);
    if (cur) {
      cur.start = Math.min(cur.start, slot.startMin);
      cur.end = Math.max(cur.end, slot.endMin);
    } else {
      byDay.set(slot.weekday, { start: slot.startMin, end: slot.endMin });
    }
  }
  const parts: string[] = [];
  for (let day = 0; day < 7; day += 1) {
    const range = byDay.get(day);
    if (range)
      parts.push(
        `${weekdayShortByIndex(day)} ${formatMinutes(range.start)}–${formatMinutes(range.end)}`,
      );
  }
  return parts.length > 0 ? parts.join(' · ') : none;
}

export default function MorePage() {
  const { t, i18n } = useTranslation();
  const switchLanguage = useLanguageSwitch();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { data: session } = authClient.useSession();
  const { isTrainer, isBoth, switchTo } = useActiveRole();
  const [weekStartIso] = useState(() => isoDateOf(weekStartOf(new Date())));
  const [theme, setThemeState] = useState<Theme>(getTheme());
  const [gymName, setGymName] = useState('');
  const [gymAddr, setGymAddr] = useState('');
  const [reassignFrom, setReassignFrom] = useState<GymResponse | null>(null);

  const { data: settings } = useQuery({
    queryKey: ['trainer-settings'],
    queryFn: () => api<TrainerSettingsResponse>('/workspace/settings'),
    enabled: isTrainer,
  });
  const { data: clients } = useQuery({
    queryKey: ['clients'],
    queryFn: () => api<ClientListItem[]>('/workspace/clients'),
    enabled: isTrainer,
  });
  // Slot caches under ['work-hours', …] always hold LOCAL wall-clock (API is UTC).
  const { data: workHours } = useQuery({
    queryKey: ['work-hours', weekStartIso],
    queryFn: async () => {
      const response = await api<WorkHoursResponse>(
        `/workspace/work-hours?weekStart=${weekStartIso}`,
      );
      return {
        template: slotsFromApi(response.template),
        override: response.override ? slotsFromApi(response.override) : null,
        effective: slotsFromApi(response.effective),
      } satisfies WorkHoursResponse;
    },
    enabled: isTrainer,
  });
  const { data: gyms } = useQuery({
    queryKey: ['gyms'],
    queryFn: () => api<GymResponse[]>('/workspace/gyms'),
    enabled: isTrainer,
  });

  const saveSettings = useMutation({
    mutationFn: (body: {
      cancellationWindowHours?: number;
      defaultSessionDurationMin?: number;
      spec?: string | null;
    }) => api<TrainerSettingsResponse>('/workspace/settings', { method: 'PATCH', body }),
    onSuccess: (data) => {
      // Silent autosave — no per-tap toast spam.
      queryClient.setQueryData(['trainer-settings'], data);
    },
    onError: () => toast.error(t('common.error')),
  });

  const createGym = useMutation({
    mutationFn: () =>
      api('/workspace/gyms', {
        method: 'POST',
        body: { name: gymName.trim(), address: gymAddr.trim() || undefined },
      }),
    onSuccess: () => {
      setGymName('');
      setGymAddr('');
      void queryClient.invalidateQueries({ queryKey: ['gyms'] });
      toast.success(t('gyms.added'));
    },
    onError: () => toast.error(t('common.error')),
  });
  const removeGym = useMutation({
    mutationFn: (id: string) => api(`/workspace/gyms/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['gyms'] });
      toast.success(t('gyms.deleted'));
    },
    onError: (error, id) => {
      // Gym still holds upcoming sessions → prompt to reassign them first.
      if (error instanceof ApiError && error.code === 'GYM_HAS_BOOKINGS') {
        setReassignFrom((gyms ?? []).find((gym) => gym.id === id) ?? null);
      } else {
        toast.error(t('common.error'));
      }
    },
  });
  const reassignGym = useMutation({
    mutationFn: ({ fromId, toId }: { fromId: string; toId: string }) =>
      api(`/workspace/gyms/${fromId}/reassign`, { method: 'POST', body: { targetGymId: toId } }),
    onSuccess: (_data, { fromId }) => {
      void queryClient.invalidateQueries({ queryKey: ['gyms'] });
      void queryClient.invalidateQueries({ queryKey: ['calendar'] });
      setReassignFrom(null);
      removeGym.mutate(fromId);
      toast.success(t('gyms.reassigned'));
    },
    onError: () => toast.error(t('common.error')),
  });

  const setTheme = (next: Theme) => {
    applyTheme(next);
    setThemeState(next);
  };

  const logout = async () => {
    await authClient.signOut();
    navigate('/login', { replace: true });
  };

  const cwh = settings?.cancellationWindowHours ?? 12;
  const dur = settings?.defaultSessionDurationMin ?? 60;

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-extrabold">{t('more.title')}</h1>

      <section className="flex items-center gap-3 rounded-xl border border-border bg-card p-4">
        <InitialsAvatar name={session?.user.name ?? '?'} />
        <div className="min-w-0 flex-1">
          <p className="truncate font-bold">{session?.user.name}</p>
          <p className="truncate text-xs text-muted-foreground">{session?.user.email}</p>
          <p className="pt-0.5 text-xs font-semibold text-tint-tx">
            {isTrainer
              ? `${t('more.roleTrainer')} · ${t('home.clientsCount', { count: clients?.length ?? 0 })}`
              : t('more.roleClient')}
          </p>
        </div>
      </section>

      {isBoth && (
        <button
          type="button"
          onClick={() => {
            switchTo('client');
            navigate('/', { replace: true });
          }}
          className="flex min-h-12 items-center gap-3 rounded-xl border border-border bg-card px-4 py-3 text-left"
        >
          <span className="flex-1 text-sm font-bold">{t('more.switchToClient')}</span>
          <ChevronRight className="size-4 text-muted-foreground" />
        </button>
      )}

      {isTrainer && settings && (
        <section className="overflow-hidden rounded-xl border border-border bg-card">
          <div className="flex flex-col gap-1.5 border-b border-border px-4 py-3">
            <p className="text-sm font-bold">{t('more.specTitle')}</p>
            <Input
              defaultValue={settings.spec ?? ''}
              onBlur={(event) => {
                const next = event.target.value.trim() || null;
                if (next !== (settings.spec ?? null)) saveSettings.mutate({ spec: next });
              }}
              placeholder={t('more.specPlaceholder')}
              maxLength={120}
              className="h-10 rounded-lg bg-surf-2"
            />
          </div>
          <div
            data-tour="cancel-window"
            className="flex items-center gap-3 border-b border-border px-4 py-3"
          >
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold">{t('more.cancelWindowTitle')}</p>
              <p className="text-xs text-muted-foreground">{t('more.cancelWindowSub')}</p>
            </div>
            <Stepper
              value={cwh}
              min={1}
              max={48}
              onChange={(v) =>
                saveSettings.mutate({ cancellationWindowHours: v, defaultSessionDurationMin: dur })
              }
              format={(v) => t('settings.hours', { count: v })}
            />
          </div>
          <div className="flex items-center gap-3 border-b border-border px-4 py-3">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold">{t('more.durationTitle')}</p>
              <p className="text-xs text-muted-foreground">{t('more.durationSub')}</p>
            </div>
            <Stepper
              value={dur}
              min={30}
              max={240}
              step={30}
              onChange={(v) =>
                saveSettings.mutate({ cancellationWindowHours: cwh, defaultSessionDurationMin: v })
              }
              format={(v) => t('booking.minutes', { count: v })}
            />
          </div>
          <div className="flex items-center gap-3 px-4 py-3">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold">{t('more.languageTitle')}</p>
            </div>
            <div className="flex gap-1 rounded-xl bg-surf-2 p-1">
              {LANGUAGES.map((language) => (
                <button
                  key={language}
                  type="button"
                  onClick={() => switchLanguage(language)}
                  className={cn(
                    'min-h-8 rounded-lg px-2.5 text-xs font-bold transition-colors',
                    i18n.resolvedLanguage === language
                      ? 'bg-card text-tint-tx shadow-sm'
                      : 'text-muted-foreground',
                  )}
                >
                  {LANGUAGE_LABELS[language]}
                </button>
              ))}
            </div>
          </div>
          <div className="flex items-center gap-3 px-4 py-3">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold">{t('more.themeTitle')}</p>
            </div>
            <div className="flex gap-1 rounded-xl bg-surf-2 p-1">
              {THEME_OPTIONS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => setTheme(option.value)}
                  className={cn(
                    'min-h-8 rounded-lg px-2.5 text-xs font-bold transition-colors',
                    theme === option.value
                      ? 'bg-card text-tint-tx shadow-sm'
                      : 'text-muted-foreground',
                  )}
                >
                  {t(`more.${option.label}`)}
                </button>
              ))}
            </div>
          </div>
        </section>
      )}

      {isTrainer && (
        <Link
          to="/work-hours"
          className="flex items-center gap-3 rounded-xl border border-border bg-card px-4 py-3"
        >
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold">{t('more.workHours')}</p>
            <p className="truncate text-xs text-muted-foreground">
              {workSummary(workHours?.template, t('more.workSummaryNone'))}
            </p>
          </div>
          <ChevronRight className="size-5 shrink-0 text-muted-foreground" />
        </Link>
      )}

      {isTrainer && (
        <section className="overflow-hidden rounded-xl border border-border bg-card">
          <div className="border-b border-border px-4 py-3">
            <span className="text-sm font-bold">{t('more.gyms')}</span>
          </div>
          <div className="flex flex-col gap-2 border-b border-border px-4 py-2.5">
            <Input
              value={gymName}
              onChange={(event) => setGymName(event.target.value)}
              placeholder={t('more.gymName')}
              maxLength={60}
              className="h-10 rounded-lg bg-surf-2"
            />
            <div className="flex gap-2">
              <Input
                value={gymAddr}
                onChange={(event) => setGymAddr(event.target.value)}
                placeholder={t('gyms.addrPlaceholder')}
                maxLength={120}
                className="h-10 rounded-lg bg-surf-2"
              />
              <Button
                className="h-10 shrink-0 rounded-lg font-bold"
                disabled={gymName.trim().length === 0 || createGym.isPending}
                onClick={() => createGym.mutate()}
              >
                {t('gyms.add')}
              </Button>
            </div>
          </div>
          {(gyms ?? []).map((gym) => (
            <div
              key={gym.id}
              className="flex items-center gap-3 border-b border-border px-4 py-2.5 last:border-b-0"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-bold">{gym.name}</p>
                {gym.address && (
                  <p className="truncate text-xs text-muted-foreground">{gym.address}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => removeGym.mutate(gym.id)}
                aria-label={t('common.delete')}
                className="-mr-1 p-2 text-muted-foreground"
              >
                <X className="size-4" />
              </button>
            </div>
          ))}
        </section>
      )}

      <BottomSheet
        open={reassignFrom !== null}
        onOpenChange={(open) => !open && setReassignFrom(null)}
        title={t('gyms.reassignTitle')}
        description={t('gyms.reassignHint')}
      >
        <div className="flex flex-col gap-2 pb-2">
          {(gyms ?? []).filter((gym) => gym.id !== reassignFrom?.id).length === 0 ? (
            <p className="py-3 text-sm text-muted-foreground">{t('gyms.reassignEmpty')}</p>
          ) : (
            (gyms ?? [])
              .filter((gym) => gym.id !== reassignFrom?.id)
              .map((gym) => (
                <Button
                  key={gym.id}
                  variant="outline"
                  className="h-12 justify-start rounded-xl font-bold"
                  disabled={reassignGym.isPending || removeGym.isPending}
                  onClick={() =>
                    reassignFrom && reassignGym.mutate({ fromId: reassignFrom.id, toId: gym.id })
                  }
                >
                  {t('gyms.reassignTo', { name: gym.name })}
                </Button>
              ))
          )}
        </div>
      </BottomSheet>

      {isTrainer && (
        <Link
          to="/exercises"
          className="flex items-center gap-3 rounded-xl border border-border bg-card px-4 py-3"
        >
          <Dumbbell className="size-5 text-tint-tx" />
          <span className="flex-1 text-sm font-bold">{t('more.exercises')}</span>
          <ChevronRight className="size-5 text-muted-foreground" />
        </Link>
      )}

      <RestartTour />

      <Button variant="outline" onClick={logout} className="text-bad">
        <LogOut className="size-4" />
        {t('more.logout')}
      </Button>
    </div>
  );
}
