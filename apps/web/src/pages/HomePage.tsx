import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { addDays } from 'date-fns';
import { MapPin, Users } from 'lucide-react';
import type {
  BookingResponse,
  ClientBookingResponse,
  ClientListItem,
  TrainerLinkItem,
} from '@fitness/shared';
import { Button } from '@/components/ui/button';
import { BottomSheet } from '@/components/BottomSheet';
import { CancelRequests } from '@/components/CancelRequests';
import { EmptyState } from '@/components/EmptyState';
import { EventFeed } from '@/components/EventFeed';
import { InitialsAvatar } from '@/components/InitialsAvatar';
import { OutOfWorkBlock } from '@/components/OutOfWorkBlock';
import { TodayBoard, todayRange } from '@/components/home/TodayBoard';
import { api } from '@/lib/api';
import { authClient } from '@/lib/auth-client';
import { useActiveRole } from '@/lib/role';
import { formatDate } from '@/lib/format';
import { formatTime, formatWeekdayDayMonth } from '@/lib/time';
import { useNow } from '@/lib/useNow';
import { cn } from '@/lib/utils';
import i18n from '@/i18n';

function greetingKey(): string {
  const hour = new Date().getHours();
  if (hour >= 5 && hour < 12) return 'greeting.morning';
  if (hour >= 12 && hour < 18) return 'greeting.afternoon';
  return 'greeting.evening';
}

function todayLine(): string {
  const line = new Date().toLocaleDateString(i18n.language, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });
  return line.charAt(0).toUpperCase() + line.slice(1);
}

