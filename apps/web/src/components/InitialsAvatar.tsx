import { cn } from '@/lib/utils';

const PALETTE = [
  'bg-tint text-tint-tx',
  'bg-ok-tint text-ok',
  'bg-warn-tint text-warn',
  'bg-bad-tint text-bad',
];

function initialsOf(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]!.toUpperCase())
    .join('');
}

function paletteIndex(name: string): number {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) % 997;
  return hash % PALETTE.length;
}

export function InitialsAvatar({ name, className }: { name: string; className?: string }) {
  return (
    <div
      className={cn(
        'flex size-11 shrink-0 items-center justify-center rounded-full text-sm font-bold',
        PALETTE[paletteIndex(name)],
        className,
      )}
    >
      {initialsOf(name)}
    </div>
  );
}
