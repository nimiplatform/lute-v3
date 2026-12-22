import { getNimiShell, type NimiShellElement } from '@nimiplatform/app-shell/runtime';
import {
  fetchLiveLuteContext,
  runReadingTutorStream,
  saveGlossToLute,
  stopActiveReadAloud,
  synthesizeReadAloud,
  type LuteLiveContext,
  type ParsedTutorGloss,
  type TutorMode,
} from './reading-tutor.js';
import { attachLuteScopeLifecycle, initNimiShellForLute } from './shell-bootstrap.js';

function isEmbeddedLuteFrame(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return true;
  }
  return window.self !== window.top;
}

function createElement<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

function cleanZws(raw: string | null | undefined): string {
  return (raw || '').replace(/\u200B/gu, '').replace(/\s+/gu, ' ').trim();
}

function isDarkPageTheme(): boolean {
  try {
    const bg = window.getComputedStyle(document.body).backgroundColor;
    const match = bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/u);
    if (!match) return false;
    const r = Number(match[1]);
    const g = Number(match[2]);
    const b = Number(match[3]);
    const luminance = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    return luminance < 0.45;
  } catch {
    return false;
  }
}

interface DomReadingSelection {
  readonly bookId?: number;
  readonly pageNum?: number;
  readonly termText: string;
  readonly sentence: string;
}

function readActiveLuteDomSelection(): DomReadingSelection {
  const bookInput = document.getElementById('book_id') as HTMLInputElement | null;
  const pageInput = document.getElementById('page_num') as HTMLInputElement | null;
  const parsedBookId = bookInput ? Number.parseInt(bookInput.value, 10) : Number.NaN;
  const parsedPageNum = pageInput ? Number.parseInt(pageInput.value, 10) : Number.NaN;

  let termText = '';
  let sentence = '';

  // 1. Check user text selection first.
  const domSelection = window.getSelection()?.toString() || '';
  if (cleanZws(domSelection)) {
    const cleanedSel = cleanZws(domSelection);
    if (cleanedSel.length <= 48 && cleanedSel.split(' ').length <= 5) {
      termText = cleanedSel;
    } else {
      sentence = cleanedSel;
    }
  }

  // 2. Check Lute's active reading word (clicked .kwordmarked or hovered .wordhover).
  const markedWord = document.querySelector<HTMLElement>('#thetext span.word.kwordmarked')
    ?? document.querySelector<HTMLElement>('#thetext span.word.wordhover');
  if (markedWord) {
    if (!termText) {
      termText = cleanZws(markedWord.getAttribute('data-text') || markedWord.textContent);
    }
    if (!sentence) {
      const sentenceEl = markedWord.closest<HTMLElement>('.textsentence');
      if (sentenceEl) {
        sentence = cleanZws(sentenceEl.textContent);
      }
    }
  }

  // 3. Check open term-edit iframe if a word is open in Lute's right pane.
  if (!termText) {
    try {
      const wordFrame = document.getElementById('wordframeid') as HTMLIFrameElement | null;
      const frameInput = wordFrame?.contentDocument?.getElementById('text') as HTMLInputElement | null;
      if (frameInput?.value) {
        termText = cleanZws(frameInput.value);
      }
    } catch {
      // Cross-origin or blank iframe — ignore safely.
    }
  }

  // 4. Fall back to the first visible sentence on the active reading page.
  if (!sentence) {
    const firstSentence = document.querySelector<HTMLElement>('#thetext .textsentence');
    if (firstSentence) {
      sentence = cleanZws(firstSentence.textContent);
    }
  }

  return {
    ...(Number.isSafeInteger(parsedBookId) && parsedBookId > 0 ? { bookId: parsedBookId } : {}),
    ...(Number.isSafeInteger(parsedPageNum) && parsedPageNum > 0 ? { pageNum: parsedPageNum } : {}),
    termText,
    sentence,
  };
}

