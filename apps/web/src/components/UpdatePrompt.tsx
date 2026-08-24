import { useRegisterSW } from 'virtual:pwa-register/react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';

/**
 * Non-blocking update bar above the bottom nav: a new service worker is waiting
 * (fresh deploy) — the user finishes what they're doing and taps to reload.
 */
export function UpdatePrompt() {
  const { t } = useTranslation();
  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW();

  if (!needRefresh) return null;

  return (
    <div className="fixed inset-x-0 bottom-16 z-50 mx-auto mb-[env(safe-area-inset-bottom)] flex w-full max-w-md items-center gap-3 border-t border-tint-tx/40 bg-tint px-4 py-2.5">
      <span className="flex-1 text-sm font-bold text-tint-tx">{t('pwa.updateReady')}</span>
      <Button
        size="sm"
        className="rounded-full font-bold"
        onClick={() => void updateServiceWorker(true)}
      >
        {t('pwa.updateNow')}
      </Button>
    </div>
  );
}
