import { readdirSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CLIENT_STEPS } from './steps.client';
import { TRAINER_STEPS } from './steps.trainer';

const SRC = fileURLToPath(new URL('../..', import.meta.url));

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(entry) && !entry.endsWith('.spec.ts') ? [path] : [];
  });
}

/** Every `data-tour="…"` value present in the app's markup. */
function renderedAnchors(): Set<string> {
  const found = new Set<string>();
  for (const file of sourceFiles(SRC)) {
    const source = readFileSync(file, 'utf8');
    for (const match of source.matchAll(/data-tour="([^"]+)"/g)) found.add(match[1]);
  }
  return found;
}

describe('tour anchors', () => {
  const steps = [...TRAINER_STEPS, ...CLIENT_STEPS];

  it('every step points at an anchor that exists in the markup', () => {
    // Without this, deleting or renaming a `data-tour` attribute during an unrelated
    // refactor silently strands the tour on a step whose element never appears.
    const rendered = renderedAnchors();
    const missing = steps
      .map((step) => ({ step: step.id, anchor: step.anchor }))
      .filter(({ anchor }) => {
        const name = /^\[data-tour="(.+)"\]$/.exec(anchor)?.[1];
        return !name || !rendered.has(name);
      });
    expect(missing).toEqual([]);
  });

  it('step ids are unique within a flow', () => {
    for (const flow of [TRAINER_STEPS, CLIENT_STEPS]) {
      const ids = flow.map((step) => step.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it.each(['ru', 'en'])('every step has copy under a tour key (%s)', (language) => {
    const locale = JSON.parse(
      readFileSync(join(SRC, `i18n/locales/${language}.json`), 'utf8'),
    ) as Record<string, Record<string, Record<string, { title?: string; body?: string }>>>;
    const untranslated = steps.filter((step) => {
      const [, flow, name] = step.i18nKey.split('.');
      const copy = locale.tour?.[flow]?.[name];
      return !copy?.title || !copy?.body;
    });
    expect(untranslated.map((step) => step.i18nKey)).toEqual([]);
  });
});
