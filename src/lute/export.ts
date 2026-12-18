import { makeTermId, normalizeTermKey } from './tokenizer';
import type { Book, LanguageConfig, LuteStoreState, Term, TermStatus } from './types';

function escapeCsvField(value: string): string {
  if (/[",\r\n]/u.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

function escapeTsvField(value: string): string {
  return value.replace(/[\t\r\n]+/gu, ' ').trim();
}

export function exportTermsToAnkiTsv(terms: readonly Term[]): string {
  const header = '#separator:tab\n#html:false\n#tags column:6';
  const rows = terms.map((term) => {
    const tags = term.tags.map((t) => t.replace(/\s+/g, '_')).join(' ');
    return [
      escapeTsvField(term.text),
      escapeTsvField(term.translation),
      escapeTsvField(term.pronunciation),
      escapeTsvField(term.parent),
      escapeTsvField(term.notes),
      escapeTsvField(tags),
    ].join('\t');
  });
  return [header, ...rows].join('\n');
}

export function exportTermsToCsv(
  terms: readonly Term[],
  languagesById: Readonly<Record<string, LanguageConfig>>,
): string {
  const headers = [
    'Language',
    'Term',
    'Status',
    'Translation',
    'Pronunciation',
    'Parent',
    'Tags',
    'Notes',
    'UpdatedAt',
  ];
  const rows = terms.map((term) => {
    const langName = languagesById[term.languageId]?.name ?? term.languageId;
    return [
      langName,
      term.text,
      String(term.status),
      term.translation,
      term.pronunciation,
      term.parent,
      term.tags.join('; '),
      term.notes,
      term.updatedAt,
    ]
      .map(escapeCsvField)
      .join(',');
  });
  return [headers.join(','), ...rows].join('\n');
}

export interface LuteBackupPayload {
  readonly format: 'lute-v3-nimi-backup';
  readonly schemaVersion: 1;
  readonly exportedAt: string;
  readonly activeLanguageId: string;
  readonly activeBookId: string;
  readonly books: readonly Book[];
  readonly terms: readonly Term[];
}

export function exportStateToJson(state: LuteStoreState): string {
  const payload: LuteBackupPayload = {
    format: 'lute-v3-nimi-backup',
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    activeLanguageId: state.activeLanguageId,
    activeBookId: state.activeBookId,
    books: state.books,
    terms: Object.values(state.terms),
  };
  return JSON.stringify(payload, null, 2);
}

const VALID_STATUSES = new Set<number>([0, 1, 2, 3, 4, 5, 98, 99]);

function isValidStatus(value: unknown): value is TermStatus {
  return typeof value === 'number' && VALID_STATUSES.has(value);
}

export function parseBackupJson(rawText: string): { books: Book[]; terms: Record<string, Term> } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('Invalid JSON file. Please choose a LUTE v3 JSON backup.');
  }
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Backup JSON must be an object.');
  }
  const obj = parsed as Record<string, unknown>;
  const rawBooks = Array.isArray(obj.books) ? obj.books : [];
  const rawTerms = Array.isArray(obj.terms)
    ? obj.terms
    : obj.terms && typeof obj.terms === 'object'
      ? Object.values(obj.terms as Record<string, unknown>)
      : [];

  const books: Book[] = [];
  for (const item of rawBooks) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    if (typeof rec.id !== 'string' || typeof rec.title !== 'string' || typeof rec.languageId !== 'string') {
      continue;
    }
    const pages = Array.isArray(rec.pages)
      ? rec.pages.filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
      : [];
    if (pages.length === 0) continue;
    const now = new Date().toISOString();
    books.push({
      id: rec.id,
      languageId: rec.languageId,
      title: rec.title.trim() || 'Untitled Book',
      author: typeof rec.author === 'string' ? rec.author : '',
      level: typeof rec.level === 'string' ? rec.level : 'Custom',
      pages,
      currentPage: typeof rec.currentPage === 'number' ? Math.max(0, Math.min(pages.length - 1, rec.currentPage)) : 0,
      completedPages: Array.isArray(rec.completedPages)
        ? rec.completedPages.filter((n): n is number => typeof n === 'number')
        : [],
      source: rec.source === 'starter' || rec.source === 'ai-story' ? rec.source : 'user',
      tags: Array.isArray(rec.tags) ? rec.tags.filter((t): t is string => typeof t === 'string') : [],
      createdAt: typeof rec.createdAt === 'string' ? rec.createdAt : now,
      updatedAt: typeof rec.updatedAt === 'string' ? rec.updatedAt : now,
    });
  }

  const terms: Record<string, Term> = {};
  for (const item of rawTerms) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    if (typeof rec.languageId !== 'string' || typeof rec.text !== 'string' || !rec.text.trim()) {
      continue;
    }
    const normalizedText = normalizeTermKey(rec.text);
    const id = makeTermId(rec.languageId, rec.text);
    terms[id] = {
      id,
      languageId: rec.languageId,
      text: rec.text.trim(),
      normalizedText,
      status: isValidStatus(rec.status) ? rec.status : 1,
      translation: typeof rec.translation === 'string' ? rec.translation : '',
      pronunciation: typeof rec.pronunciation === 'string' ? rec.pronunciation : '',
      parent: typeof rec.parent === 'string' ? rec.parent : '',
      tags: Array.isArray(rec.tags) ? rec.tags.filter((t): t is string => typeof t === 'string') : [],
      notes: typeof rec.notes === 'string' ? rec.notes : '',
      updatedAt: typeof rec.updatedAt === 'string' ? rec.updatedAt : new Date().toISOString(),
    };
  }

  if (books.length === 0 && Object.keys(terms).length === 0) {
    throw new Error('No valid LUTE books or vocabulary terms were found in this backup.');
  }

  return { books, terms };
}

export function triggerTextDownload(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
