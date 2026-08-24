import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { ArrowLeftRight, Check, Clock, MapPin, X } from 'lucide-react';
import type { EventKind, EventResponse } from '@fitness/shared';
import { api } from '@/lib/api';
import { useActiveRole } from '@/lib/role';
import { formatDayMonth, formatRelative, formatTime } from '@/lib/time';
import { useNow } from '@/lib/useNow';
import { cn } from '@/lib/utils';

// Prototype EVMAP: 5 tones (move/hall/ok/bad/wait) drive icon + color, not one per kind.
type Tone = 'move' | 'hall' | 'ok' | 'bad' | 'wait';

const TONE: Record<EventKind, Tone> = {
  rescheduled: 'move',
  cancel_rescheduled: 'move',
  renew_requested: 'move',
  gym_changed: 'hall',
  cancel_approved: 'ok',
  client_canceled: 'ok',
  cancel_rejected: 'bad',
  availability_narrowed: 'bad',
  availability_marked: 'ok',
  schedule_sent: 'wait',
  pack_low: 'wait',
};

const TONE_ICON: Record<Tone, typeof Clock> = {
  move: ArrowLeftRight,
  hall: MapPin,
  ok: Check,
  bad: X,
  wait: Clock,
};

const TONE_CLASS: Record<Tone, string> = {
  move: 'bg-tint text-tint-tx',
  hall: 'bg-warn-tint text-warn',
  ok: 'bg-ok-tint text-ok',
  bad: 'bg-bad-tint text-bad',
  wait: 'bg-surf-2 text-muted-foreground',
};

function line(iso: unknown): string {
  if (typeof iso !== 'string') return '';
  const date = new Date(iso);
  return `${formatDayMonth(date)}, ${formatTime(date)}`;
}

function useEventContent(eventItem: EventResponse): { title: string; body: string } {
  const { t } = useTranslation();
  const p = eventItem.payload;
  switch (eventItem.kind) {
    case 'rescheduled':
      return {
        title: t('events.rescheduled'),
        body: t('events.rescheduledBody', { from: line(p.from), to: line(p.to) }),
      };
    case 'gym_changed':
      return { title: t('events.gymChanged'), body: line(p.to) };
    case 'cancel_approved':
      return { title: t('events.cancelApproved'), body: t('events.cancelApprovedBody') };
    case 'cancel_rejected':
      return { title: t('events.cancelRejected'), body: t('events.cancelRejectedBody') };
    case 'cancel_rescheduled':
      return { title: t('events.cancelRescheduled'), body: t('events.cancelRescheduledBody') };
    case 'schedule_sent':
      return { title: t('events.scheduleSent'), body: t('events.scheduleSentBody') };
    case 'renew_requested':
      return {
        title: t('events.renewRequested', { name: p.clientName ?? '' }),
        body: t('events.renewRequestedBody'),
      };
    case 'availability_narrowed':
      return {
        title: t('events.availabilityNarrowed', { name: p.clientName ?? '' }),
        body:
          typeof p.count === 'number' && p.count > 0
            ? t('events.availabilityNarrowedCount', { count: p.count })
            : t('events.availabilityNarrowedBody'),
      };
    case 'availability_marked':
      return {
        title: t('events.availabilityMarked', { name: p.clientName ?? '' }),
        body: t('events.availabilityMarkedBody'),
      };
    case 'pack_low':
      return {
        title:
          p.remaining === 0 ? t('events.packEmptyTitle') : t('events.packLowTitle'),
        body:
          p.remaining === 0
            ? t('events.packEmptyBody')
            : t('events.packLowBody', { count: (p.remaining as number) ?? 0 }),
      };
    case 'client_canceled':
      return {
        title: t('events.clientCanceled', { name: p.clientName ?? '' }),
        body: t('events.clientCanceledBody'),
      };
    default:
      return { title: '', body: '' };
  }
}

function EventRow({ eventItem, now }: { eventItem: EventResponse; now: number }) {
  const { title, body } = useEventContent(eventItem);
  const tone = TONE[eventItem.kind] ?? 'wait';
  const Icon = TONE_ICON[tone];
  const ago = formatRelative(new Date(eventItem.createdAt).getTime(), now);
  return (
    <div className="flex items-start gap-3 rounded-2xl border border-border bg-card p-3">
      <div
        className={cn(
          'flex size-9 shrink-0 items-center justify-center rounded-lg',
          TONE_CLASS[tone],
        )}
      >
        <Icon className="size-4" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-bold">{title}</p>
        {body && <p className="pt-0.5 text-xs leading-snug text-muted-foreground">{body}</p>}
        <p className="pt-0.5 text-[11px] text-muted-foreground/70">{ago}</p>
      </div>
      {!eventItem.read && <span className="mt-1.5 size-2 shrink-0 rounded-full bg-tint-tx" />}
    </div>
  );
}

// Which context each event kind belongs to — used to split the feed for 'both' accounts.
const CLIENT_KINDS: ReadonlySet<EventKind> = new Set([
  'rescheduled',
  'gym_changed',
  'cancel_approved',
  'cancel_rejected',
  'cancel_rescheduled',
  'schedule_sent',
  'pack_low',
]);

export function EventFeed() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const now = useNow();
  const { isTrainer, isBoth } = useActiveRole();

  const { data: rawEvents } = useQuery({
    queryKey: ['my-events'],
    queryFn: () => api<EventResponse[]>('/me/events'),
  });
  // A 'both' account sees only the active context's events; single-role accounts
  // only ever receive their own kind anyway.
  const events = isBoth
    ? rawEvents?.filter((eventItem) => CLIENT_KINDS.has(eventItem.kind) !== isTrainer)
    : rawEvents;

  const markRead = useMutation({
    mutationFn: () => api('/me/events/read', { method: 'POST' }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['my-events'] }),
  });

  const hasUnread = (events ?? []).some((eventItem) => !eventItem.read);

  if (!events || events.length === 0) return null;

  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between">
        <h2 className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
          {t('events.title')}
        </h2>
        {hasUnread && (
          <button
            type="button"
            onClick={() => markRead.mutate()}
            className="text-xs font-bold text-tint-tx"
          >
            {t('events.markRead')}
          </button>
        )}
      </div>
      <div className="flex flex-col gap-1.5">
        {events.slice(0, 8).map((eventItem) => (
          <EventRow key={eventItem.id} eventItem={eventItem} now={now} />
        ))}
      </div>
    </section>
  );
}
