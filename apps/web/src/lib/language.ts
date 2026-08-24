import { useQueryClient } from '@tanstack/react-query';
import { setLanguage, type Language } from '@/i18n';

/**
 * Switching the language also drops every cached response: exercise names and
 * instructions are resolved server-side, so cached data is in the old language.
 */
export function useLanguageSwitch() {
  const queryClient = useQueryClient();
  return (next: Language) => {
    setLanguage(next);
    void queryClient.invalidateQueries();
  };
}
