import { describe, expect, it } from 'vitest';
import {
  exportStateToJson,
  exportTermsToAnkiTsv,
  exportTermsToCsv,
  parseBackupJson,
} from '../export';
import {
  LANGUAGES_BY_ID,
  STARTER_BOOKS,
  createInitialStoreState,
  getLanguageById,
} from '../starterData';
import {
  buildLanguageTermMap,
  collectWordTokens,
  computeBookStats,
  extractPhraseSelection,
  makeTermId,
  normalizeTermKey,
  paginateText,
  tokenizeText,
} from '../tokenizer';
import type { Book, Term } from '../types';

function makeTerm(languageId: string, text: string, status: Term['status'], translation = ''): Term {
  return {
    id: makeTermId(languageId, text),
    languageId,
    text,
    normalizedText: normalizeTermKey(text),
    status,
    translation,
    pronunciation: '',
    parent: '',
    tags: ['test'],
    notes: '',
    updatedAt: '2026-01-15T09:00:00.000Z',
  };
}

describe('LUTE tokenizer, phrase matching, and mastery stats', () => {
  it('propagates a single term status update to every occurrence across a text', () => {
    const es = getLanguageById('es');
    const text = 'La librería abre temprano. En cada librería hay un cuaderno nuevo.';

    const initialTerms: Record<string, Term> = {
      [makeTermId('es', 'librería')]: makeTerm('es', 'librería', 1, 'bookshop'),
    };
    const initialTokens = collectWordTokens(
      tokenizeText(text, es, buildLanguageTermMap(initialTerms, 'es')),
    );
    const libreriaInitial = initialTokens.filter((t) => t.normalizedKey === 'librería');
    expect(libreriaInitial).toHaveLength(2);
    expect(libreriaInitial.every((t) => t.status === 1)).toBe(true);

    // Upgrade librería to status 4 and verify all occurrences immediately change
    const updatedTerms: Record<string, Term> = {
      [makeTermId('es', 'librería')]: makeTerm('es', 'librería', 4, 'bookshop'),
    };
    const updatedTokens = collectWordTokens(
      tokenizeText(text, es, buildLanguageTermMap(updatedTerms, 'es')),
    );
    const libreriaUpdated = updatedTokens.filter((t) => t.normalizedKey === 'librería');
    expect(libreriaUpdated).toHaveLength(2);
    expect(libreriaUpdated.every((t) => t.status === 4)).toBe(true);
  });

  it('matches multi-word phrases longest-first and supports phrase range extraction', () => {
    const es = getLanguageById('es');
    const text = 'Sin embargo, hoy caminamos sin prisa, sin embargo el café espera.';
    const terms: Record<string, Term> = {
      [makeTermId('es', 'sin embargo')]: makeTerm('es', 'sin embargo', 2, 'however'),
    };

    const paragraphs = tokenizeText(text, es, buildLanguageTermMap(terms, 'es'));
    const words = collectWordTokens(paragraphs);
    const phraseTokens = words.filter((w) => w.normalizedKey === 'sin embargo');
    expect(phraseTokens).toHaveLength(2);
    expect(phraseTokens.every((t) => t.isPhrase && t.status === 2)).toBe(true);

    // Shift-click phrase selection across adjacent words ("el café")
    const elIndex = words.find((w) => w.normalizedKey === 'el')!.tokenIndexInParagraph;
    const cafeIndex = words.find((w) => w.normalizedKey === 'café')!.tokenIndexInParagraph;
    const extracted = extractPhraseSelection(paragraphs[0], elIndex, cafeIndex);
    expect(extracted?.text).toBe('el café');
    expect(extracted?.normalizedKey).toBe('el café');
  });

  it('tokenizes Japanese non-space text and matches saved Japanese terms', () => {
    const ja = getLanguageById('ja');
    const text = '静かな雨音が小さな書店に響いた。書店で小説を読む。';
    const terms: Record<string, Term> = {
      [makeTermId('ja', '書店')]: makeTerm('ja', '書店', 3, 'bookstore'),
      [makeTermId('ja', '小説')]: makeTerm('ja', '小説', 4, 'novel'),
    };

    const words = collectWordTokens(tokenizeText(text, ja, buildLanguageTermMap(terms, 'ja')));
    const shoten = words.filter((w) => w.normalizedKey === '書店');
    expect(shoten.length).toBeGreaterThanOrEqual(2);
    expect(shoten.every((t) => t.status === 3)).toBe(true);
    expect(words.some((w) => w.normalizedKey === '小説' && w.status === 4)).toBe(true);
  });

  it('computes known-% stats accurately and excludes ignored (98) tokens from denominator', () => {
    const es = getLanguageById('es');
    const book: Book = {
      ...STARTER_BOOKS[0],
      id: 'stats-test-book',
      pages: ['Madrid café libro cuaderno ventana'],
    };
    const terms: Record<string, Term> = {
      [makeTermId('es', 'Madrid')]: makeTerm('es', 'Madrid', 98), // Ignored proper noun
      [makeTermId('es', 'café')]: makeTerm('es', 'café', 99), // Known
      [makeTermId('es', 'libro')]: makeTerm('es', 'libro', 5), // Well Known
      [makeTermId('es', 'cuaderno')]: makeTerm('es', 'cuaderno', 2), // Familiar
      // ventana stays 0 (Unknown)
    };

    const stats = computeBookStats(book, es, buildLanguageTermMap(terms, 'es'));
    expect(stats.totalTokens).toBe(5);
    expect(stats.ignoredCount).toBe(1);
    expect(stats.knownCount).toBe(2);
    expect(stats.learningCount).toBe(1);
    expect(stats.unknownCount).toBe(1);
    // 2 known out of 4 non-ignored words => 50%
    expect(stats.knownPercent).toBe(50);
  });

  it('paginates long pasted texts on paragraph boundaries', () => {
    const p1 = Array.from({ length: 130 }, () => 'palabra').join(' ');
    const p2 = Array.from({ length: 130 }, () => 'historia').join(' ');
    const pages = paginateText(`${p1}\n\n${p2}`, 200);
    expect(pages).toHaveLength(2);
    expect(pages[0]).toContain('palabra');
    expect(pages[1]).toContain('historia');
  });
});

describe('LUTE Anki TSV, CSV, and JSON backup export/import', () => {
  it('exports RFC-4180 CSV, Anki TSV, and round-trips JSON backups cleanly', () => {
    const state = createInitialStoreState();
    const specialTerm: Term = {
      ...makeTerm('es', 'sin embargo', 2, 'however, "nevertheless"'),
      pronunciation: 'sin em-BAR-go',
      parent: '',
      tags: ['connector', 'phrase'],
      notes: 'Contrast marker, common in essays',
    };

    const csv = exportTermsToCsv([specialTerm], LANGUAGES_BY_ID);
    expect(csv).toContain('Language,Term,Status,Translation,Pronunciation,Parent,Tags,Notes,UpdatedAt');
    expect(csv).toContain('"however, ""nevertheless"""');
    expect(csv).toContain('Spanish,sin embargo,2');

    const tsv = exportTermsToAnkiTsv([specialTerm]);
    expect(tsv).toContain('#separator:tab');
    expect(tsv).toContain('sin embargo\thowever, "nevertheless"\tsin em-BAR-go');

    const json = exportStateToJson(state);
    const restored = parseBackupJson(json);
    expect(restored.books.length).toBe(state.books.length);
    expect(Object.keys(restored.terms).length).toBe(Object.keys(state.terms).length);

    expect(() => parseBackupJson('not-json')).toThrow(/Invalid JSON/i);
  });
});
