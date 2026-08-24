import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import type { BodyMetricType, MeasurementResponse, ProgressResponse } from '@fitness/shared';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { BottomSheet } from '@/components/BottomSheet';
import { MetricChart } from '@/components/MetricChart';
import { api } from '@/lib/api';
import { isoDateOf } from '@/lib/time';
import { BODY_METRIC_ORDER, METRIC_META, deltaColor } from '@/lib/metrics';
import { cn } from '@/lib/utils';

/** Body composition + derived training progress. Trainer passes clientId; client omits it (own /me). */
export function ProgressView({ clientId }: { clientId?: string }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const base = clientId ? `/workspace/clients/${clientId}` : '/me';
  const key = ['progress', clientId ?? 'me'];

  const [today] = useState(() => isoDateOf(new Date()));
  const [sheetOpen, setSheetOpen] = useState(false);
  const [type, setType] = useState<BodyMetricType>('weight');
  const [value, setValue] = useState('');
  const [date, setDate] = useState(today);

  const { data } = useQuery({
    queryKey: key,
    queryFn: () => api<ProgressResponse>(`${base}/progress`),
  });

  const add = useMutation({
    mutationFn: () =>
      api<MeasurementResponse>(`${base}/measurements`, {
        method: 'POST',
        body: { type, value: Number(value), measuredAt: date },
      }),
    onSuccess: () => {
      setSheetOpen(false);
      setValue('');
      void queryClient.invalidateQueries({ queryKey: key });
    },
    onError: () => toast.error(t('common.error')),
  });

  const meta = METRIC_META[type];
  const num = Number(value);
  const valid = value !== '' && num >= meta.min && num <= meta.max;

  const seriesByType = new Map((data?.body ?? []).map((series) => [series.type, series]));
  const volume = data?.weeklyVolume ?? [];
  const consistency = data?.consistency;
  const latestTonnage = volume.length ? volume[volume.length - 1].tonnageKg : 0;

  const openFor = (nextType: BodyMetricType) => {
    setType(nextType);
    setValue('');
    setSheetOpen(true);
  };

  return (
    <div className="flex flex-col gap-4">
      {/* --- Body composition --- */}
      <section className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
            {t('progress.bodyTitle')}
          </h2>
          <Button
            size="sm"
            variant="outline"
            data-tour="progress-add"
            className="rounded-full font-bold"
            onClick={() => openFor('weight')}
          >
            + {t('progress.addMeasurement')}
          </Button>
        </div>

        {BODY_METRIC_ORDER.map((metricType) => {
          const series = seriesByType.get(metricType);
          const m = METRIC_META[metricType];
          const unit = t(`progress.metric.${m.key}.unit`);
          return (
            <button
              key={metricType}
              type="button"
              onClick={() => openFor(metricType)}
              className="flex flex-col gap-2 rounded-xl bg-card p-4 text-left shadow-sm"
            >
              <div className="flex items-baseline justify-between">
                <span className="text-sm font-bold">{t(`progress.metric.${m.key}.label`)}</span>
                {series?.latest != null ? (
                  <span className="text-sm font-extrabold tabular-nums">
                    {series.latest.toFixed(m.decimals)} {unit}
                  </span>
                ) : (
                  <span className="text-sm text-muted-foreground">{t('common.emptyDash')}</span>
                )}
              </div>
              {series && series.delta != null && (
                <span className={cn('text-xs font-bold', deltaColor(series.delta, m.betterDir))}>
                  {series.delta > 0 ? '+' : ''}
                  {series.delta.toFixed(m.decimals)} {unit}
                </span>
              )}
              {series && series.points.length >= 2 && (
                <MetricChart points={series.points} decimals={m.decimals} />
              )}
            </button>
          );
        })}
      </section>

      {/* --- Training (derived from logged sets + attendance) --- */}
      <section className="flex flex-col gap-2">
        <h2 className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
          {t('progress.trainingTitle')}
        </h2>

        <div className="flex flex-col gap-2 rounded-xl bg-card p-4 shadow-sm">
          <div className="flex items-baseline justify-between">
            <span className="text-sm font-bold">{t('progress.tonnage')}</span>
            <span className="text-sm font-extrabold tabular-nums">
              {t('progress.tonnageValue', { value: Math.round(latestTonnage).toLocaleString('ru-RU') })}
            </span>
          </div>
          <p className="text-xs text-muted-foreground">{t('progress.tonnageHint')}</p>
          {volume.length >= 2 ? (
            <MetricChart
              points={volume.map((point) => ({ measuredAt: point.weekStart, value: point.tonnageKg }))}
              decimals={0}
            />
          ) : (
            <p className="text-sm text-muted-foreground">{t('progress.notEnough')}</p>
          )}
        </div>

        {consistency && (
          <div className="flex flex-col gap-2 rounded-xl bg-card p-4 shadow-sm">
            <div className="flex items-baseline justify-between">
              <span className="text-sm font-bold">{t('progress.consistency')}</span>
              <span className="text-sm font-extrabold tabular-nums">
                {t('progress.thisWeek', {
                  done: consistency.sessionsThisWeek,
                  plan: consistency.planPerWeek,
                })}
              </span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-surf-2">
              <div
                className="h-full rounded-full bg-ok"
                style={{
                  width: `${
                    consistency.planPerWeek > 0
                      ? Math.min(100, (consistency.sessionsThisWeek / consistency.planPerWeek) * 100)
                      : 0
                  }%`,
                }}
              />
            </div>
            <div className="flex justify-between text-xs text-muted-foreground">
              <span>{t('progress.streak', { count: consistency.streakWeeks })}</span>
              <span>{t('progress.last4', { count: consistency.doneLast4Weeks })}</span>
            </div>
          </div>
        )}
      </section>

      {/* --- Add measurement --- */}
      <BottomSheet open={sheetOpen} onOpenChange={setSheetOpen} title={t('progress.addMeasurement')}>
        <div className="flex flex-col gap-3 pb-2">
          <div className="flex flex-wrap gap-1.5">
            {BODY_METRIC_ORDER.map((metricType) => (
              <button
                key={metricType}
                type="button"
                onClick={() => {
                  setType(metricType);
                  setValue('');
                }}
                className={cn(
                  'rounded-full px-3 py-1.5 text-xs font-bold',
                  metricType === type
                    ? 'bg-primary text-primary-foreground'
                    : 'bg-surf-2 text-muted-foreground',
                )}
              >
                {t(`progress.metric.${METRIC_META[metricType].key}.label`)}
              </button>
            ))}
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-bold">
              {t(`progress.metric.${meta.key}.label`)}, {t(`progress.metric.${meta.key}.unit`)}
            </span>
            <Input
              type="number"
              inputMode="decimal"
              step={meta.step}
              value={value}
              onChange={(event) => setValue(event.target.value)}
              className="h-12 rounded-xl bg-surf-2"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-bold">{t('progress.date')}</span>
            <Input
              type="date"
              value={date}
              max={today}
              onChange={(event) => setDate(event.target.value)}
              className="h-12 rounded-xl bg-surf-2"
            />
          </div>
          <Button
            className="h-12 rounded-xl font-bold"
            disabled={!valid || add.isPending}
            onClick={() => add.mutate()}
          >
            {t('common.save')}
          </Button>
        </div>
      </BottomSheet>
    </div>
  );
}
