import type {
  Book,
  BookStats,
  LanguageConfig,
  ParagraphModel,
  ReaderToken,
  StatusCounts,
  Term,
  TermStatus,
  WordToken,
} from './types';

const LATIN_WORD_RE = /[\p{L}\p{M}]+(?:['’\-][\p{L}\p{M}]+)*/gu;
const JAPANESE_FALLBACK_RE = /([\p{Script=Han}]+[\p{Script=Hiragana}]*|[\p{Script=Katakana}ー]+|[\p{Script=Hiragana}]+|[\p{Script=Latin}0-9]+)/gu;
const WORD_CHAR_RE = /[\p{L}\p{M}\p{N}]/u;

export function normalizeTermKey(text: string): string {
  return text
    .trim()
    .replace(/\s+/gu, ' ')
    .replace(/[’]/gu, "'")
    .toLocaleLowerCase();
}

export function makeTermId(languageId: string, text: string): string {
  return `${languageId}::${normalizeTermKey(text)}`;
}

export function buildLanguageTermMap(
  terms: Readonly<Record<string, Term>>,
  languageId: string,
): Map<string, Term> {
  const map = new Map<string, Term>();
  for (const term of Object.values(terms)) {
    if (term.languageId === languageId) {
      map.set(term.normalizedText, term);
    }
  }
  return map;
}

interface RawPiece {
  readonly isWord: boolean;
  readonly text: string;
  readonly start: number;
  readonly end: number;
}

function segmentParagraph(paragraph: string, language: LanguageConfig): RawPiece[] {
  if (!language.isSpaceDelimited) {
    return segmentNonSpaceParagraph(paragraph, language.bcp47);
  }
  return segmentSpaceDelimitedParagraph(paragraph);
}

function segmentSpaceDelimitedParagraph(paragraph: string): RawPiece[] {
  const pieces: RawPiece[] = [];
  let cursor = 0;
  LATIN_WORD_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = LATIN_WORD_RE.exec(paragraph)) !== null) {
    if (match.index > cursor) {
      pieces.push({
        isWord: false,
        text: paragraph.slice(cursor, match.index),
        start: cursor,
        end: match.index,
      });
    }
    pieces.push({
      isWord: true,
      text: match[0],
      start: match.index,
      end: match.index + match[0].length,
    });
    cursor = match.index + match[0].length;
  }
  if (cursor < paragraph.length) {
    pieces.push({
      isWord: false,
      text: paragraph.slice(cursor),
      start: cursor,
      end: paragraph.length,
    });
  }
  return pieces;
}

type SegmenterLike = {
  segment(input: string): Iterable<{ segment: string; index: number; isWordLike?: boolean }>;
};

function segmentNonSpaceParagraph(paragraph: string, bcp47: string): RawPiece[] {
  const IntlWithSegmenter = Intl as unknown as {
    Segmenter?: new (locale: string, options: { granularity: 'word' }) => SegmenterLike;
  };
  if (typeof IntlWithSegmenter.Segmenter === 'function') {
    const segmenter = new IntlWithSegmenter.Segmenter(bcp47, { granularity: 'word' });
    const pieces: RawPiece[] = [];
    for (const seg of segmenter.segment(paragraph)) {
      const isWord = Boolean(seg.isWordLike) && WORD_CHAR_RE.test(seg.segment);
      pieces.push({
        isWord,
        text: seg.segment,
        start: seg.index,
        end: seg.index + seg.segment.length,
      });
    }
    return pieces;
  }

  const pieces: RawPiece[] = [];
  let cursor = 0;
  JAPANESE_FALLBACK_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = JAPANESE_FALLBACK_RE.exec(paragraph)) !== null) {
    if (match.index > cursor) {
      pieces.push({
        isWord: false,
        text: paragraph.slice(cursor, match.index),
        start: cursor,
        end: match.index,
      });
    }
    pieces.push({
      isWord: true,
      text: match[0],
      start: match.index,
      end: match.index + match[0].length,
    });
    cursor = match.index + match[0].length;
  }
  if (cursor < paragraph.length) {
    pieces.push({
      isWord: false,
      text: paragraph.slice(cursor),
      start: cursor,
      end: paragraph.length,
    });
  }
  return pieces;
}

function extractSentenceAtOffset(paragraph: string, start: number, end: number): string {
  const sentenceEnders = /[.!?。！？\n]/u;
  let left = start;
  while (left > 0 && !sentenceEnders.test(paragraph[left - 1])) {
    left -= 1;
  }
  let right = end;
  while (right < paragraph.length && !sentenceEnders.test(paragraph[right])) {
    right += 1;
  }
  if (right < paragraph.length && /[.!?。！？]/u.test(paragraph[right])) {
    right += 1;
  }
  return paragraph.slice(left, right).trim() || paragraph.trim();
}

