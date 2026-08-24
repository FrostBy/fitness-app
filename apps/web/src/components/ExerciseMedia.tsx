import { useState } from 'react';
import { Dumbbell } from 'lucide-react';
import type { ExerciseResponse } from '@fitness/shared';
import { cn } from '@/lib/utils';

const API_URL = import.meta.env.VITE_API_URL ?? '';

function mediaUrl(path: string | null): string | null {
  if (!path) return null;
  return path.startsWith('http') ? path : `${API_URL}${path}`;
}

/** Shows the gif when available (falls back to jpg, then an icon). */
export function ExerciseMedia({
  exercise,
  className,
  animate = false,
  fit = 'cover',
}: {
  exercise: Pick<ExerciseResponse, 'name' | 'imageUrl' | 'gifUrl'>;
  className?: string;
  animate?: boolean;
  fit?: 'cover' | 'contain';
}) {
  const [failed, setFailed] = useState(false);
  const src = mediaUrl(animate ? (exercise.gifUrl ?? exercise.imageUrl) : exercise.imageUrl);

  if (!src || failed) {
    return (
      <div className={cn('flex items-center justify-center bg-surf-2', className)}>
        <Dumbbell className="size-8 text-muted-foreground" />
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={exercise.name}
      loading="lazy"
      onError={() => setFailed(true)}
      className={cn(fit === 'contain' ? 'object-contain' : 'object-cover', className)}
    />
  );
}
