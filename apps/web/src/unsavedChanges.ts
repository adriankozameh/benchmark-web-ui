import { useEffect } from 'react';
import type { UserLanguage } from '@benchmark/domain';
import { t } from './language';

const dirtyForms = new Set<symbol>();

function warnBeforeUnload(event: BeforeUnloadEvent): void {
  event.preventDefault();
}

function release(form: symbol): void {
  dirtyForms.delete(form);
  if (dirtyForms.size === 0) window.removeEventListener('beforeunload', warnBeforeUnload);
}

/** Registers a form as dirty while `dirty` is true. */
export function useUnsavedChanges(dirty: boolean): void {
  useEffect(() => {
    if (!dirty) return;
    const form = Symbol('form');
    dirtyForms.add(form);
    window.addEventListener('beforeunload', warnBeforeUnload);
    return () => release(form);
  }, [dirty]);
}

/** Returns true when it is safe to leave. Call before an action that unmounts or resets a form. */
export function confirmDiscard(language: UserLanguage): boolean {
  if (dirtyForms.size === 0) return true;
  if (!window.confirm(t('You have unsaved changes. Leave without saving?', language))) return false;
  [...dirtyForms].forEach(release);
  return true;
}
