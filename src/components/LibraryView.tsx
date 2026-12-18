import { BookOpen, Plus, Trash2, Upload, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { LANGUAGES, getLanguageById } from '../lute/starterData';
import { buildLanguageTermMap, computeBookStats, paginateText } from '../lute/tokenizer';
import type { Book, Term } from '../lute/types';
import { StatusProgressBar } from './StatusProgressBar';

export interface LibraryViewProps {
  readonly books: readonly Book[];
  readonly terms: Readonly<Record<string, Term>>;
  readonly activeBookId: string;
  readonly activeLanguageId: string;
  readonly onOpenBook: (bookId: string) => void;
  readonly onAddBook: (book: {
    languageId: string;
    title: string;
    author: string;
    level: string;
    pages: string[];
    source: 'user';
    tags: string[];
  }) => void;
  readonly onDeleteBook: (bookId: string) => void;
}

export function LibraryView({
  books,
  terms,
  activeBookId,
  activeLanguageId,
  onOpenBook,
  onAddBook,
  onDeleteBook,
}: LibraryViewProps) {
  const [filterMode, setFilterMode] = useState<'active-language' | 'all'>('active-language');
  const [modalOpen, setModalOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [languageId, setLanguageId] = useState(activeLanguageId);
  const [level, setLevel] = useState('Custom');
  const [bodyText, setBodyText] = useState('');
  const [formError, setFormError] = useState('');

  const filteredBooks = useMemo(() => {
    if (filterMode === 'all') return books;
    return books.filter((b) => b.languageId === activeLanguageId);
  }, [books, filterMode, activeLanguageId]);

  const termMapsByLanguage = useMemo(() => {
    const cache = new Map<string, Map<string, Term>>();
    for (const lang of LANGUAGES) {
      cache.set(lang.id, buildLanguageTermMap(terms, lang.id));
    }
    return cache;
  }, [terms]);

  const openModal = () => {
    setLanguageId(activeLanguageId);
    setTitle('');
    setAuthor('');
    setLevel('Custom');
    setBodyText('');
    setFormError('');
    setModalOpen(true);
  };

  const handleFileUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      if (!title.trim()) {
        setTitle(file.name.replace(/\.[^.]+$/, ''));
      }
      setBodyText(content);
    };
    reader.readAsText(file);
  };

  const handleCreateBook = (event: React.FormEvent) => {
    event.preventDefault();
    if (!title.trim()) {
      setFormError('Please enter a book title.');
      return;
    }
    if (!bodyText.trim()) {
      setFormError('Please paste reading text or load a .txt file.');
      return;
    }
    const pages = paginateText(bodyText.trim(), 220);
    onAddBook({
      languageId,
      title: title.trim(),
      author: author.trim() || 'Personal Import',
      level: level.trim() || 'Custom',
      pages,
      source: 'user',
      tags: ['custom'],
    });
    setModalOpen(false);
  };

  const activeLang = getLanguageById(activeLanguageId);

  return (
    <section data-testid="lute-library-view" aria-label="Library">
      <div className="lute-section-header">
        <div>
          <h1 className="lute-section-title">Library</h1>
          <div className="lute-book-meta">
            <span>
              {filteredBooks.length} {filteredBooks.length === 1 ? 'book' : 'books'} shown
            </span>
            <span>·</span>
            <span>All books and vocabulary are saved locally on this device</span>
          </div>
        </div>

        <div style={{ display: 'flex', gap: '0.55rem', flexWrap: 'wrap' }}>
          <div className="lute-nav" role="group" aria-label="Filter library by language">
            <button
              type="button"
              className={`lute-nav-btn ${filterMode === 'active-language' ? 'is-active' : ''}`}
              onClick={() => setFilterMode('active-language')}
            >
              {activeLang.name}
            </button>
            <button
              type="button"
              className={`lute-nav-btn ${filterMode === 'all' ? 'is-active' : ''}`}
              onClick={() => setFilterMode('all')}
            >
              All Languages ({books.length})
            </button>
          </div>
          <button
            type="button"
            data-testid="lute-new-book-btn"
            className="lute-btn lute-btn-primary"
            onClick={openModal}
          >
            <Plus size={15} />
            <span>New Book / Paste Text</span>
          </button>
        </div>
      </div>

      <div className="lute-library-grid">
        {filteredBooks.map((book) => {
          const lang = getLanguageById(book.languageId);
          const termMap = termMapsByLanguage.get(book.languageId) ?? buildLanguageTermMap(terms, book.languageId);
          const stats = computeBookStats(book, lang, termMap);
          const isCurrent = book.id === activeBookId;
          const excerpt = book.pages[0] ?? '';

          return (
            <article
              key={book.id}
              data-testid={`lute-book-card-${book.id}`}
              className={`lute-book-card ${isCurrent ? 'is-current' : ''}`}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.5rem' }}>
                <div>
                  <h2 className="lute-book-card-title">{book.title}</h2>
                  <div className="lute-book-meta">
                    <span className="lute-badge">{lang.name}</span>
                    {book.level && <span className="lute-badge">{book.level}</span>}
                    <span>
                      Page {book.currentPage + 1}/{book.pages.length}
                    </span>
                  </div>
                </div>
                {book.source === 'ai-story' && <span className="lute-badge">i+1 Story</span>}
              </div>

              <p className="lute-book-card-excerpt">{excerpt}</p>

              <StatusProgressBar stats={stats} />

              <div className="lute-book-card-footer">
                <button
                  type="button"
                  data-testid={`lute-open-book-${book.id}`}
                  className="lute-btn lute-btn-primary lute-btn-sm"
                  onClick={() => onOpenBook(book.id)}
                >
                  <BookOpen size={14} />
                  <span>{isCurrent ? 'Continue Reading' : 'Read'}</span>
                </button>

                {books.length > 1 && (
                  <button
                    type="button"
                    className="lute-btn lute-btn-sm lute-btn-danger"
                    onClick={() => onDeleteBook(book.id)}
                    aria-label={`Delete ${book.title}`}
                    title="Delete book"
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </div>

      {modalOpen && (
        <div className="lute-overlay" onClick={() => setModalOpen(false)}>
          <div
            className="lute-modal"
            role="dialog"
            aria-modal="true"
            aria-label="Add new book"
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h2 className="lute-section-title" style={{ fontSize: '1.2rem' }}>
                Add New Text to Library
              </h2>
              <button
                type="button"
                className="lute-icon-btn"
                onClick={() => setModalOpen(false)}
                aria-label="Close modal"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleCreateBook} style={{ display: 'flex', flexDirection: 'column', gap: '0.8rem' }}>
              <div className="lute-field">
                <label htmlFor="new-book-title">Title</label>
                <input
                  id="new-book-title"
                  data-testid="lute-new-book-title"
                  className="lute-input"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Article from El País"
                />
              </div>

              <div className="lute-field-row">
                <div className="lute-field">
                  <label htmlFor="new-book-lang">Language</label>
                  <select
                    id="new-book-lang"
                    className="lute-select"
                    value={languageId}
                    onChange={(e) => setLanguageId(e.target.value)}
                  >
                    {LANGUAGES.map((lang) => (
                      <option key={lang.id} value={lang.id}>
                        {lang.name} ({lang.nativeName})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="lute-field">
                  <label htmlFor="new-book-level">Level / Tag</label>
                  <input
                    id="new-book-level"
                    className="lute-input"
                    value={level}
                    onChange={(e) => setLevel(e.target.value)}
                    placeholder="A2, B1, N4..."
                  />
                </div>
              </div>

              <div className="lute-field">
                <label htmlFor="new-book-author">Author / Source (optional)</label>
                <input
                  id="new-book-author"
                  className="lute-input"
                  value={author}
                  onChange={(e) => setAuthor(e.target.value)}
                  placeholder="Author or publication"
                />
              </div>

              <div className="lute-field">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <label htmlFor="new-book-body">Text Content</label>
                  <label className="lute-btn lute-btn-sm" style={{ cursor: 'pointer', textTransform: 'none', letterSpacing: 0 }}>
                    <Upload size={13} />
                    <span>Load .txt file</span>
                    <input type="file" accept=".txt,text/plain" onChange={handleFileUpload} hidden />
                  </label>
                </div>
                <textarea
                  id="new-book-body"
                  data-testid="lute-new-book-text"
                  className="lute-textarea"
                  rows={8}
                  value={bodyText}
                  onChange={(e) => setBodyText(e.target.value)}
                  placeholder="Paste foreign-language paragraphs here. Long texts are paginated automatically..."
                />
              </div>

              {formError && <div className="lute-notice is-error">{formError}</div>}

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
                <button type="button" className="lute-btn" onClick={() => setModalOpen(false)}>
                  Cancel
                </button>
                <button type="submit" data-testid="lute-create-book-submit" className="lute-btn lute-btn-primary">
                  Add & Read
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
