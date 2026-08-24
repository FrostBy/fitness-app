import { useEffect, useRef, useState } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, Dumbbell, Plus, Search } from 'lucide-react';
import type { ExerciseFacetsResponse, ExerciseListResponse, ExerciseResponse } from '@fitness/shared';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { taxLabel } from '@/lib/taxonomy';
import { EmptyState } from '@/components/EmptyState';
import { ExerciseFormSheet } from '@/components/ExerciseFormSheet';
import { ExerciseMedia } from '@/components/ExerciseMedia';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';

export function ExerciseList({
  onPick,
}: {
  onPick?: (exercise: ExerciseResponse) => void;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [bodyPart, setBodyPart] = useState('');
  const [equipment, setEquipment] = useState('');

  const { data: facets } = useQuery({
    queryKey: ['exercise-facets'],
    queryFn: () => api<ExerciseFacetsResponse>('/exercises/facets'),
  });

  // Infinite scroll: pages of 50, the next page loads when the sentinel enters
  // the viewport. Changing the search/filters resets to the first page (new key).
  const { data, isPending, fetchNextPage, hasNextPage, isFetchingNextPage } = useInfiniteQuery({
    queryKey: ['exercises', q, bodyPart, equipment],
    queryFn: ({ pageParam }) => {
      const params = new URLSearchParams();
      if (q) params.set('q', q);
      if (bodyPart) params.set('bodyPart', bodyPart);
      if (equipment) params.set('equipment', equipment);
      params.set('offset', String(pageParam));
      return api<ExerciseListResponse>(`/exercises?${params.toString()}`);
    },
    initialPageParam: 0,
    getNextPageParam: (lastPage, pages) =>
      lastPage.hasMore ? pages.reduce((total, page) => total + page.items.length, 0) : undefined,
  });
  const exercises = data?.pages.flatMap((page) => page.items);

  const sentinelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel || !hasNextPage) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries[0].isIntersecting) void fetchNextPage();
    });
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [fetchNextPage, hasNextPage]);

  return (
    <div className="flex flex-col gap-3">
      <div className="relative">
        <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={q}
          onChange={(event) => setQ(event.target.value)}
          placeholder={t('library.search')}
          className="h-12 rounded-xl bg-card pl-10"
        />
      </div>

      <div className="flex gap-2 overflow-x-auto pb-1">
        <select
          value={bodyPart}
          onChange={(event) => setBodyPart(event.target.value)}
          className="h-9 shrink-0 rounded-full bg-surf-2 px-3 text-xs font-bold text-foreground"
        >
          <option value="">{t('library.allBodyParts')}</option>
          {facets?.bodyParts.map((value) => (
            <option key={value} value={value}>
              {taxLabel('bodyPart', value)}
            </option>
          ))}
        </select>
        <select
          value={equipment}
          onChange={(event) => setEquipment(event.target.value)}
          className="h-9 shrink-0 rounded-full bg-surf-2 px-3 text-xs font-bold text-foreground"
        >
          <option value="">{t('library.allEquipment')}</option>
          {facets?.equipment.map((value) => (
            <option key={value} value={value}>
              {taxLabel('equipment', value)}
            </option>
          ))}
        </select>
      </div>

      {isPending ? (
        <div className="grid grid-cols-2 gap-2">
          <Skeleton className="h-40" />
          <Skeleton className="h-40" />
        </div>
      ) : exercises && exercises.length === 0 ? (
        <EmptyState icon={Dumbbell} text={t('library.empty')} />
      ) : (
        <>
        <div className="grid grid-cols-2 gap-2">
          {exercises?.map((exercise) => (
            <button
              key={exercise.id}
              type="button"
              onClick={() => (onPick ? onPick(exercise) : navigate(`/exercises/${exercise.id}`))}
              className="flex flex-col overflow-hidden rounded-xl bg-card text-left shadow-sm"
            >
              <ExerciseMedia exercise={exercise} className="aspect-square w-full" />
              <div className="flex flex-1 flex-col gap-0.5 p-2.5">
                <p className="line-clamp-2 text-xs font-bold">{exercise.name}</p>
                <p className="text-[10px] text-muted-foreground">
                  {taxLabel('bodyPart', exercise.bodyPart)}
                  {exercise.custom && (
                    <span className="ml-1 rounded bg-tint px-1 py-0.5 text-tint-tx">
                      {t('library.mine')}
                    </span>
                  )}
                </p>
              </div>
            </button>
          ))}
        </div>
        {isFetchingNextPage && (
          <div className="grid grid-cols-2 gap-2">
            <Skeleton className="h-40" />
            <Skeleton className="h-40" />
          </div>
        )}
        {hasNextPage && <div ref={sentinelRef} className="h-1" />}
        </>
      )}
    </div>
  );
}

export default function LibraryPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [createOpen, setCreateOpen] = useState(false);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-2">
        <Button
          variant="ghost"
          size="icon"
          onClick={() => navigate(-1)}
          aria-label={t('common.back')}
        >
          <ArrowLeft className="size-5" />
        </Button>
        <h1 className="flex-1 text-lg font-extrabold">{t('library.title')}</h1>
        <Button
          size="sm"
          data-tour="exercise-create"
          className={cn('rounded-full font-bold')}
          onClick={() => setCreateOpen(true)}
        >
          <Plus className="size-4" />
          {t('library.addCustom')}
        </Button>
      </div>

      <ExerciseList />

      {createOpen && <ExerciseFormSheet onClose={() => setCreateOpen(false)} />}
    </div>
  );
}
