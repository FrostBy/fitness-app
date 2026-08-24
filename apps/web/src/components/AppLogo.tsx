import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';

export function AppLogo({ compact = false }: { compact?: boolean }) {
  const { t } = useTranslation();
  return (
    <div className={cn('flex flex-col', compact ? 'items-center gap-2' : 'items-start gap-4')}>
      <div
        className="flex size-12 items-center justify-center rounded-2xl text-xl font-extrabold text-white"
        style={{ background: 'linear-gradient(135deg, #59d6ea, #0f85b8)' }}
      >
        A
      </div>
      <div className={compact ? 'text-center' : ''}>
        <h1 className="text-3xl font-extrabold tracking-tight">{t('app.name')}</h1>
        <p className="pt-1 text-sm text-muted-foreground">{t('app.tagline')}</p>
      </div>
    </div>
  );
}