function TrainerHome() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [bookClient, setBookClient] = useState<ClientListItem | null>(null);
  const { data: clients } = useQuery({
    queryKey: ['clients'],
    queryFn: () => api<ClientListItem[]>('/workspace/clients'),
  });

  const newClients = (clients ?? []).filter((client) => client.status === 'new');
  const underPlan = (clients ?? []).filter(
    (client) => client.status === 'active' && client.doneThisWeek < client.planPerWeek,
  );

  return (
    <>
      <OutOfWorkBlock />
      <CancelRequests />
      {newClients.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="text-xs font-bold uppercase tracking-wide text-tint-tx">
            {t('home.newClients')}
          </h2>
          {newClients.map((client) => (
            <Link
              key={client.linkId}
              to={`/clients/${client.clientId}`}
              className="flex items-center gap-3 rounded-xl border border-tint-tx/40 bg-tint/40 p-3"
            >
              <InitialsAvatar name={client.name} />
              <span className="flex-1 truncate text-sm font-bold">{client.name}</span>
              <span className="rounded-full bg-primary px-3 py-1.5 text-xs font-bold text-primary-foreground">
                {t('clients.view')}
              </span>
            </Link>
          ))}
        </section>
      )}

      <TodayBoard />

      <EventFeed />

      {underPlan.length > 0 && (
        <section className="flex flex-col gap-2">
          <div className="flex items-baseline justify-between">
            <h2 className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
              {t('home.toBook')}
            </h2>
            <Link to="/clients" className="text-xs font-bold text-tint-tx">
              + {t('clients.invite')}
            </Link>
          </div>
          <div className="flex flex-col gap-1.5">
            {underPlan.map((client) => (
              <button
                key={client.linkId}
                type="button"
                onClick={() => setBookClient(client)}
                className="flex min-h-14 items-center gap-3 rounded-xl border border-border bg-card px-4 py-2.5 text-left"
              >
                <InitialsAvatar name={client.name} className="size-9 text-xs" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold">{client.name}</p>
                  <p
                    className={cn(
                      'text-xs font-semibold',
                      client.doneThisWeek === 0 ? 'text-bad' : 'text-warn',
                    )}
                  >
                    {t('home.underPlan', {
                      done: client.doneThisWeek,
                      total: client.planPerWeek,
                    })}
                  </p>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      <BottomSheet
        open={bookClient !== null}
        onOpenChange={(open) => !open && setBookClient(null)}
        title={bookClient?.name}
      >
        <div className="flex flex-col gap-2 pb-2">
          <Button
            className="h-12 rounded-xl font-bold"
            onClick={() => bookClient && navigate(`/clients/${bookClient.clientId}/book`)}
          >
            {t('home.book')}
          </Button>
          <Button
            variant="outline"
            className="h-12 rounded-xl font-bold"
            onClick={() => bookClient && navigate(`/clients/${bookClient.clientId}`)}
          >
            {t('home.openProfile')}
          </Button>
        </div>
      </BottomSheet>
    </>
  );
}

/** Trainer header suffix: " · N тренировок" from today's real bookings. */
function TodayCountSuffix() {
  const { t } = useTranslation();
  const now = useNow();
  const { from, to } = todayRange(now);
  const { data } = useQuery({
    queryKey: ['calendar', from],
    queryFn: () => api<BookingResponse[]>(`/workspace/calendar?from=${from}&to=${to}`),
  });
  const count = (data ?? []).filter((booking) => !booking.draft).length;
  if (count === 0) return null;
  return <> · {t('home.todayCount', { count })}</>;
}

function UpcomingSessions() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [cancelTarget, setCancelTarget] = useState<ClientBookingResponse | null>(null);
  const { data: bookings } = useQuery({
    queryKey: ['my-upcoming'],
    queryFn: () => {
      const from = new Date().toISOString();
      const to = addDays(new Date(), 14).toISOString();
      return api<ClientBookingResponse[]>(`/me/bookings?from=${from}&to=${to}`);
    },
  });

  const cancel = useMutation({
    mutationFn: (bookingId: string) =>
      api<{ canceled: boolean }>(`/me/bookings/${bookingId}/cancel`, { method: 'POST' }),
    onSuccess: (result) => {
      setCancelTarget(null);
      void queryClient.invalidateQueries({ queryKey: ['my-upcoming'] });
      void queryClient.invalidateQueries({ queryKey: ['my-bookings'] });
      void queryClient.invalidateQueries({ queryKey: ['my-trainers'] });
      toast.success(result.canceled ? t('clientCal.canceled') : t('clientCal.cancelRequested'));
    },
    onError: () => toast.error(t('common.error')),
  });

  return (
    <section data-tour="upcoming" className="flex flex-col gap-2">
      <h2 className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
        {t('home.upcomingTitle')}
      </h2>
      {bookings && bookings.length > 0 ? (
        <div className="flex flex-col gap-2">
          {bookings.slice(0, 4).map((booking) => (
            <div key={booking.id} className="flex flex-col gap-2 rounded-xl bg-card p-4 shadow-sm">
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-extrabold">
                    {formatWeekdayDayMonth(new Date(booking.startsAt))}
                  </p>
                  <p className="flex items-center gap-1.5 pt-0.5 text-xs text-muted-foreground">
                    {formatTime(new Date(booking.startsAt))}–{formatTime(new Date(booking.endsAt))} ·{' '}
                    {booking.trainerName}
                    {booking.gymName && (
                      <>
                        <span>·</span>
                        <MapPin className="size-3" />
                        {booking.gymName}
                      </>
                    )}
                  </p>
                </div>
                {booking.gymChanged && (
                  <span className="shrink-0 rounded-full bg-warn-tint px-2 py-0.5 text-[10px] font-bold text-warn">
                    {t('clientCal.gymChanged')}
                  </span>
                )}
                {booking.oneOff && !booking.gymChanged && (
                  <span className="shrink-0 rounded-full bg-surf-2 px-2 py-0.5 text-[10px] font-bold text-muted-foreground">
                    {t('booking.oneOffBadge')}
                  </span>
                )}
              </div>
              {booking.canceling ? (
                <p className="text-xs font-bold text-warn">{t('clientCal.requestSent')}</p>
              ) : (
                <Button
                  variant="outline"
                  size="sm"
                  data-tour="cancel-session"
                  className="self-start rounded-full font-bold text-bad"
                  onClick={() => setCancelTarget(booking)}
                >
                  {t('clientCal.cancel')}
                </Button>
              )}
            </div>
          ))}
        </div>
      ) : (
        <div className="flex flex-col items-start gap-2 rounded-xl border border-dashed border-border bg-card p-4">
          <p className="text-sm font-bold">{t('home.noUpcomingClient')}</p>
          <p className="text-xs leading-relaxed text-muted-foreground">{t('home.noUpcomingHint')}</p>
          <Button
            size="sm"
            className="rounded-full font-bold"
            onClick={() => navigate('/calendar?tab=availability')}
          >
            {t('home.markAvailability')}
          </Button>
        </div>
      )}

      <BottomSheet
        open={cancelTarget !== null}
        onOpenChange={(open) => !open && setCancelTarget(null)}
        title={t('clientCal.cancelTitle')}
      >
        <div className="flex flex-col gap-3 pb-2">
          <p className="text-sm text-muted-foreground">{t('clientCal.cancelInWindow')}</p>
          <p className="text-sm text-muted-foreground">{t('clientCal.cancelOutWindow')}</p>
          <Button
            variant="destructive"
            className="h-12 rounded-xl font-bold"
            disabled={cancel.isPending}
            onClick={() => cancelTarget && cancel.mutate(cancelTarget.id)}
          >
            {t('clientCal.cancelConfirm')}
          </Button>
        </div>
      </BottomSheet>
    </section>
  );
}

function ClientHome() {
  const { t } = useTranslation();
  const { data: trainers } = useQuery({
    queryKey: ['my-trainers'],
    queryFn: () => api<TrainerLinkItem[]>('/me/trainers'),
  });

  return (
    <>
      <UpcomingSessions />
      <EventFeed />
      <section className="flex flex-col gap-2">
        <h2 className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
          {t('home.myTrainers')}
        </h2>
        {trainers && trainers.length > 0 ? (
          <div className="overflow-hidden rounded-xl bg-card shadow-sm">
            {trainers.map((trainer) => (
              <div
                key={trainer.linkId}
                className="flex items-center gap-3 border-b border-border px-4 py-3 last:border-b-0"
              >
                <InitialsAvatar name={trainer.name} className="size-10 text-xs" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold">{trainer.name}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {trainer.spec ?? t('home.since', { date: formatDate(trainer.joinedAt) })}
                  </p>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <EmptyState icon={Users} text={t('home.noTrainers')} />
        )}
      </section>
    </>
  );
}

export default function HomePage() {
  const { t } = useTranslation();
  const { data: session } = authClient.useSession();
  const { isTrainer } = useActiveRole();

  return (
    <div className="flex flex-col gap-4">
      <header className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-extrabold">
            {t(greetingKey(), { name: session?.user.name?.split(' ')[0] })}
          </h1>
          <p className="pt-0.5 text-sm text-muted-foreground">
            {todayLine()}
            {isTrainer && <TodayCountSuffix />}
          </p>
        </div>
        <InitialsAvatar name={session?.user.name ?? ''} className="size-10 text-sm" />
      </header>

      {isTrainer ? <TrainerHome /> : <ClientHome />}
    </div>
  );
}
