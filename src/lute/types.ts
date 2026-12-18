export type TermStatus = 0 | 1 | 2 | 3 | 4 | 5 | 98 | 99;

export interface TermStatusMeta {
  readonly status: TermStatus;
  readonly label: string;
  readonly shortLabel: string;
  readonly hotkey?: string;
  readonly description: string;
}

export const TERM_STATUS_LIST: readonly TermStatusMeta[] = [
  { status: 0, label: 'Unknown', shortLabel: '?', description: 'Not yet seen or graded' },
  { status: 1, label: 'New', shortLabel: '1', hotkey: '1', description: 'Just encountered' },
  { status: 2, label: 'Familiar', shortLabel: '2', hotkey: '2', description: 'Recognize with effort' },
  { status: 3, label: 'Learning', shortLabel: '3', hotkey: '3', description: 'Actively building recall' },
  { status: 4, label: 'Almost Known', shortLabel: '4', hotkey: '4', description: 'Usually clear in context' },
  { status: 5, label: 'Well Known', shortLabel: '5', hotkey: '5', description: 'Comfortable & mastered' },
  { status: 99, label: 'Known', shortLabel: 'WKn', hotkey: '9', description: 'Fully known word' },
  { status: 98, label: 'Ignored', shortLabel: 'Ign', hotkey: 'i', description: 'Proper noun or skipped token' },
] as const;

export const TERM_STATUS_MAP: Readonly<Record<TermStatus, TermStatusMeta>> = {
  0: TERM_STATUS_LIST[0],
  1: TERM_STATUS_LIST[1],
  2: TERM_STATUS_LIST[2],
  3: TERM_STATUS_LIST[3],
  4: TERM_STATUS_LIST[4],
  5: TERM_STATUS_LIST[5],
  99: TERM_STATUS_LIST[6],
  98: TERM_STATUS_LIST[7],
};

export interface LanguageConfig {
  readonly id: string;
  readonly name: string;
  readonly nativeName: string;
  readonly bcp47: string;
  readonly isSpaceDelimited: boolean;
  readonly dictionaryUrlTemplate: string;
}

export interface Term {
  readonly id: string;
  readonly languageId: string;
  readonly text: string;
  readonly normalizedText: string;
  readonly status: TermStatus;
  readonly translation: string;
  readonly pronunciation: string;
  readonly parent: string;
  readonly tags: readonly string[];
  readonly notes: string;
  readonly updatedAt: string;
}

export interface Book {
  readonly id: string;
  readonly languageId: string;
  readonly title: string;
  readonly author: string;
  readonly level: string;
  readonly pages: readonly string[];
  readonly currentPage: number;
  readonly completedPages: readonly number[];
  readonly source: 'starter' | 'user' | 'ai-story';
  readonly tags: readonly string[];
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface WordToken {
  readonly kind: 'word';
  readonly id: string;
  readonly text: string;
  readonly normalizedKey: string;
  readonly status: TermStatus;
  readonly isPhrase: boolean;
  readonly paragraphIndex: number;
  readonly tokenIndexInParagraph: number;
  readonly sentenceText: string;
  readonly paragraphText: string;
  readonly wordSpanCount: number;
}

export interface SeparatorToken {
  readonly kind: 'separator';
  readonly id: string;
  readonly text: string;
  readonly paragraphIndex: number;
}

export type ReaderToken = WordToken | SeparatorToken;

export interface ParagraphModel {
  readonly index: number;
  readonly rawText: string;
  readonly tokens: readonly ReaderToken[];
}

export interface StatusCounts {
  0: number;
  1: number;
  2: number;
  3: number;
  4: number;
  5: number;
  98: number;
  99: number;
}

export interface BookStats {
  readonly totalTokens: number;
  readonly uniqueTerms: number;
  readonly counts: StatusCounts;
  readonly knownCount: number;
  readonly learningCount: number;
  readonly unknownCount: number;
  readonly ignoredCount: number;
  readonly knownPercent: number;
}

export type LuteTheme = 'paper' | 'night';
export type LuteView = 'reader' | 'library' | 'vocab';

export interface SelectedTermTarget {
  readonly languageId: string;
  readonly text: string;
  readonly normalizedKey: string;
  readonly sentenceText: string;
  readonly paragraphText: string;
  readonly tokenId: string;
  readonly isPhrase: boolean;
}

export interface LuteStoreState {
  readonly schemaVersion: 1;
  readonly activeLanguageId: string;
  readonly activeBookId: string;
  readonly books: readonly Book[];
  readonly terms: Readonly<Record<string, Term>>;
  readonly theme: LuteTheme;
  readonly fontSize: number;
}
