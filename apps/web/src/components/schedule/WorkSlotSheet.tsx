import { useTranslation } from 'react-i18next';
import { Minus, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { BottomSheet } from '@/components/BottomSheet';
import { formatMinutes } from '@/lib/time';

export interface EditingSlot {
  weekday: number;
  index: number;
  start: number;
  end: number;
}

interface WorkSlotSheetProps {
  editing: EditingSlot | null;
  dayLabel: string;
  onAdjustStart: (delta: number) => void;
  onAdjustEnd: (delta: number) => void;
  onSave: () => void;
  onRemove: () => void;
  onClose: () => void;
}

/** Prototype `wSlotEdit` (`1561-1592`): start/end steppers (±30), remove / done actions. */
export function WorkSlotSheet({
  editing,
  dayLabel,
  onAdjustStart,
  onAdjustEnd,
  onSave,
  onRemove,
  onClose,
}: WorkSlotSheetProps) {
  const { t } = useTranslation();

  return (
    <BottomSheet
      open={editing !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={dayLabel}
      description={t('work.editDesc')}
    >
      {editing && (
        <div className="flex flex-col gap-5 pb-2">
          <div className="flex gap-3">
            <Stepper
              label={t('work.editStart')}
              value={formatMinutes(editing.start)}
              onMinus={() => onAdjustStart(-30)}
              onPlus={() => onAdjustStart(30)}
            />
            <Stepper
              label={t('work.editEnd')}
              value={formatMinutes(editing.end)}
              onMinus={() => onAdjustEnd(-30)}
              onPlus={() => onAdjustEnd(30)}
            />
          </div>
          <div className="flex gap-2.5">
            <Button
              variant="outline"
              className="h-12 rounded-xl px-5 font-bold text-bad"
              onClick={onRemove}
            >
              {t('work.remove')}
            </Button>
            <Button className="h-12 flex-1 rounded-xl font-bold" onClick={onSave}>
              {t('common.done')}
            </Button>
          </div>
        </div>
      )}
    </BottomSheet>
  );
}

interface StepperProps {
  label: string;
  value: string;
  onMinus: () => void;
  onPlus: () => void;
}

function Stepper({ label, value, onMinus, onPlus }: StepperProps) {
  return (
    <div className="flex-1">
      <div className="mb-2 text-[11px] font-extrabold uppercase tracking-wide text-muted-foreground">
        {label}
      </div>
      <div className="flex items-center gap-2">
        <Button variant="outline" size="icon" className="size-10 rounded-xl" onClick={onMinus}>
          <Minus className="size-4" />
        </Button>
        <span className="flex-1 text-center text-lg font-extrabold tabular-nums">{value}</span>
        <Button variant="outline" size="icon" className="size-10 rounded-xl" onClick={onPlus}>
          <Plus className="size-4" />
        </Button>
      </div>
    </div>
  );
}
