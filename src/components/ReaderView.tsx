import { CheckCircle2, ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useMemo, useRef } from 'react';
import {
  buildLanguageTermMap,
  collectWordTokens,
  computeBookStats,
  countTermOccurrencesInBook,
  extractPhraseSelection,
  tokenizeText,
} from '../lute/tokenizer';
import type {
  Book,
  LanguageConfig,
  SelectedTermTarget,
  Term,
  TermStatus,
  WordToken,
} from '../lute/types';
import { StatusProgressBar } from './StatusProgressBar';
import { TermInspector } from './TermInspector';

export interface ReaderViewProps {
  readonly book: Book;
  readonly language: LanguageConfig;
  readonly terms: Readonly<Record<string, Term>>;
  readonly fontSize: number;
  readonly selection: SelectedTermTarget | null;
  readonly onSelectTerm: (target: SelectedTermTarget | null) => void;
  readonly onSaveTerm: (draft: {
    languageId: string;
    text: string;
    status: TermStatus;
    translation: string;
    pronunciation: string;
    parent: string;
    tags: string[];
    notes: string;
  }) => void;
  readonly onQuickSetStatus: (target: SelectedTermTarget, status: TermStatus) => void;
  readonly onDeleteTerm: (termId: string) => void;
  readonly onChangePage: (bookId: string, pageIndex: number) => void;
  readonly onMarkPageDone: (bookId: string, pageIndex: number, unknownWords: readonly { text: string; normalizedKey: string }[]) => void;
  readonly onOpenCoachForTerm: () => void;
  readonly speakingSentence: boolean;
  readonly onToggleReadSentence: (sentence: string) => void;
  readonly coachDrawerOpen: boolean;
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'NIMI-SHELL') {
    return true;
  }
  return Boolean(target.isContentEditable);
}

