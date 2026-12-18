import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AiCoachDrawer, type CoachDraftState, type CoachDrawerTab } from './components/AiCoachDrawer';
import { LibraryView } from './components/LibraryView';
import { ReaderView } from './components/ReaderView';
import { TopBar } from './components/TopBar';
import { VocabularyView } from './components/VocabularyView';
import { getLanguageById } from './lute/starterData';
import { loadLuteState, saveLuteState } from './lute/storage';
import { makeTermId, normalizeTermKey, paginateText } from './lute/tokenizer';
import type { Book, LuteStoreState, LuteView, SelectedTermTarget, Term, TermStatus } from './lute/types';
import {
  stopActiveSentenceAudio,
  synthesizeAndPlaySentenceAudio,
  type ParsedGloss,
  type ParsedGradedStory,
} from './nimi/coach';
import { startPassiveNimiLifecycleObserver } from './nimi/runtime';

const INITIAL_COACH_DRAFT: CoachDraftState = {
  glossRawText: '',
  glossResult: null,
  glossTermKey: '',
  storyTopic: '',
  storyLength: 'short',
  storyRawText: '',
  storyResult: null,
};

export function App() {
  const [state, setState] = useState<LuteStoreState>(() => loadLuteState());
  const [activeView, setActiveView] = useState<LuteView>('reader');
  const [selection, setSelection] = useState<SelectedTermTarget | null>(null);
  const [coachOpen, setCoachOpen] = useState(false);
  const [coachTab, setCoachTab] = useState<CoachDrawerTab>('gloss');
  const [coachDraft, setCoachDraft] = useState<CoachDraftState>(INITIAL_COACH_DRAFT);
  const [speakingSentence, setSpeakingSentence] = useState(false);
  const speechAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    saveLuteState(state);
  }, [state]);

  // Passive shell observer: ONLY aborts active AI streams on disconnect/revocation.
  // NEVER clears books, vocabulary statuses, active selection, or AI coach drafts.
  useEffect(() => {
    return startPassiveNimiLifecycleObserver({
      onTransientDisconnect: () => {
        speechAbortRef.current?.abort();
        speechAbortRef.current = null;
        setSpeakingSentence(false);
      },
      onRevokedOrDisconnected: () => {
        speechAbortRef.current?.abort();
        speechAbortRef.current = null;
        setSpeakingSentence(false);
      },
    });
  }, []);

  const activeBook = useMemo(() => {
    return state.books.find((b) => b.id === state.activeBookId) ?? state.books[0];
  }, [state.books, state.activeBookId]);

  const activeLanguage = useMemo(
    () => getLanguageById(state.activeLanguageId),
    [state.activeLanguageId],
  );

  const selectedTermRecord = useMemo(() => {
    if (!selection) return null;
    const id = makeTermId(selection.languageId, selection.normalizedKey);
    return state.terms[id] ?? null;
  }, [selection, state.terms]);

  const activeLanguageTerms = useMemo(
    () => Object.values(state.terms).filter((t) => t.languageId === state.activeLanguageId),
    [state.terms, state.activeLanguageId],
  );

  const learningTerms = useMemo(
    () => activeLanguageTerms.filter((t) => t.status === 1 || t.status === 2 || t.status === 3),
    [activeLanguageTerms],
  );

  const knownTerms = useMemo(
    () => activeLanguageTerms.filter((t) => t.status === 4 || t.status === 5 || t.status === 99),
    [activeLanguageTerms],
  );

  const handleChangeLanguage = useCallback((languageId: string) => {
    setSelection(null);
    setState((prev) => {
      const match = prev.books.find((b) => b.languageId === languageId);
      return {
        ...prev,
        activeLanguageId: languageId,
        activeBookId: match ? match.id : prev.activeBookId,
      };
    });
  }, []);

  const handleOpenBook = useCallback((bookId: string) => {
    setSelection(null);
    setState((prev) => {
      const target = prev.books.find((b) => b.id === bookId);
      if (!target) return prev;
      return {
        ...prev,
        activeBookId: target.id,
        activeLanguageId: target.languageId,
      };
    });
    setActiveView('reader');
  }, []);

  const handleAddBook = useCallback(
    (draft: {
      languageId: string;
      title: string;
      author: string;
      level: string;
      pages: string[];
      source: 'user' | 'ai-story';
      tags: string[];
    }) => {
      const now = new Date().toISOString();
      const id = `book-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const newBook: Book = {
        id,
        languageId: draft.languageId,
        title: draft.title,
        author: draft.author,
        level: draft.level,
        pages: draft.pages.length > 0 ? draft.pages : [''],
        currentPage: 0,
        completedPages: [],
        source: draft.source,
        tags: draft.tags,
        createdAt: now,
        updatedAt: now,
      };
      setSelection(null);
      setState((prev) => ({
        ...prev,
        activeLanguageId: newBook.languageId,
        activeBookId: newBook.id,
        books: [newBook, ...prev.books],
      }));
      setActiveView('reader');
    },
    [],
  );

  const handleDeleteBook = useCallback((bookId: string) => {
    setState((prev) => {
      if (prev.books.length <= 1) return prev;
      const remaining = prev.books.filter((b) => b.id !== bookId);
      const nextActive =
        prev.activeBookId === bookId
          ? remaining.find((b) => b.languageId === prev.activeLanguageId) ?? remaining[0]
          : remaining.find((b) => b.id === prev.activeBookId) ?? remaining[0];
      return {
        ...prev,
        books: remaining,
        activeBookId: nextActive.id,
        activeLanguageId: nextActive.languageId,
      };
    });
  }, []);

  const handleSaveTerm = useCallback(
    (draft: {
      languageId: string;
      text: string;
      status: TermStatus;
      translation: string;
      pronunciation: string;
      parent: string;
      tags: string[];
      notes: string;
    }) => {
      const normalizedText = normalizeTermKey(draft.text);
      if (!normalizedText) return;
      const id = makeTermId(draft.languageId, normalizedText);
      const now = new Date().toISOString();
      setState((prev) => ({
        ...prev,
        terms: {
          ...prev.terms,
          [id]: {
            id,
            languageId: draft.languageId,
            text: draft.text.trim(),
            normalizedText,
            status: draft.status,
            translation: draft.translation,
            pronunciation: draft.pronunciation,
            parent: draft.parent,
            tags: draft.tags,
            notes: draft.notes,
            updatedAt: now,
          },
        },
      }));
    },
    [],
  );

  const handleQuickSetStatus = useCallback((target: SelectedTermTarget, status: TermStatus) => {
    const id = makeTermId(target.languageId, target.normalizedKey);
    const now = new Date().toISOString();
    setState((prev) => {
      const existing = prev.terms[id];
      const nextTerm: Term = existing
        ? { ...existing, status, updatedAt: now }
        : {
            id,
            languageId: target.languageId,
            text: target.text,
            normalizedText: target.normalizedKey,
            status,
            translation: '',
            pronunciation: '',
            parent: '',
            tags: target.isPhrase ? ['phrase'] : [],
            notes: '',
            updatedAt: now,
          };
      return {
        ...prev,
        terms: {
          ...prev.terms,
          [id]: nextTerm,
        },
      };
    });
  }, []);

  const handleUpdateTermStatusById = useCallback((termId: string, status: TermStatus) => {
    setState((prev) => {
      const existing = prev.terms[termId];
      if (!existing) return prev;
      return {
        ...prev,
        terms: {
          ...prev.terms,
          [termId]: {
            ...existing,
            status,
            updatedAt: new Date().toISOString(),
          },
        },
      };
    });
  }, []);

  const handleDeleteTerm = useCallback((termId: string) => {
    setState((prev) => {
      if (!prev.terms[termId]) return prev;
      const nextTerms = { ...prev.terms };
      delete nextTerms[termId];
      return { ...prev, terms: nextTerms };
    });
  }, []);

  const handleChangePage = useCallback((bookId: string, pageIndex: number) => {
    setSelection(null);
    setState((prev) => ({
      ...prev,
      books: prev.books.map((book) =>
        book.id === bookId
          ? {
              ...book,
              currentPage: Math.max(0, Math.min(book.pages.length - 1, pageIndex)),
              updatedAt: new Date().toISOString(),
            }
          : book,
      ),
    }));
  }, []);

  const handleMarkPageDone = useCallback(
    (
      bookId: string,
      pageIndex: number,
      unknownWords: readonly { text: string; normalizedKey: string }[],
    ) => {
      const now = new Date().toISOString();
      setState((prev) => {
        const targetBook = prev.books.find((b) => b.id === bookId);
        if (!targetBook) return prev;
        const nextTerms = { ...prev.terms };
        for (const word of unknownWords) {
          const id = makeTermId(targetBook.languageId, word.normalizedKey);
          if (!nextTerms[id]) {
            nextTerms[id] = {
              id,
              languageId: targetBook.languageId,
              text: word.text,
              normalizedText: word.normalizedKey,
              status: 99,
              translation: '',
              pronunciation: '',
              parent: '',
              tags: [],
              notes: '',
              updatedAt: now,
            };
          }
        }
        const completed = targetBook.completedPages.includes(pageIndex)
          ? targetBook.completedPages
          : [...targetBook.completedPages, pageIndex];
        return {
          ...prev,
          terms: nextTerms,
          books: prev.books.map((b) =>
            b.id === bookId ? { ...b, completedPages: completed, updatedAt: now } : b,
          ),
        };
      });
    },
    [],
  );

  const handleImportBackup = useCallback(
    (imported: { books: Book[]; terms: Record<string, Term> }) => {
      setState((prev) => {
        const bookMap = new Map<string, Book>();
        for (const b of prev.books) bookMap.set(b.id, b);
        for (const b of imported.books) bookMap.set(b.id, b);
        return {
          ...prev,
          books: [...bookMap.values()],
          terms: { ...prev.terms, ...imported.terms },
        };
      });
    },
    [],
  );

  const handleToggleReadSentence = useCallback(
    async (sentence: string) => {
      if (speakingSentence) {
        speechAbortRef.current?.abort();
        speechAbortRef.current = null;
        stopActiveSentenceAudio();
        setSpeakingSentence(false);
        return;
      }
      speechAbortRef.current?.abort();
      const controller = new AbortController();
      speechAbortRef.current = controller;
      setSpeakingSentence(true);

      await synthesizeAndPlaySentenceAudio({
        text: sentence,
        language: activeLanguage,
        signal: controller.signal,
      });

      if (speechAbortRef.current === controller) {
        speechAbortRef.current = null;
      }
      setSpeakingSentence(false);
    },
    [activeLanguage, speakingSentence],
  );

  const handleApplyGloss = useCallback(
    (gloss: ParsedGloss) => {
      if (!selection) return;
      const id = makeTermId(selection.languageId, selection.normalizedKey);
      const existing = state.terms[id];
      const nextStatus: TermStatus = existing && existing.status !== 0 ? existing.status : 1;
      handleSaveTerm({
        languageId: selection.languageId,
        text: existing?.text || selection.text,
        status: nextStatus,
        translation: gloss.translation || existing?.translation || '',
        pronunciation: gloss.pronunciation || existing?.pronunciation || '',
        parent: gloss.parent || existing?.parent || '',
        tags: existing ? [...existing.tags] : selection.isPhrase ? ['phrase'] : [],
        notes: gloss.grammarNote || existing?.notes || '',
      });
    },
    [selection, state.terms, handleSaveTerm],
  );

  const handleApplyStory = useCallback(
    (story: ParsedGradedStory) => {
      const pages = paginateText(story.text, 220);
      handleAddBook({
        languageId: activeLanguage.id,
        title: story.title,
        author: 'AI Reading Coach',
        level: story.level || 'i+1',
        pages,
        source: 'ai-story',
        tags: ['i+1', 'graded-story'],
      });
      setCoachOpen(false);
    },
    [activeLanguage.id, handleAddBook],
  );

  const openCoach = useCallback((initialTab?: CoachDrawerTab) => {
    if (initialTab) setCoachTab(initialTab);
    setCoachOpen(true);
  }, []);

  return (
    <div className="lute-root" data-lute-theme={state.theme}>
      <TopBar
        activeView={activeView}
        onChangeView={setActiveView}
        activeLanguageId={state.activeLanguageId}
        onChangeLanguage={handleChangeLanguage}
        theme={state.theme}
        onToggleTheme={() =>
          setState((prev) => ({ ...prev, theme: prev.theme === 'paper' ? 'night' : 'paper' }))
        }
        fontSize={state.fontSize}
        onAdjustFontSize={(delta) =>
          setState((prev) => ({
            ...prev,
            fontSize: Math.max(15, Math.min(26, prev.fontSize + delta)),
          }))
        }
        onOpenAiCoach={() => openCoach(selection ? 'gloss' : 'story')}
      />

      <main className="lute-main">
        {activeView === 'reader' && activeBook && (
          <ReaderView
            book={activeBook}
            language={getLanguageById(activeBook.languageId)}
            terms={state.terms}
            fontSize={state.fontSize}
            selection={selection}
            onSelectTerm={setSelection}
            onSaveTerm={handleSaveTerm}
            onQuickSetStatus={handleQuickSetStatus}
            onDeleteTerm={handleDeleteTerm}
            onChangePage={handleChangePage}
            onMarkPageDone={handleMarkPageDone}
            onOpenCoachForTerm={() => openCoach('gloss')}
            speakingSentence={speakingSentence}
            onToggleReadSentence={(sentence) => void handleToggleReadSentence(sentence)}
            coachDrawerOpen={coachOpen}
          />
        )}

        {activeView === 'library' && (
          <LibraryView
            books={state.books}
            terms={state.terms}
            activeBookId={state.activeBookId}
            activeLanguageId={state.activeLanguageId}
            onOpenBook={handleOpenBook}
            onAddBook={handleAddBook}
            onDeleteBook={handleDeleteBook}
          />
        )}

        {activeView === 'vocab' && (
          <VocabularyView
            state={state}
            activeLanguageId={state.activeLanguageId}
            onUpdateTermStatus={handleUpdateTermStatusById}
            onDeleteTerm={handleDeleteTerm}
            onImportBackup={handleImportBackup}
          />
        )}
      </main>

      <AiCoachDrawer
        open={coachOpen}
        tab={coachTab}
        onChangeTab={setCoachTab}
        onClose={() => setCoachOpen(false)}
        language={activeLanguage}
        selection={selection}
        selectedTerm={selectedTermRecord}
        learningTerms={learningTerms}
        knownTerms={knownTerms}
        draft={coachDraft}
        onUpdateDraft={setCoachDraft}
        onApplyGloss={handleApplyGloss}
        onApplyStory={handleApplyStory}
        speakingSentence={speakingSentence}
        onToggleReadSentence={(sentence) => void handleToggleReadSentence(sentence)}
      />
    </div>
  );
}
