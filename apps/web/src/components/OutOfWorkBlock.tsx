import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { AlertTriangle } from 'lucide-react';
import type { OutOfWorkItem } from '@fitness/shared';
import { Button } from '@/components/ui/button';
import { InitialsAvatar } from '@/components/InitialsAvatar';
import { api } from '@/lib/api';
import { formatTime, formatWeekdayDayMonth } from '@/lib/time';

export function OutOfWorkBlock() {
  const { t } = useTranslation();
  const navigate = useNavigate();

  const { data: items } = useQuery({
    queryKey: ['out-of-work'],
    queryFn: () => api<OutOfWorkItem[]>('/workspace/out-of-work'),
  });

  if (!items || items.length === 0) return null;

  return (
    <section className="rounded-xl border border-bad/50 bg-bad-tint/40 p-4">
      <div className="flex items-center gap-2">
        <AlertTriangle className="size-4 text-bad" />
        <h2 className="text-sm font-bold text-bad">{t('home.outOfWork', { count: items.length })}</h2>
      </div>
      <p className="pb-2 pt-1 text-xs text-muted-foreground">{t('home.outOfWorkDesc')}</p>
      {items.map((item) => {
        const start = new Date(item.startsAt);
        const end = new Date(item.endsAt);
        return (
          <div
            key={item.bookingId}
            className="flex items-center gap-3 border-t border-bad/20 py-2"
          >
            <InitialsAvatar name={item.clientNames} className="size-8 text-[10px]" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-bold">{item.clientNames}</p>
              <p className="text-xs text-muted-foreground">
                {formatWeekdayDayMonth(start)} · {formatTime(start)}–{formatTime(end)}
                {item.gymName ? ` · ${item.gymName}` : ''}
              </p>
            </div>
            <Button
              size="sm"
              variant="outline"
              className="shrink-0 rounded-full font-bold text-bad"
              onClick={() => navigate('/calendar')}
            >
              {t('home.reschedule')}
            </Button>
          </div>
        );
      })}
    </section>
  );
}
