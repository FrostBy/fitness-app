import { useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { ArrowLeft } from 'lucide-react';
import type { WorkHoursResponse } from '@fitness/shared';
import { Button } from '@/components/ui/button';
import { HoursEditor } from '@/components/schedule/HoursEditor';
import { api } from '@/lib/api';

export default function WorkHoursPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <Button variant="ghost" size="icon" onClick={() => navigate(-1)} aria-label={t('common.back')}>
          <ArrowLeft className="size-5" />
        </Button>
        <div className="flex-1">
          <h1 className="text-base font-extrabold">{t('work.title')}</h1>
          <p className="text-[11.5px] text-muted-foreground">{t('work.hint')}</p>
        </div>
      </div>

      <HoursEditor
        baseKey={['work-hours']}
        fetchWeek={(weekStartIso) =>
          api<WorkHoursResponse>(`/workspace/work-hours?weekStart=${weekStartIso}`)
        }
        save={(scope, slots) =>
          api('/workspace/work-hours', { method: 'PUT', body: { scope, slots } })
        }
        resetWeek={(weekStartIso) =>
          api(`/workspace/work-hours/override/${weekStartIso}`, { method: 'DELETE' })
        }
      />
    </div>
  );
}
