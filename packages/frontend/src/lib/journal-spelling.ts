import { readLocal, writeLocal } from './storage.js';

export const journalSpellingKey = 'lacuna.journal.spelling';

export function journalSpellingEnabled(): boolean {
  return readLocal(journalSpellingKey) === 'on';
}

export function setJournalSpelling(enabled: boolean): void {
  writeLocal(journalSpellingKey, enabled ? 'on' : 'off');
}
