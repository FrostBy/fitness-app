import i18n from '@/i18n';

export type TaxKind = 'bodyPart' | 'equipment' | 'muscle';

/**
 * Localize a canonical (English) exercise tag via i18n keys (`tax.<kind>.<value>`).
 * Falls back to the raw value when there's no translation — which is also correct
 * for an English locale, so adding en.json later needs no code change.
 */
export function taxLabel(kind: TaxKind, value: string | null | undefined): string {
  if (!value) return '';
  return i18n.t(`tax.${kind}.${value}`, { defaultValue: value });
}
