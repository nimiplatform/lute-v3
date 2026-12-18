import { createInitialStoreState } from './starterData';
import type { LuteStoreState } from './types';

export const LUTE_STORAGE_KEY = 'lute-v3-nimi-state-v1';

export function loadLuteState(): LuteStoreState {
  const fallback = createInitialStoreState();
  if (typeof window === 'undefined' || !window.localStorage) {
    return fallback;
  }
  try {
    const raw = window.localStorage.getItem(LUTE_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<LuteStoreState>;
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.books) || parsed.books.length === 0) {
      return fallback;
    }
    const terms = parsed.terms && typeof parsed.terms === 'object' ? parsed.terms : fallback.terms;
    const activeBookExists = parsed.books.some((b) => b.id === parsed.activeBookId);
    const activeBookId = activeBookExists && parsed.activeBookId ? parsed.activeBookId : parsed.books[0].id;
    const activeBook = parsed.books.find((b) => b.id === activeBookId) ?? parsed.books[0];

    return {
      schemaVersion: 1,
      activeLanguageId: typeof parsed.activeLanguageId === 'string' ? parsed.activeLanguageId : activeBook.languageId,
      activeBookId,
      books: parsed.books,
      terms,
      theme: parsed.theme === 'night' ? 'night' : 'paper',
      fontSize: typeof parsed.fontSize === 'number' && parsed.fontSize >= 15 && parsed.fontSize <= 26 ? parsed.fontSize : 19,
    };
  } catch {
    return fallback;
  }
}

export function saveLuteState(state: LuteStoreState): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(LUTE_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Best-effort local persistence (ignore quota/private-mode storage errors).
  }
}
