import { ExternalLink, Save, Sparkles, Square, Trash2, Volume2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { TERM_STATUS_MAP } from '../lute/types';
import type { LanguageConfig, SelectedTermTarget, Term, TermStatus } from '../lute/types';

export interface TermInspectorProps {
  readonly language: LanguageConfig;
  readonly selection: SelectedTermTarget | null;
  readonly term: Term | null;
  readonly occurrenceCount: number;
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
  readonly onQuickSetStatus: (status: TermStatus) => void;
  readonly onDeleteTerm: (termId: string) => void;
  readonly onOpenCoachForTerm: () => void;
  readonly speakingSentence: boolean;
  readonly onToggleReadSentence: (sentence: string) => void;
}

const LEARNING_STATUSES: readonly TermStatus[] = [1, 2, 3, 4, 5];

export function TermInspector({
  language,
  selection,
  term,
  occurrenceCount,
  onSaveTerm,
  onQuickSetStatus,
  onDeleteTerm,
  onOpenCoachForTerm,
  speakingSentence,
  onToggleReadSentence,
}: TermInspectorProps) {
  const [translation, setTranslation] = useState('');
  const [pronunciation, setPronunciation] = useState('');
  const [parent, setParent] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [notes, setNotes] = useState('');
  const [status, setStatus] = useState<TermStatus>(0);
  const [savedFlash, setSavedFlash] = useState(false);

  const selectionKey = selection ? `${selection.languageId}::${selection.normalizedKey}` : '';

  useEffect(() => {
    if (!selection) return;
    setStatus(term?.status ?? 0);
    setTranslation(term?.translation ?? '');
    setPronunciation(term?.pronunciation ?? '');
    setParent(term?.parent ?? '');
    setTagsText(term ? term.tags.join(', ') : '');
    setNotes(term?.notes ?? '');
    setSavedFlash(false);
  }, [
    selectionKey,
    term?.status,
    term?.translation,
    term?.pronunciation,
    term?.parent,
    term?.notes,
    term?.updatedAt,
  ]);

  if (!selection) {
    return (
      <aside className="lute-inspector" data-testid="lute-term-inspector" aria-label="Term Inspector">
        <div className="lute-empty-inspector">
          <p style={{ marginTop: 0, fontWeight: 600, color: 'var(--lute-ink)' }}>Term Inspector</p>
          <p>
            Click any highlighted word in the text to view or edit its translation, pronunciation,
            root word, tags, and mastery level.
          </p>
          <p>
            Press <span className="lute-kbd">1</span>–<span className="lute-kbd">5</span> for quick
            grading, or hold <span className="lute-kbd">Shift</span> + click a second word to save a
            multi-word phrase.
          </p>
        </div>
      </aside>
    );
  }

  const parsedTags = tagsText
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const effectiveStatus: TermStatus = status === 0 ? 1 : status;
    setStatus(effectiveStatus);
    onSaveTerm({
      languageId: selection.languageId,
      text: term?.text || selection.text,
      status: effectiveStatus,
      translation: translation.trim(),
      pronunciation: pronunciation.trim(),
      parent: parent.trim(),
      tags: parsedTags,
      notes: notes.trim(),
    });
    setSavedFlash(true);
    window.setTimeout(() => setSavedFlash(false), 1400);
  };

  const handleStatusClick = (nextStatus: TermStatus) => {
    setStatus(nextStatus);
    onQuickSetStatus(nextStatus);
  };

  const dictUrl = language.dictionaryUrlTemplate.replace(
    '{term}',
    encodeURIComponent(selection.text),
  );

  return (
    <aside className="lute-inspector" data-testid="lute-term-inspector" aria-label="Term Inspector">
      <div className="lute-inspector-header">
        <div>
          <h2 className="lute-inspector-word" data-testid="lute-inspector-term">
            {selection.text}
          </h2>
          <div className="lute-inspector-sub">
            <span className="lute-badge">{TERM_STATUS_MAP[status].label}</span>
            {selection.isPhrase && <span className="lute-badge">Phrase</span>}
            <span>
              {occurrenceCount} {occurrenceCount === 1 ? 'occurrence' : 'occurrences'} in book
            </span>
          </div>
        </div>
        <a
          href={dictUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="lute-btn lute-btn-sm"
          title={`Look up "${selection.text}" in external dictionary`}
        >
          <ExternalLink size={13} />
          <span>Dict</span>
        </a>
      </div>

      {selection.sentenceText && (
        <div className="lute-sentence-box">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.5rem' }}>
            <span>{selection.sentenceText}</span>
            <button
              type="button"
              data-testid="lute-inspector-read-btn"
              className="lute-icon-btn"
              onClick={() => onToggleReadSentence(selection.sentenceText)}
              title={speakingSentence ? 'Stop read-aloud' : 'Read sentence aloud'}
              aria-label={speakingSentence ? 'Stop read-aloud' : 'Read sentence aloud'}
            >
              {speakingSentence ? <Square size={14} /> : <Volume2 size={14} />}
            </button>
          </div>
        </div>
      )}

      <div>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: '0.35rem',
            fontSize: '0.74rem',
            color: 'var(--lute-ink-muted)',
            fontWeight: 600,
            textTransform: 'uppercase',
            letterSpacing: '0.04em',
          }}
        >
          <span>Mastery Level</span>
          <span>Keys 1–5</span>
        </div>
        <div className="lute-status-grid">
          {LEARNING_STATUSES.map((lvl) => (
            <button
              key={lvl}
              type="button"
              data-testid={`lute-status-btn-${lvl}`}
              className={`lute-status-pill status-${lvl} ${status === lvl ? 'is-active' : ''}`}
              onClick={() => handleStatusClick(lvl)}
              title={`${TERM_STATUS_MAP[lvl].label} — ${TERM_STATUS_MAP[lvl].description} (key ${lvl})`}
            >
              {lvl}
            </button>
          ))}
        </div>
        <div className="lute-status-extra" style={{ marginTop: '0.4rem' }}>
          <button
            type="button"
            data-testid="lute-status-btn-99"
            className={`lute-status-pill ${status === 99 ? 'is-active' : ''}`}
            onClick={() => handleStatusClick(99)}
            title="Mark as Known (key 9)"
          >
            Known (9)
          </button>
          <button
            type="button"
            data-testid="lute-status-btn-98"
            className={`lute-status-pill ${status === 98 ? 'is-active' : ''}`}
            onClick={() => handleStatusClick(98)}
            title="Ignore token (key i)"
          >
            Ignore (i)
          </button>
        </div>
      </div>

      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '0.7rem' }}>
        <div className="lute-field">
          <label htmlFor="lute-term-translation">Translation</label>
          <input
            id="lute-term-translation"
            data-testid="lute-term-translation-input"
            className="lute-input"
            type="text"
            value={translation}
            onChange={(e) => setTranslation(e.target.value)}
            placeholder="Meaning in this context..."
          />
        </div>

        <div className="lute-field-row">
          <div className="lute-field">
            <label htmlFor="lute-term-pronunciation">Pronunciation</label>
            <input
              id="lute-term-pronunciation"
              data-testid="lute-term-pronunciation-input"
              className="lute-input"
              type="text"
              value={pronunciation}
              onChange={(e) => setPronunciation(e.target.value)}
              placeholder="IPA / romaji"
            />
          </div>
          <div className="lute-field">
            <label htmlFor="lute-term-parent">Parent / Root</label>
            <input
              id="lute-term-parent"
              data-testid="lute-term-parent-input"
              className="lute-input"
              type="text"
              value={parent}
              onChange={(e) => setParent(e.target.value)}
              placeholder="Dictionary form"
            />
          </div>
        </div>

        <div className="lute-field">
          <label htmlFor="lute-term-tags">Tags</label>
          <input
            id="lute-term-tags"
            className="lute-input"
            type="text"
            value={tagsText}
            onChange={(e) => setTagsText(e.target.value)}
            placeholder="verb, idiom, travel (comma-separated)"
          />
        </div>

        <div className="lute-field">
          <label htmlFor="lute-term-notes">Notes</label>
          <textarea
            id="lute-term-notes"
            data-testid="lute-term-notes-input"
            className="lute-textarea"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Grammar notes, usage hints, mnemonic..."
          />
        </div>

        <div className="lute-inspector-actions">
          <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
            <button
              type="submit"
              data-testid="lute-save-term-btn"
              className="lute-btn lute-btn-primary"
            >
              <Save size={14} />
              <span>{savedFlash ? 'Saved' : 'Save Term'}</span>
            </button>
            <button
              type="button"
              data-testid="lute-inspector-coach-btn"
              className="lute-btn lute-btn-soft"
              onClick={onOpenCoachForTerm}
            >
              <Sparkles size={14} />
              <span>Context Gloss</span>
            </button>
          </div>
          {term && (
            <button
              type="button"
              className="lute-btn lute-btn-sm lute-btn-danger"
              onClick={() => onDeleteTerm(term.id)}
              title="Reset term back to Unknown"
              aria-label="Reset term back to Unknown"
            >
              <Trash2 size={13} />
            </button>
          )}
        </div>
      </form>
    </aside>
  );
}
