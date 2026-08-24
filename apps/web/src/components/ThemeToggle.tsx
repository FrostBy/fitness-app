import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { applyTheme, getTheme, type Theme } from '@/lib/theme';
import { cn } from '@/lib/utils';

const THEME_OPTIONS: { value: Theme; label: 'themeLight' | 'themeDark' | 'themeSystem' }[] = [
  { value: 'light', label: 'themeLight' },
  { value: 'dark', label: 'themeDark' },
  { value: 'system', label: 'themeSystem' },
];

/** Light / dark / system theme switch — shared by the trainer's "More" and the client's Profile. */
export function ThemeToggle() {
  const { t } = useTranslation();
  const [theme, setTheme] = useState<Theme>(getTheme());
  const choose = (next: Theme) => {
    applyTheme(next);
    setTheme(next);
  };
  return (
    <div className="flex items-center gap-3 rounded-xl bg-card p-4 shadow-sm">
      <span className="flex-1 text-sm font-bold">{t('more.themeTitle')}</span>
      <div className="grid grid-cols-3 gap-1 rounded-xl bg-surf-2 p-1">
        {THEME_OPTIONS.map((option) => (
          <button
            key={option.value}
            type="button"
            onClick={() => choose(option.value)}
            className={cn(
              'min-h-9 rounded-lg px-2 text-xs font-bold transition-colors',
              theme === option.value ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground',
            )}
          >
            {t(`more.${option.label}`)}
          </button>
        ))}
      </div>
    </div>
  );
}