function mountReadingTutorOverlay(shell: NimiShellElement | null): void {
  if (document.getElementById('lute-nimi-tutor-root')) {
    return;
  }

  const root = createElement('div');
  root.id = 'lute-nimi-tutor-root';

  // On-demand floating trigger — leaves Lute's menu bar and reading layout untouched.
  const fab = createElement('button', 'lute-nimi-fab', 'AI Tutor');
  fab.type = 'button';
  fab.setAttribute('aria-label', 'Open AI Reading Tutor');
  fab.title = 'AI Reading Tutor (Alt+T)';

  const backdrop = createElement('div', 'lute-nimi-backdrop');
  backdrop.hidden = true;
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-labelledby', 'lute-nimi-dialog-title');

  const panel = createElement('div', 'lute-nimi-panel');

  // Prevent typing inside the drawer from firing Lute's global reading keyboard shortcuts.
  for (const eventName of ['keydown', 'keyup', 'keypress'] as const) {
    panel.addEventListener(eventName, (event) => {
      if (eventName === 'keydown' && (event as KeyboardEvent).key === 'Escape') {
        return;
      }
      event.stopPropagation();
    });
  }

  const header = createElement('div', 'lute-nimi-header');
  const titleWrap = createElement('div');
  const title = createElement('h2', 'lute-nimi-title', 'AI Reading Tutor');
  title.id = 'lute-nimi-dialog-title';
  const subtitle = createElement(
    'p',
    'lute-nimi-subtitle',
    'AI explanations and read-aloud audio are generated on demand via your connected Nimi model using live LUTE v3 SQLite context.',
  );
  titleWrap.append(title, subtitle);

  const closeBtn = createElement('button', 'lute-nimi-close', '×');
  closeBtn.type = 'button';
  closeBtn.setAttribute('aria-label', 'Close AI Reading Tutor');
  header.append(titleWrap, closeBtn);

  const body = createElement('div', 'lute-nimi-body');
  const contextBox = createElement('div', 'lute-nimi-context');

  const modeRow = createElement('div', 'lute-nimi-modes');
  const modeOptions: Array<{ readonly mode: TutorMode; readonly label: string }> = [
    { mode: 'explain_term', label: 'Explain Term & Etymology' },
    { mode: 'sentence_grammar', label: 'Sentence Grammar' },
    { mode: 'usage_examples', label: 'Usage Examples' },
  ];

  let selectedMode: TutorMode = 'explain_term';
  const modeButtons = new Map<TutorMode, HTMLButtonElement>();
  const syncModeButtons = () => {
    for (const [mode, btn] of modeButtons) {
      btn.classList.toggle('is-active', mode === selectedMode);
      btn.setAttribute('aria-pressed', String(mode === selectedMode));
    }
  };
  for (const item of modeOptions) {
    const btn = createElement('button', 'lute-nimi-chip', item.label);
    btn.type = 'button';
    btn.addEventListener('click', () => {
      selectedMode = item.mode;
      syncModeButtons();
    });
    modeButtons.set(item.mode, btn);
    modeRow.append(btn);
  }
  syncModeButtons();

  const termFieldWrap = createElement('label', 'lute-nimi-field');
  termFieldWrap.append(createElement('span', 'lute-nimi-label', 'Selected word or phrase'));
  const termInput = createElement('input', 'lute-nimi-input');
  termInput.type = 'text';
  termInput.placeholder = 'Click a word in LUTE or type a term to explain...';
  termInput.setAttribute('aria-label', 'Selected word or phrase');
  termFieldWrap.append(termInput);

  const sentenceFieldWrap = createElement('label', 'lute-nimi-field');
  sentenceFieldWrap.append(createElement('span', 'lute-nimi-label', 'Context sentence or passage'));
  const sentenceInput = createElement('textarea', 'lute-nimi-textarea');
  sentenceInput.rows = 3;
  sentenceInput.placeholder = 'Active sentence from LUTE appears here automatically, or paste any sentence...';
  sentenceInput.setAttribute('aria-label', 'Context sentence or passage');
  sentenceFieldWrap.append(sentenceInput);

  const actionsRow = createElement('div', 'lute-nimi-actions');
  const askBtn = createElement('button', 'lute-nimi-btn lute-nimi-btn-primary', 'Ask AI Tutor');
  askBtn.type = 'button';
  const stopBtn = createElement('button', 'lute-nimi-btn lute-nimi-btn-secondary', 'Stop');
  stopBtn.type = 'button';
  stopBtn.hidden = true;
  const speakBtn = createElement('button', 'lute-nimi-btn lute-nimi-btn-secondary', 'Read Aloud');
  speakBtn.type = 'button';
  const refreshBtn = createElement('button', 'lute-nimi-btn lute-nimi-btn-secondary', 'Refresh Context');
  refreshBtn.type = 'button';
  actionsRow.append(askBtn, stopBtn, speakBtn, refreshBtn);

  const noticeBox = createElement('div', 'lute-nimi-notice');
  noticeBox.hidden = true;

  const outputBox = createElement('pre', 'lute-nimi-output');
  outputBox.hidden = true;

  const saveRow = createElement('div', 'lute-nimi-save-row');
  saveRow.hidden = true;
  const saveGlossBtn = createElement('button', 'lute-nimi-btn lute-nimi-btn-accent', 'Save Gloss to LUTE DB');
  saveGlossBtn.type = 'button';
  const saveStatus = createElement('span', 'lute-nimi-save-status');
  saveRow.append(saveGlossBtn, saveStatus);

  body.append(
    contextBox,
    modeRow,
    termFieldWrap,
    sentenceFieldWrap,
    actionsRow,
    noticeBox,
    outputBox,
    saveRow,
  );
  panel.append(header, body);
  backdrop.append(panel);
  root.append(fab, backdrop);
  document.body.append(root);

  let latestContext: LuteLiveContext | null = null;
  let latestParsedGloss: ParsedTutorGloss | null = null;
  let activeTutorAbort: AbortController | null = null;
  let activeAudioAbort: AbortController | null = null;
  let accountEpoch = 0;

  const setNotice = (message: string | null, isError = false) => {
    if (!message) {
      noticeBox.hidden = true;
      noticeBox.textContent = '';
      noticeBox.classList.remove('is-error');
      return;
    }
    noticeBox.hidden = false;
    noticeBox.textContent = message;
    noticeBox.classList.toggle('is-error', isError);
  };

  const renderContextSummary = (ctx: LuteLiveContext) => {
    contextBox.replaceChildren();
    const langLabel = ctx.activeLanguage ? ctx.activeLanguage.name : 'No language selected';
    const bookLabel = ctx.activeBook
      ? `${ctx.activeBook.title} (p.${ctx.activeBook.pageNum}/${ctx.activeBook.pageCount})`
      : 'No active book';
    contextBox.append(
      createElement(
        'div',
        'lute-nimi-context-head',
        `${langLabel} · ${bookLabel} · ${ctx.learningTerms.length} active learning term(s) in SQLite`,
      ),
    );

    if (ctx.existingTerm) {
      contextBox.append(
        createElement(
          'div',
          'lute-nimi-context-meta',
          `Saved in LUTE: "${ctx.existingTerm.text}" (status ${ctx.existingTerm.status})${ctx.existingTerm.translation ? ` — ${ctx.existingTerm.translation}` : ''}`,
        ),
      );
    }

    if (ctx.learningTerms.length > 0) {
      const chipsWrap = createElement('div', 'lute-nimi-term-chips');
      for (const term of ctx.learningTerms.slice(0, 8)) {
        const chip = createElement('button', 'lute-nimi-term-chip', term.text);
        chip.type = 'button';
        chip.title = term.translation || `Status ${term.status}`;
        chip.addEventListener('click', () => {
          termInput.value = term.text;
          termInput.focus();
        });
        chipsWrap.append(chip);
      }
      contextBox.append(chipsWrap);
    }
  };

  const loadContext = async (syncInputsFromDom: boolean) => {
    const domSel = readActiveLuteDomSelection();
    if (syncInputsFromDom) {
      if (domSel.termText) termInput.value = domSel.termText;
      if (domSel.sentence) sentenceInput.value = domSel.sentence;
    }
    contextBox.textContent = 'Reading live LUTE v3 SQLite context...';
    try {
      latestContext = await fetchLiveLuteContext({
        bookId: domSel.bookId,
        pageNum: domSel.pageNum,
        termText: termInput.value.trim() || domSel.termText,
      });
      renderContextSummary(latestContext);
    } catch (error) {
      contextBox.textContent = error instanceof Error ? error.message : 'Unable to load LUTE v3 context.';
    }
  };

  const openModal = () => {
    panel.classList.toggle('is-dark', isDarkPageTheme());
    backdrop.hidden = false;
    setNotice(null);
    saveStatus.textContent = '';
    void loadContext(true);
    termInput.focus();
  };

  const closeModal = () => {
    activeTutorAbort?.abort();
    activeTutorAbort = null;
    activeAudioAbort?.abort();
    activeAudioAbort = null;
    stopActiveReadAloud();
    backdrop.hidden = true;
  };

  fab.addEventListener('click', openModal);
  closeBtn.addEventListener('click', closeModal);
  backdrop.addEventListener('click', (event) => {
    if (event.target === backdrop) {
      closeModal();
    }
  });
  document.addEventListener('keydown', (event) => {
    if (event.altKey && (event.key === 't' || event.key === 'T')) {
      event.preventDefault();
      if (backdrop.hidden) openModal();
      else closeModal();
    } else if (event.key === 'Escape' && !backdrop.hidden) {
      closeModal();
    }
  });

  refreshBtn.addEventListener('click', () => {
    void loadContext(true);
  });

  stopBtn.addEventListener('click', () => {
    activeTutorAbort?.abort();
  });

  const resetPrivateAiAndTtsState = () => {
    accountEpoch += 1;
    activeTutorAbort?.abort();
    activeTutorAbort = null;
    activeAudioAbort?.abort();
    activeAudioAbort = null;
    stopActiveReadAloud();
    latestParsedGloss = null;
    askBtn.disabled = false;
    stopBtn.hidden = true;
    speakBtn.textContent = 'Read Aloud';
    outputBox.textContent = '';
    outputBox.hidden = true;
    saveRow.hidden = true;
    saveStatus.textContent = '';
    setNotice(null);
  };

  const detachScopeLifecycle = attachLuteScopeLifecycle(shell ?? document, {
    getSnapshot: () => getNimiShell(document)?.snapshot ?? shell?.snapshot ?? null,
    onAccountReset: () => {
      // Aborts active AI tutor streams and TTS synthesis/playback on revocation/sign-out/account switch
      // while preserving LUTE v3's local SQLite corpus and vocabulary progress untouched.
      resetPrivateAiAndTtsState();
    },
  });

  window.addEventListener(
    'pagehide',
    () => {
      detachScopeLifecycle();
      activeTutorAbort?.abort();
      activeTutorAbort = null;
      activeAudioAbort?.abort();
      activeAudioAbort = null;
      stopActiveReadAloud();
    },
    { once: true },
  );

  askBtn.addEventListener('click', async () => {
    if (activeTutorAbort) return;
    const runEpoch = accountEpoch;
    setNotice(null);
    saveRow.hidden = true;
    saveStatus.textContent = '';
    latestParsedGloss = null;

    if (!latestContext) {
      await loadContext(false);
    }
    if (runEpoch !== accountEpoch) {
      return;
    }

    const controller = new AbortController();
    activeTutorAbort = controller;
    askBtn.disabled = true;
    stopBtn.hidden = false;
    outputBox.hidden = false;
    outputBox.textContent = 'Asking AI Reading Tutor via Nimi Runtime...';

    try {
      const result = await runReadingTutorStream({
        mode: selectedMode,
        termText: termInput.value,
        sentence: sentenceInput.value,
        context: latestContext,
        signal: controller.signal,
        onDelta: (text) => {
          if (runEpoch !== accountEpoch || controller.signal.aborted) return;
          outputBox.textContent = text;
        },
      });

      if (runEpoch !== accountEpoch) {
        return;
      }

      if (result.status === 'completed') {
        outputBox.textContent = result.text;
        latestParsedGloss = result.parsedGloss;
        if (latestParsedGloss && termInput.value.trim() && latestContext?.activeLanguage) {
          saveRow.hidden = false;
        }
      } else if (result.status === 'connection-required') {
        outputBox.hidden = true;
        setNotice(
          'Configure the AI Reading Tutor model in Nimi Center to generate explanations. Your LUTE v3 SQLite library remains untouched.',
        );
      } else if (result.status === 'canceled') {
        setNotice('Generation canceled.');
      } else {
        setNotice(result.message, true);
      }
    } catch (error) {
      if (runEpoch !== accountEpoch) {
        return;
      }
      setNotice(error instanceof Error ? error.message : 'AI request failed.', true);
    } finally {
      if (activeTutorAbort === controller) {
        activeTutorAbort = null;
      }
      if (runEpoch === accountEpoch) {
        askBtn.disabled = false;
        stopBtn.hidden = true;
      }
    }
  });

  speakBtn.addEventListener('click', async () => {
    if (activeAudioAbort) {
      activeAudioAbort.abort();
      activeAudioAbort = null;
      stopActiveReadAloud();
      speakBtn.textContent = 'Read Aloud';
      return;
    }

    const textToSpeak = sentenceInput.value.trim() || termInput.value.trim();
    if (!textToSpeak) {
      setNotice('Select or enter a sentence or word to read aloud.', true);
      return;
    }

    const runEpoch = accountEpoch;
    setNotice(null);
    const controller = new AbortController();
    activeAudioAbort = controller;
    speakBtn.textContent = 'Stop Audio';

    try {
      const result = await synthesizeReadAloud({
        text: textToSpeak,
        languageCode: latestContext?.activeLanguage?.code || 'en',
        signal: controller.signal,
      });

      if (runEpoch !== accountEpoch || controller.signal.aborted) {
        return;
      }

      if (result.status === 'connection-required') {
        setNotice(
          'Optional Read Aloud requires a speech synthesis model configured on the "tts" slot in Nimi Center.',
        );
      } else if (result.status === 'failed') {
        setNotice(result.message, true);
      }
    } catch (error) {
      if (runEpoch !== accountEpoch || controller.signal.aborted) {
        return;
      }
      setNotice(error instanceof Error ? error.message : 'Read-aloud failed.', true);
    } finally {
      if (activeAudioAbort === controller) {
        activeAudioAbort = null;
      }
      if (runEpoch === accountEpoch) {
        speakBtn.textContent = 'Read Aloud';
      }
    }
  });

  saveGlossBtn.addEventListener('click', async () => {
    const termText = termInput.value.trim();
    const langId = latestContext?.activeLanguage?.id;
    const gloss = latestParsedGloss;
    if (!termText || !langId || !gloss) return;

    const runEpoch = accountEpoch;
    saveGlossBtn.disabled = true;
    saveStatus.textContent = 'Saving to lute.db...';
    try {
      const saved = await saveGlossToLute({
        languageId: langId,
        text: termText,
        translation: gloss.translation,
        ...(gloss.pronunciation ? { pronunciation: gloss.pronunciation } : {}),
        ...(gloss.parent ? { parent: gloss.parent } : {}),
      });
      if (runEpoch === accountEpoch) {
        saveStatus.textContent = `Saved "${saved.text}" (status ${saved.status}) to LUTE SQLite.`;
      }
      // Notify upstream Lute reading view to refresh term highlights immediately.
      window.postMessage({ event: 'LuteTermFormPosted' }, '*');
      void loadContext(false);
    } catch (error) {
      if (runEpoch === accountEpoch) {
        saveStatus.textContent = error instanceof Error ? error.message : 'Failed to save gloss.';
      }
    } finally {
      saveGlossBtn.disabled = false;
    }
  });
}

function boot(): void {
  if (isEmbeddedLuteFrame()) {
    return;
  }
  const shell = initNimiShellForLute();
  mountReadingTutorOverlay(shell);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
  boot();
}