function isPhraseJoiner(text: string): boolean {
  return /^[\s'’-]*$/u.test(text);
}

interface PhraseCandidate {
  readonly normalizedKey: string;
  readonly term: Term;
  readonly tokenCount: number;
}

function collectMultiWordPhrases(termsByKey: Map<string, Term>, language: LanguageConfig): PhraseCandidate[] {
  const candidates: PhraseCandidate[] = [];
  for (const [key, term] of termsByKey.entries()) {
    if (language.isSpaceDelimited) {
      const parts = key.split(' ').filter(Boolean);
      if (parts.length > 1) {
        candidates.push({ normalizedKey: key, term, tokenCount: parts.length });
      }
    } else if ([...key].length > 1) {
      candidates.push({ normalizedKey: key, term, tokenCount: [...key].length });
    }
  }
  candidates.sort((a, b) => b.normalizedKey.length - a.normalizedKey.length);
  return candidates;
}

function findLongestPhraseMatch(
  pieces: readonly RawPiece[],
  startIndex: number,
  language: LanguageConfig,
  termsByKey: Map<string, Term>,
  maxPhraseWords: number,
): { endIndex: number; text: string; term: Term; wordSpanCount: number } | null {
  if (maxPhraseWords <= 1 || !pieces[startIndex]?.isWord) return null;

  let best: { endIndex: number; text: string; term: Term; wordSpanCount: number } | null = null;
  let combinedRaw = pieces[startIndex].text;
  let wordCount = 1;

  for (let idx = startIndex + 1; idx < pieces.length && wordCount < maxPhraseWords; idx += 1) {
    const piece = pieces[idx];
    if (!piece.isWord) {
      if (language.isSpaceDelimited && !isPhraseJoiner(piece.text)) {
        break;
      }
      if (!language.isSpaceDelimited && piece.text.trim().length > 0) {
        break;
      }
      combinedRaw += piece.text;
      continue;
    }

    combinedRaw += piece.text;
    wordCount += 1;
    const candidateKey = normalizeTermKey(combinedRaw);
    const matched = termsByKey.get(candidateKey);
    if (matched) {
      best = {
        endIndex: idx,
        text: combinedRaw,
        term: matched,
        wordSpanCount: wordCount,
      };
    }
  }

  return best;
}

export function tokenizeText(
  text: string,
  language: LanguageConfig,
  termsByKey: Map<string, Term>,
): ParagraphModel[] {
  const rawParagraphs = text
    .replace(/\r\n/g, '\n')
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

  const phraseCandidates = collectMultiWordPhrases(termsByKey, language);
  const maxPhraseWords = phraseCandidates.reduce(
    (max, item) => Math.max(max, Math.min(8, item.tokenCount)),
    1,
  );

  return rawParagraphs.map((paragraphText, paragraphIndex) => {
    const pieces = segmentParagraph(paragraphText, language);
    const tokens: ReaderToken[] = [];
    let wordCounter = 0;

    for (let i = 0; i < pieces.length; i += 1) {
      const piece = pieces[i];
      if (!piece.isWord) {
        tokens.push({
          kind: 'separator',
          id: `p${paragraphIndex}-s${i}`,
          text: piece.text,
          paragraphIndex,
        });
        continue;
      }

      const phraseMatch = findLongestPhraseMatch(
        pieces,
        i,
        language,
        termsByKey,
        maxPhraseWords,
      );

      if (phraseMatch) {
        const endOffset = pieces[phraseMatch.endIndex].end;
        tokens.push({
          kind: 'word',
          id: `p${paragraphIndex}-w${wordCounter}`,
          text: phraseMatch.text,
          normalizedKey: phraseMatch.term.normalizedText,
          status: phraseMatch.term.status,
          isPhrase: true,
          paragraphIndex,
          tokenIndexInParagraph: wordCounter,
          sentenceText: extractSentenceAtOffset(paragraphText, piece.start, endOffset),
          paragraphText,
          wordSpanCount: phraseMatch.wordSpanCount,
        });
        wordCounter += 1;
        i = phraseMatch.endIndex;
        continue;
      }

      const normalizedKey = normalizeTermKey(piece.text);
      const existing = termsByKey.get(normalizedKey);
      const status: TermStatus = existing ? existing.status : 0;

      tokens.push({
        kind: 'word',
        id: `p${paragraphIndex}-w${wordCounter}`,
        text: piece.text,
        normalizedKey,
        status,
        isPhrase: false,
        paragraphIndex,
        tokenIndexInParagraph: wordCounter,
        sentenceText: extractSentenceAtOffset(paragraphText, piece.start, piece.end),
        paragraphText,
        wordSpanCount: 1,
      });
      wordCounter += 1;
    }

    return {
      index: paragraphIndex,
      rawText: paragraphText,
      tokens,
    };
  });
}

export function extractPhraseSelection(
  paragraph: ParagraphModel,
  fromWordIndex: number,
  toWordIndex: number,
): { text: string; normalizedKey: string; sentenceText: string; wordCount: number } | null {
  const startIdx = Math.min(fromWordIndex, toWordIndex);
  const endIdx = Math.max(fromWordIndex, toWordIndex);
  if (startIdx === endIdx || endIdx - startIdx > 8) return null;

  let capturing = false;
  let captured = '';
  let sentenceText = '';
  let wordCount = 0;

  for (const token of paragraph.tokens) {
    if (token.kind === 'word' && token.tokenIndexInParagraph === startIdx) {
      capturing = true;
      sentenceText = token.sentenceText;
    }
    if (capturing) {
      captured += token.text;
      if (token.kind === 'word') {
        wordCount += token.wordSpanCount;
      }
    }
    if (token.kind === 'word' && token.tokenIndexInParagraph === endIdx) {
      break;
    }
  }

  const trimmed = captured.trim();
  if (!trimmed) return null;
  return {
    text: trimmed,
    normalizedKey: normalizeTermKey(trimmed),
    sentenceText: sentenceText || paragraph.rawText,
    wordCount,
  };
}

export function createEmptyStatusCounts(): StatusCounts {
  return { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 98: 0, 99: 0 };
}

export function computeStatsFromParagraphs(paragraphs: readonly ParagraphModel[]): BookStats {
  const counts = createEmptyStatusCounts();
  const uniqueKeys = new Set<string>();
  let totalTokens = 0;

  for (const paragraph of paragraphs) {
    for (const token of paragraph.tokens) {
      if (token.kind !== 'word') continue;
      totalTokens += 1;
      uniqueKeys.add(token.normalizedKey);
      counts[token.status] += 1;
    }
  }

  const knownCount = counts[5] + counts[99];
  const learningCount = counts[1] + counts[2] + counts[3] + counts[4];
  const unknownCount = counts[0];
  const ignoredCount = counts[98];
  const gradedPool = totalTokens - ignoredCount;
  const knownPercent = gradedPool > 0 ? Math.round((knownCount / gradedPool) * 100) : 0;

  return {
    totalTokens,
    uniqueTerms: uniqueKeys.size,
    counts,
    knownCount,
    learningCount,
    unknownCount,
    ignoredCount,
    knownPercent,
  };
}

export function computeBookStats(
  book: Book,
  language: LanguageConfig,
  termsByKey: Map<string, Term>,
): BookStats {
  const fullText = book.pages.join('\n\n');
  const paragraphs = tokenizeText(fullText, language, termsByKey);
  return computeStatsFromParagraphs(paragraphs);
}

export function countTermOccurrencesInBook(
  book: Book,
  language: LanguageConfig,
  termsByKey: Map<string, Term>,
  normalizedKey: string,
): number {
  const fullText = book.pages.join('\n\n');
  const paragraphs = tokenizeText(fullText, language, termsByKey);
  let count = 0;
  for (const paragraph of paragraphs) {
    for (const token of paragraph.tokens) {
      if (token.kind === 'word' && token.normalizedKey === normalizedKey) {
        count += 1;
      }
    }
  }
  return count;
}

export function collectWordTokens(paragraphs: readonly ParagraphModel[]): WordToken[] {
  const words: WordToken[] = [];
  for (const paragraph of paragraphs) {
    for (const token of paragraph.tokens) {
      if (token.kind === 'word') {
        words.push(token);
      }
    }
  }
  return words;
}

export function paginateText(rawText: string, maxWordsPerPage = 220): string[] {
  const paragraphs = rawText
    .replace(/\r\n/g, '\n')
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

  if (paragraphs.length === 0) return [''];

  const pages: string[] = [];
  let currentParas: string[] = [];
  let currentWords = 0;

  for (const paragraph of paragraphs) {
    const wordEstimate = Math.max(
      paragraph.split(/\s+/u).filter(Boolean).length,
      Math.ceil(paragraph.length / 6),
    );
    if (currentParas.length > 0 && currentWords + wordEstimate > maxWordsPerPage) {
      pages.push(currentParas.join('\n\n'));
      currentParas = [paragraph];
      currentWords = wordEstimate;
    } else {
      currentParas.push(paragraph);
      currentWords += wordEstimate;
    }
  }

  if (currentParas.length > 0) {
    pages.push(currentParas.join('\n\n'));
  }

  return pages;
}
