import { useTranslation } from 'react-i18next';
import { ProgressView } from '@/components/ProgressView';

/** Client's own progress: body composition + training trends. Read-only derived, own measurements editable. */
export default function ProgressPage() {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-extrabold">{t('nav.progress')}</h1>
      <ProgressView />
    </div>
  );
}
