import { BookPlus, Check, Sparkles, Square, Volume2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { LanguageConfig, SelectedTermTarget, Term } from '../lute/types';
import {
  streamContextGloss,
  streamGradedStory,
  type ParsedGloss,
  type ParsedGradedStory,
} from '../nimi/coach';

export type CoachDrawerTab = 'gloss' | 'story';

export interface CoachDraftState {
  readonly glossRawText: string;
  readonly glossResult: ParsedGloss | null;
  readonly glossTermKey: string;
  readonly storyTopic: string;
  readonly storyLength: 'short' | 'medium';
  readonly storyRawText: string;
  readonly storyResult: ParsedGradedStory | null;
}

export interface AiCoachDrawerProps {
  readonly open: boolean;
  readonly tab: CoachDrawerTab;
  readonly onChangeTab: (tab: CoachDrawerTab) => void;
  readonly onClose: () => void;
  readonly language: LanguageConfig;
  readonly selection: SelectedTermTarget | null;
  readonly selectedTerm: Term | null;
  readonly learningTerms: readonly Term[];
  readonly knownTerms: readonly Term[];
  readonly draft: CoachDraftState;
  readonly onUpdateDraft: (updater: (prev: CoachDraftState) => CoachDraftState) => void;
  readonly onApplyGloss: (gloss: ParsedGloss) => void;
  readonly onApplyStory: (story: ParsedGradedStory) => void;
  readonly speakingSentence: boolean;
  readonly onToggleReadSentence: (sentence: string) => void;
}

export function AiCoachDrawer({
  open,
  tab,
  onChangeTab,
  onClose,
  language,
  selection,
  selectedTerm,
  learningTerms,
  knownTerms,
  draft,
  onUpdateDraft,
  onApplyGloss,
  onApplyStory,
  speakingSentence,
  onToggleReadSentence,
}: AiCoachDrawerProps) {
  const [glossBusy, setGlossBusy] = useState(false);
  const [glossError, setGlossError] = useState('');
  const [glossApplied, setGlossApplied] = useState(false);
  const glossAbortRef = useRef<AbortController | null>(null);

  const [storyBusy, setStoryBusy] = useState(false);
  const [storyError, setStoryError] = useState('');
  const storyAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (document.activeElement?.tagName.toUpperCase() === 'NIMI-SHELL') return;
      onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    setGlossApplied(false);
  }, [selection?.normalizedKey]);

  if (!open) {
    return null;
  }

  const handleRunGloss = async () => {
    if (!selection) return;
    glossAbortRef.current?.abort();
    const controller = new AbortController();
    glossAbortRef.current = controller;
    setGlossBusy(true);
    setGlossError('');
    setGlossApplied(false);

    onUpdateDraft((prev) => ({
      ...prev,
      glossTermKey: selection.normalizedKey,
      glossRawText: '',
      glossResult: null,
    }));

    const outcome = await streamContextGloss({
      termText: selection.text,
      sentence: selection.sentenceText,
      paragraph: selection.paragraphText,
      language,
      existingTerm: selectedTerm,
      signal: controller.signal,
      onDelta: (_delta, accumulated) => {
        onUpdateDraft((prev) => ({ ...prev, glossRawText: accumulated }));
      },
    });

    if (glossAbortRef.current === controller) {
      glossAbortRef.current = null;
    }
    setGlossBusy(false);

    if (outcome.status === 'connection-required') {
      // Nimi Center handles connection / slot guidance directly.
      return;
    }
    if (outcome.status === 'cancelled') {
      if (outcome.partialText) {
        onUpdateDraft((prev) => ({ ...prev, glossRawText: outcome.partialText }));
      }
      return;
    }
    if (outcome.status === 'failed') {
      setGlossError(outcome.message);
      return;
    }

    onUpdateDraft((prev) => ({
      ...prev,
      glossTermKey: selection.normalizedKey,
      glossRawText: outcome.gloss.rawText,
      glossResult: outcome.gloss,
    }));
  };

  const handleStopGloss = () => {
    glossAbortRef.current?.abort();
    glossAbortRef.current = null;
    setGlossBusy(false);
  };

  const handleSaveGloss = () => {
    if (!draft.glossResult) return;
    onApplyGloss(draft.glossResult);
    setGlossApplied(true);
  };

  const handleRunStory = async () => {
    storyAbortRef.current?.abort();
    const controller = new AbortController();
    storyAbortRef.current = controller;
    setStoryBusy(true);
    setStoryError('');

    onUpdateDraft((prev) => ({
      ...prev,
      storyRawText: '',
      storyResult: null,
    }));

    const outcome = await streamGradedStory({
      language,
      learningTerms,
      knownTerms,
      topic: draft.storyTopic,
      targetLength: draft.storyLength,
      signal: controller.signal,
      onDelta: (_delta, accumulated) => {
        onUpdateDraft((prev) => ({ ...prev, storyRawText: accumulated }));
      },
    });

    if (storyAbortRef.current === controller) {
      storyAbortRef.current = null;
    }
    setStoryBusy(false);

    if (outcome.status === 'connection-required') {
      // Nimi Center handles connection / slot guidance directly.
      return;
    }
    if (outcome.status === 'cancelled') {
      if (outcome.partialText) {
        onUpdateDraft((prev) => ({ ...prev, storyRawText: outcome.partialText }));
      }
      return;
    }
    if (outcome.status === 'failed') {
      setStoryError(outcome.message);
      return;
    }

    onUpdateDraft((prev) => ({
      ...prev,
      storyRawText: outcome.story.rawText,
      storyResult: outcome.story,
    }));
  };

  const handleStopStory = () => {
    storyAbortRef.current?.abort();
    storyAbortRef.current = null;
    setStoryBusy(false);
  };

  return (
    <div className="lute-drawer-backdrop" onClick={onClose}>
      <aside
        className="lute-drawer"
        role="complementary"
        aria-label="AI Reading Coach"
        data-testid="nimi-lute-ai-drawer"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="lute-drawer-header">
          <h2 className="lute-drawer-title">
            <Sparkles size={17} style={{ color: 'var(--lute-accent)' }} />
            <span>AI Reading Coach</span>
          </h2>
          <button
            type="button"
            className="lute-icon-btn"
            onClick={onClose}
            aria-label="Close AI Reading Coach"
          >
            <X size={18} />
          </button>
        </div>

        <div className="lute-drawer-model-bar">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
            <span>Coach model</span>
            <nimi-model-pill slot-id="coach" />
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
            <span>Read-aloud</span>
            <nimi-model-pill slot-id="speech" />
          </div>
        </div>

        <div className="lute-drawer-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'gloss'}
            data-testid="nimi-lute-tab-gloss"
            className={`lute-nav-btn ${tab === 'gloss' ? 'is-active' : ''}`}
            style={{ justifyContent: 'center' }}
            onClick={() => onChangeTab('gloss')}
          >
            Context Gloss & Grammar
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'story'}
            data-testid="nimi-lute-tab-story"
            className={`lute-nav-btn ${tab === 'story' ? 'is-active' : ''}`}
            style={{ justifyContent: 'center' }}
            onClick={() => onChangeTab('story')}
          >
            Generate i+1 Story
          </button>
        </div>

        <div className="lute-drawer-body">
          {tab === 'gloss' && (
            <>
              {selection ? (
                <>
                  <div className="lute-coach-card">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                      <strong style={{ fontFamily: 'var(--font-serif)', fontSize: '1.15rem' }}>
                        {selection.text}
                      </strong>
                      <span className="lute-badge">{language.name}</span>
                    </div>
                    <div className="lute-sentence-box">{selection.sentenceText}</div>
                    <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        data-testid="nimi-lute-run-gloss-btn"
                        className="lute-btn lute-btn-primary"
                        disabled={glossBusy}
                        onClick={() => void handleRunGloss()}
                      >
                        <Sparkles size={14} />
                        <span>{glossBusy ? 'Analyzing context...' : 'Explain in Context'}</span>
                      </button>
                      {glossBusy && (
                        <button type="button" className="lute-btn" onClick={handleStopGloss}>
                          <Square size={13} />
                          <span>Stop</span>
                        </button>
                      )}
                      <button
                        type="button"
                        data-testid="nimi-lute-read-aloud-btn"
                        className="lute-btn"
                        onClick={() => onToggleReadSentence(selection.sentenceText)}
                      >
                        {speakingSentence ? <Square size={14} /> : <Volume2 size={14} />}
                        <span>{speakingSentence ? 'Stop Audio' : 'Read Sentence'}</span>
                      </button>
                    </div>
                  </div>

                  {glossError && <div className="lute-notice is-error">{glossError}</div>}

                  {(draft.glossRawText || draft.glossResult) && (
                    <div className="lute-coach-card" data-testid="nimi-lute-gloss-result">
                      {draft.glossResult ? (
                        <>
                          <div>
                            <div style={{ fontSize: '0.73rem', textTransform: 'uppercase', color: 'var(--lute-ink-muted)', fontWeight: 600 }}>
                              Contextual Translation
                            </div>
                            <div style={{ fontSize: '1rem', fontWeight: 600, marginTop: '0.15rem' }}>
                              {draft.glossResult.translation}
                            </div>
                          </div>
                          {(draft.glossResult.pronunciation || draft.glossResult.parent) && (
                            <div className="lute-book-meta">
                              {draft.glossResult.pronunciation && (
                                <span className="lute-badge">{draft.glossResult.pronunciation}</span>
                              )}
                              {draft.glossResult.parent && (
                                <span className="lute-badge">Root: {draft.glossResult.parent}</span>
                              )}
                            </div>
                          )}
                          {draft.glossResult.grammarNote && (
                            <div className="lute-coach-output">{draft.glossResult.grammarNote}</div>
                          )}
                          <div>
                            <button
                              type="button"
                              data-testid="nimi-lute-apply-gloss-btn"
                              className="lute-btn lute-btn-primary"
                              onClick={handleSaveGloss}
                            >
                              <Check size={14} />
                              <span>{glossApplied ? 'Saved to Term' : 'Save Gloss to Term'}</span>
                            </button>
                          </div>
                        </>
                      ) : (
                        <div className="lute-coach-output">{draft.glossRawText}</div>
                      )}
                    </div>
                  )}
                </>
              ) : (
                <div className="lute-notice">
                  Select any word or multi-word phrase in the Reader to get a contextual gloss,
                  conjugation breakdown, and root lemma.
                </div>
              )}
            </>
          )}

          {tab === 'story' && (
            <>
              <div className="lute-coach-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong style={{ fontSize: '0.92rem' }}>
                    {language.name} Vocabulary Calibration
                  </strong>
                  <span className="lute-badge">
                    {learningTerms.length} learning · {knownTerms.length} known
                  </span>
                </div>
                {learningTerms.length > 0 ? (
                  <div className="lute-chip-list">
                    {learningTerms.slice(0, 12).map((t) => (
                      <span key={t.id} className={`lute-chip status-${t.status}`}>
                        {t.text}
                      </span>
                    ))}
                  </div>
                ) : (
                  <div style={{ fontSize: '0.82rem', color: 'var(--lute-ink-muted)' }}>
                    Grade words as status 1–3 while reading to target them automatically in generated stories.
                  </div>
                )}

                <div className="lute-field">
                  <label htmlFor="coach-story-topic">Topic or Setting (optional)</label>
                  <input
                    id="coach-story-topic"
                    data-testid="nimi-lute-story-topic-input"
                    className="lute-input"
                    value={draft.storyTopic}
                    onChange={(e) =>
                      onUpdateDraft((prev) => ({ ...prev, storyTopic: e.target.value }))
                    }
                    placeholder="e.g. A morning market, a missed train, meeting a neighbor..."
                  />
                </div>

                <div className="lute-field">
                  <label htmlFor="coach-story-length">Story Length</label>
                  <select
                    id="coach-story-length"
                    className="lute-select"
                    value={draft.storyLength}
                    onChange={(e) =>
                      onUpdateDraft((prev) => ({
                        ...prev,
                        storyLength: e.target.value === 'medium' ? 'medium' : 'short',
                      }))
                    }
                  >
                    <option value="short">Short (~120–160 words)</option>
                    <option value="medium">Medium (~200–260 words)</option>
                  </select>
                </div>

                <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    data-testid="nimi-lute-run-story-btn"
                    className="lute-btn lute-btn-primary"
                    disabled={storyBusy}
                    onClick={() => void handleRunStory()}
                  >
                    <Sparkles size={14} />
                    <span>{storyBusy ? 'Writing i+1 story...' : 'Generate i+1 Story'}</span>
                  </button>
                  {storyBusy && (
                    <button type="button" className="lute-btn" onClick={handleStopStory}>
                      <Square size={13} />
                      <span>Stop</span>
                    </button>
                  )}
                </div>
              </div>

              {storyError && <div className="lute-notice is-error">{storyError}</div>}

              {(draft.storyRawText || draft.storyResult) && (
                <div className="lute-coach-card" data-testid="nimi-lute-story-result">
                  {draft.storyResult ? (
                    <>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                        <strong style={{ fontFamily: 'var(--font-serif)', fontSize: '1.08rem' }}>
                          {draft.storyResult.title}
                        </strong>
                        <span className="lute-badge">{draft.storyResult.level}</span>
                      </div>
                      {draft.storyResult.reusedTerms.length > 0 && (
                        <div className="lute-chip-list">
                          {draft.storyResult.reusedTerms.map((word) => (
                            <span key={word} className="lute-chip">
                              Reused: {word}
                            </span>
                          ))}
                        </div>
                      )}
                      <div className="lute-coach-output" style={{ fontFamily: 'var(--font-serif)' }}>
                        {draft.storyResult.text}
                      </div>
                      <div>
                        <button
                          type="button"
                          data-testid="nimi-lute-apply-story-btn"
                          className="lute-btn lute-btn-primary"
                          onClick={() => onApplyStory(draft.storyResult!)}
                        >
                          <BookPlus size={14} />
                          <span>Add Story to Library & Read</span>
                        </button>
                      </div>
                    </>
                  ) : (
                    <div className="lute-coach-output" style={{ fontFamily: 'var(--font-serif)' }}>
                      {draft.storyRawText}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </aside>
    </div>
  );
}
