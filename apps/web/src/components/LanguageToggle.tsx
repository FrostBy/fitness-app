import { Fragment } from 'react';
import { useTranslation } from 'react-i18next';
import { LANGUAGES, LANGUAGE_LABELS } from '@/i18n';
import { useLanguageSwitch } from '@/lib/language';
import { cn } from '@/lib/utils';

/**
 * UI language switch. `compact` drops the card and the label for the auth screens,
 * where it is the only way in: before signing in there is no settings page to reach.
 */
export function LanguageToggle({ compact = false }: { compact?: boolean }) {
  const { t, i18n } = useTranslation();
  const switchLanguage = useLanguageSwitch();
  const current = i18n.resolvedLanguage;

  const segment = (
    <div className="flex gap-1 rounded-xl bg-surf-2 p-1">
      {LANGUAGES.map((language) => (
        <button
          key={language}
          type="button"
          onClick={() => switchLanguage(language)}
          className={cn(
            'min-h-11 rounded-lg px-4 text-sm font-bold transition-colors',
            current === language ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground',
          )}
        >
          {LANGUAGE_LABELS[language]}
        </button>
      ))}
    </div>
  );

  if (compact) {
    // Quiet on purpose: on the auth screens the sign-in form is the point, and a
    // filled segment above the logo pulls the eye away from it.
    return (
      <div className="-mb-4 flex items-center justify-end">
        {LANGUAGES.map((language, index) => (
          <Fragment key={language}>
            {index > 0 && <span className="text-sm text-muted-foreground">·</span>}
            <button
              type="button"
              onClick={() => switchLanguage(language)}
              className={cn(
                'min-h-11 px-2 text-sm transition-colors',
                current === language ? 'font-bold text-foreground' : 'text-muted-foreground',
              )}
            >
              {LANGUAGE_LABELS[language]}
            </button>
          </Fragment>
        ))}
      </div>
    );
  }

  return (
    <div className="flex items-center gap-3 rounded-xl bg-card p-4 shadow-sm">
      <span className="flex-1 text-sm font-bold">{t('more.languageTitle')}</span>
      {segment}
    </div>
  );
}
