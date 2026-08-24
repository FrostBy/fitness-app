import { Minus, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface StepperProps {
  value: number;
  min?: number;
  max?: number;
  step?: number;
  onChange: (value: number) => void;
  format?: (value: number) => string;
}

export function Stepper({
  value,
  min = 0,
  max = 999,
  step = 1,
  onChange,
  format = String,
}: StepperProps) {
  return (
    <div className="flex items-center gap-3">
      <Button
        variant="outline"
        size="icon"
        className="size-9 rounded-full"
        disabled={value <= min}
        onClick={() => onChange(Math.max(min, value - step))}
        aria-label="minus"
      >
        <Minus className="size-4" />
      </Button>
      <span className="w-14 text-center text-base font-extrabold tabular-nums">{format(value)}</span>
      <Button
        variant="outline"
        size="icon"
        className="size-9 rounded-full"
        disabled={value >= max}
        onClick={() => onChange(Math.min(max, value + step))}
        aria-label="plus"
      >
        <Plus className="size-4" />
      </Button>
    </div>
  );
}