export function ReaderView({
  book,
  language,
  terms,
  fontSize,
  selection,
  onSelectTerm,
  onSaveTerm,
  onQuickSetStatus,
  onDeleteTerm,
  onChangePage,
  onMarkPageDone,
  onOpenCoachForTerm,
  speakingSentence,
  onToggleReadSentence,
  coachDrawerOpen,
}: ReaderViewProps) {
  const anchorRef = useRef<{ paragraphIndex: number; wordIndex: number } | null>(null);

  const termsByKey = useMemo(
    () => buildLanguageTermMap(terms, language.id),
    [terms, language.id],
  );

  const pageText = book.pages[book.currentPage] ?? book.pages[0] ?? '';

  const paragraphs = useMemo(
    () => tokenizeText(pageText, language, termsByKey),
    [pageText, language, termsByKey],
  );

  const allWordTokens = useMemo(() => collectWordTokens(paragraphs), [paragraphs]);

  const bookStats = useMemo(
    () => computeBookStats(book, language, termsByKey),
    [book, language, termsByKey],
  );

  const selectedTermRecord = selection ? termsByKey.get(selection.normalizedKey) ?? null : null;

  const occurrenceCount = useMemo(() => {
    if (!selection) return 0;
    return countTermOccurrencesInBook(book, language, termsByKey, selection.normalizedKey);
  }, [book, language, termsByKey, selection]);

  const selectWordToken = (token: WordToken) => {
    anchorRef.current = {
      paragraphIndex: token.paragraphIndex,
      wordIndex: token.tokenIndexInParagraph,
    };
    onSelectTerm({
      languageId: language.id,
      text: token.text,
      normalizedKey: token.normalizedKey,
      sentenceText: token.sentenceText,
      paragraphText: token.paragraphText,
      tokenId: token.id,
      isPhrase: token.isPhrase,
    });
  };

  const handleTokenClick = (event: React.MouseEvent, token: WordToken) => {
    if (
      event.shiftKey &&
      anchorRef.current &&
      anchorRef.current.paragraphIndex === token.paragraphIndex &&
      anchorRef.current.wordIndex !== token.tokenIndexInParagraph
    ) {
      const paragraph = paragraphs[token.paragraphIndex];
      if (paragraph) {
        const phrase = extractPhraseSelection(
          paragraph,
          anchorRef.current.wordIndex,
          token.tokenIndexInParagraph,
        );
        if (phrase) {
          onSelectTerm({
            languageId: language.id,
            text: phrase.text,
            normalizedKey: phrase.normalizedKey,
            sentenceText: phrase.sentenceText,
            paragraphText: paragraph.rawText,
            tokenId: token.id,
            isPhrase: true,
          });
          return;
        }
      }
    }
    selectWordToken(token);
  };

  useEffect(() => {
    if (coachDrawerOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (isEditableElement(event.target) || isEditableElement(document.activeElement)) return;
      if (!selection) return;

      if (event.key >= '1' && event.key <= '5') {
        event.preventDefault();
        onQuickSetStatus(selection, Number(event.key) as TermStatus);
        return;
      }
      if (event.key === '9' || event.key.toLowerCase() === 'w') {
        event.preventDefault();
        onQuickSetStatus(selection, 99);
        return;
      }
      if (event.key.toLowerCase() === 'i') {
        event.preventDefault();
        onQuickSetStatus(selection, 98);
        return;
      }
      if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
        const idx = allWordTokens.findIndex((t) => t.id === selection.tokenId);
        if (idx === -1) return;
        const nextIdx = event.key === 'ArrowRight' ? idx + 1 : idx - 1;
        if (nextIdx >= 0 && nextIdx < allWordTokens.length) {
          event.preventDefault();
          selectWordToken(allWordTokens[nextIdx]);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [allWordTokens, coachDrawerOpen, onQuickSetStatus, selection]);

  const pageCount = book.pages.length;
  const isPageDone = book.completedPages.includes(book.currentPage);

  const handleMarkDone = () => {
    const seen = new Set<string>();
    const unknowns: { text: string; normalizedKey: string }[] = [];
    for (const token of allWordTokens) {
      if (token.status === 0 && !seen.has(token.normalizedKey)) {
        seen.add(token.normalizedKey);
        unknowns.push({ text: token.text, normalizedKey: token.normalizedKey });
      }
    }
    onMarkPageDone(book.id, book.currentPage, unknowns);
  };

  return (
    <div className="lute-reader-grid">
      <section className="lute-book-sheet" aria-label="Book reader">
        <div className="lute-book-header">
          <div className="lute-book-header-top">
            <div>
              <h1 className="lute-book-title" data-testid="lute-book-title">
                {book.title}
              </h1>
              <div className="lute-book-meta">
                <span>{language.name}</span>
                {book.level && <span className="lute-badge">{book.level}</span>}
                {book.author && <span>· {book.author}</span>}
                {book.source === 'ai-story' && <span className="lute-badge">i+1 Story</span>}
              </div>
            </div>

            <div className="lute-page-controls">
              <button
                type="button"
                className="lute-btn lute-btn-sm"
                disabled={book.currentPage <= 0}
                onClick={() => onChangePage(book.id, book.currentPage - 1)}
                aria-label="Previous page"
              >
                <ChevronLeft size={15} />
                <span>Prev</span>
              </button>
              <span className="lute-badge" data-testid="lute-page-indicator">
                Page {book.currentPage + 1} / {pageCount}
              </span>
              <button
                type="button"
                className="lute-btn lute-btn-sm"
                disabled={book.currentPage >= pageCount - 1}
                onClick={() => onChangePage(book.id, book.currentPage + 1)}
                aria-label="Next page"
              >
                <span>Next</span>
                <ChevronRight size={15} />
              </button>
            </div>
          </div>

          <StatusProgressBar stats={bookStats} showLegend testId="lute-known-percent" />
        </div>

        <article
          className="lute-reading-body"
          data-testid="lute-reader-text"
          style={{ fontSize: `${fontSize}px` }}
        >
          {paragraphs.map((paragraph) => (
            <p key={paragraph.index} className="lute-paragraph">
              {paragraph.tokens.map((token) => {
                if (token.kind === 'separator') {
                  return <span key={token.id}>{token.text}</span>;
                }
                const isSelected = selection?.normalizedKey === token.normalizedKey;
                const savedTerm = termsByKey.get(token.normalizedKey);
                const tooltip = savedTerm?.translation
                  ? `${token.text} — ${savedTerm.translation}`
                  : token.text;

                return (
                  <span
                    key={token.id}
                    role="button"
                    tabIndex={0}
                    data-testid="lute-token"
                    data-term-key={token.normalizedKey}
                    data-status={String(token.status)}
                    title={tooltip}
                    className={`lute-token status-${token.status}${isSelected ? ' is-selected' : ''}${token.isPhrase ? ' is-phrase' : ''}`}
                    onClick={(event) => handleTokenClick(event, token)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        selectWordToken(token);
                      }
                    }}
                  >
                    {token.text}
                  </span>
                );
              })}
            </p>
          ))}
        </article>

        <div className="lute-reader-footer">
          <span>
            Tip: Click any word to inspect · <span className="lute-kbd">1</span>–<span className="lute-kbd">5</span> to grade ·{' '}
            <span className="lute-kbd">Shift</span>+click to highlight a multi-word phrase
          </span>
          <button
            type="button"
            data-testid="lute-mark-page-done-btn"
            className={`lute-btn lute-btn-sm ${isPageDone ? 'lute-btn-soft' : ''}`}
            onClick={handleMarkDone}
          >
            <CheckCircle2 size={14} />
            <span>{isPageDone ? 'Page Completed' : 'Mark Page Done (Unknowns → Known)'}</span>
          </button>
        </div>
      </section>

      <TermInspector
        language={language}
        selection={selection}
        term={selectedTermRecord}
        occurrenceCount={occurrenceCount}
        onSaveTerm={onSaveTerm}
        onQuickSetStatus={(status) => {
          if (selection) onQuickSetStatus(selection, status);
        }}
        onDeleteTerm={onDeleteTerm}
        onOpenCoachForTerm={onOpenCoachForTerm}
        speakingSentence={speakingSentence}
        onToggleReadSentence={onToggleReadSentence}
      />
    </div>
  );
}
