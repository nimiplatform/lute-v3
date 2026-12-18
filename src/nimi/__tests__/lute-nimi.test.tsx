import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { NIMI_CONNECTION_REQUIRED_REASON_CODE } from '@nimiplatform/app-shell';
import { App } from '../../App';
import { getLanguageById } from '../../lute/starterData';
import { synthesizeAndPlaySentenceAudio } from '../coach';
import {
  setRequireRuntimeOverride,
  startPassiveNimiLifecycleObserver,
  type NimiRequireRuntimeResult,
} from '../runtime';

function createMockTextScope(
  chunks: string[],
  options: {
    onCancel?: () => void;
    holdOpenUntilCancel?: boolean;
    capturedInputs?: unknown[];
  } = {},
) {
  const scopeController = new AbortController();
  const streamCancel = vi.fn(async () => {
    options.onCancel?.();
  });

  const streamTurn = vi.fn(async (input: unknown) => {
    options.capturedInputs?.push(input);
    let cancelled = false;
    let releaseHold: (() => void) | null = null;

    const cancel = async () => {
      cancelled = true;
      await streamCancel();
      releaseHold?.();
    };

    async function* gen() {
      for (const chunk of chunks) {
        if (cancelled) return;
        yield { type: 'delta', text: chunk };
      }
      if (options.holdOpenUntilCancel && !cancelled) {
        await new Promise<void>((resolve) => {
          releaseHold = resolve;
        });
        return;
      }
      if (!cancelled) {
        yield { type: 'completed' };
      }
    }

    const iterable = gen();
    return {
      cancel,
      [Symbol.asyncIterator]: () => iterable,
    };
  });

  const scope = {
    viewKey: 'test-account',
    signal: scopeController.signal,
    client: {
      ai: {
        text: { streamTurn },
        scenarioJobs: {
          submit: vi.fn(),
          subscribe: vi.fn(),
          cancel: vi.fn(),
        },
        artifacts: {
          read: vi.fn(),
        },
      },
    },
  };

  return { scope, scopeController, streamTurn, streamCancel };
}

describe('LUTE v3 Nimi adaptation & non-intrusive guarantees', () => {
  it('opens immediately offline with passive startup, zero model pills outside drawer, and live status propagation', async () => {
    const requireSpy = vi.fn(async (): Promise<NimiRequireRuntimeResult> => ({
      ok: false,
      reason: 'disconnected',
      reasonCode: NIMI_CONNECTION_REQUIRED_REASON_CODE,
      prompted: true,
    }));
    setRequireRuntimeOverride(requireSpy);

    const user = userEvent.setup();
    render(<App />);

    // Cold launch opens straight into starter book with ZERO requireNimiRuntime calls
    expect(screen.getByTestId('lute-book-title')).toHaveTextContent('Un café en Madrid');
    expect(requireSpy).not.toHaveBeenCalled();

    // ZERO <nimi-model-pill> elements exist until the AI Reading Coach drawer is opened
    expect(document.querySelectorAll('nimi-model-pill').length).toBe(0);

    // Click a recurring word ("cuaderno" appears twice on page 1 with initial status 3)
    const cuadernoTokensBefore = Array.from(
      document.querySelectorAll('[data-testid="lute-token"][data-term-key="cuaderno"]'),
    );
    expect(cuadernoTokensBefore.length).toBeGreaterThanOrEqual(2);
    expect(cuadernoTokensBefore.every((el) => el.getAttribute('data-status') === '3')).toBe(true);

    await user.click(cuadernoTokensBefore[0]);
    expect(screen.getByTestId('lute-inspector-term')).toHaveTextContent('cuaderno');

    // Click status 5 (Well Known) and confirm EVERY occurrence updates immediately & known % climbs
    const knownBefore = screen.getByTestId('lute-known-percent').textContent;
    await user.click(screen.getByTestId('lute-status-btn-5'));

    const cuadernoTokensAfter = Array.from(
      document.querySelectorAll('[data-testid="lute-token"][data-term-key="cuaderno"]'),
    );
    expect(cuadernoTokensAfter.every((el) => el.getAttribute('data-status') === '5')).toBe(true);
    const knownAfter = screen.getByTestId('lute-known-percent').textContent;
    expect(knownAfter).not.toBe(knownBefore);
  });

  it('streams Context Gloss via coach slot and applies gloss directly to the selected term', async () => {
    const capturedInputs: unknown[] = [];
    const { scope } = createMockTextScope(
      [
        'Translation: early morning; pre-dawn hours\n',
        'Pronunciation: ma-dru-GA-da\n',
        'Parent: madrugada\n',
        'Grammar: Feminine noun referring to the quiet hours between midnight and sunrise, used here with "cada" for a daily habit.',
      ],
      { capturedInputs },
    );

    const requireSpy = vi.fn(async (): Promise<NimiRequireRuntimeResult> => ({
      ok: true,
      scope: scope as never,
    }));
    setRequireRuntimeOverride(requireSpy);

    const user = userEvent.setup();
    render(<App />);

    // Select an unknown word ("calles" -> status 0)
    const callesToken = document.querySelector('[data-testid="lute-token"][data-term-key="calles"]')!;
    expect(callesToken.getAttribute('data-status')).toBe('0');
    await user.click(callesToken);

    // Open AI Reading Coach drawer -> model pill mounts ONLY inside opened drawer
    await user.click(screen.getByTestId('nimi-lute-ai-btn'));
    expect(screen.getByTestId('nimi-lute-ai-drawer')).toBeInTheDocument();
    expect(document.querySelector('nimi-model-pill[slot-id="coach"]')).not.toBeNull();

    // Run Context Gloss & verify on-demand requireNimiRuntime args
    await user.click(screen.getByTestId('nimi-lute-run-gloss-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('nimi-lute-apply-gloss-btn')).toBeInTheDocument();
    });

    expect(requireSpy).toHaveBeenCalledWith({
      feature: 'Context Gloss & Grammar',
      action: 'ai',
      slotId: 'coach',
    });
    expect(capturedInputs).toHaveLength(1);

    // Apply gloss to term -> updates status from 0 to 1 and populates Term Inspector
    await user.click(screen.getByTestId('nimi-lute-apply-gloss-btn'));
    await waitFor(() => {
      const updated = document.querySelector('[data-testid="lute-token"][data-term-key="calles"]');
      expect(updated?.getAttribute('data-status')).toBe('1');
    });
    expect(screen.getByTestId('lute-term-translation-input')).toHaveValue(
      'early morning; pre-dawn hours',
    );
  });

  it('streams an i+1 graded story reusing real status 1-3 learning words and adds it to Library & Reader', async () => {
    const capturedInputs: Array<{ messages: Array<{ role: string; text: string }> }> = [];
    const { scope } = createMockTextScope(
      [
        'TITLE: La librería de la madrugada\n',
        'LEVEL: i+1 A2\n',
        '---\n',
        'Cada madrugada el camarero abre la pequeña librería cerca de la plaza. ',
        'Sin embargo, hoy un viajero desconocido deja su cuaderno sobre la mesa.',
      ],
      { capturedInputs },
    );

    setRequireRuntimeOverride(async () => ({ ok: true, scope: scope as never }));

    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByTestId('nimi-lute-ai-btn'));
    await user.click(screen.getByTestId('nimi-lute-tab-story'));
    await user.type(screen.getByTestId('nimi-lute-story-topic-input'), 'Morning bookshop');
    await user.click(screen.getByTestId('nimi-lute-run-story-btn'));

    await waitFor(() => {
      expect(screen.getByTestId('nimi-lute-apply-story-btn')).toBeInTheDocument();
    });

    // Confirm prompt included real Spanish status 1-3 learning words (madrugada, librería, cuaderno)
    const promptUserText = capturedInputs[0].messages.find((m) => m.role === 'user')?.text ?? '';
    expect(promptUserText).toContain('madrugada');
    expect(promptUserText).toContain('librería');
    expect(promptUserText).toContain('cuaderno');

    // Apply story -> switches Reader directly to the new book with color-coded reused terms
    await user.click(screen.getByTestId('nimi-lute-apply-story-btn'));
    expect(screen.getByTestId('lute-book-title')).toHaveTextContent('La librería de la madrugada');
    const reusedToken = document.querySelector('[data-testid="lute-token"][data-term-key="madrugada"]');
    expect(reusedToken?.getAttribute('data-status')).toBe('1');
  });

  it('cancels cleanly without mutating button labels or showing redundant errors when disconnected', async () => {
    setRequireRuntimeOverride(async () => ({
      ok: false,
      reason: 'disconnected',
      reasonCode: NIMI_CONNECTION_REQUIRED_REASON_CODE,
      prompted: true,
    }));

    const user = userEvent.setup();
    render(<App />);

    const aiBtn = screen.getByTestId('nimi-lute-ai-btn');
    expect(aiBtn).toHaveTextContent('AI Reading Coach');

    const token = document.querySelector('[data-testid="lute-token"][data-term-key="madrugada"]')!;
    await user.click(token);
    await user.click(aiBtn);
    await user.click(screen.getByTestId('nimi-lute-run-gloss-btn'));

    // Button copy stays natural and no error alert appears (Nimi Center handles setup)
    expect(screen.getByTestId('nimi-lute-ai-btn')).toHaveTextContent('AI Reading Coach');
    expect(document.querySelector('.lute-notice.is-error')).toBeNull();
  });

  it('aborts active AI streams on transient nimi:scope-change({ scope: null }) while preserving books, vocab statuses, and AI drafts', async () => {
    const fakeShell = document.createElement('nimi-shell');
    document.body.appendChild(fakeShell);

    const onCancel = vi.fn();
    const { scope } = createMockTextScope(['Partial gloss draft about madrugada...'], {
      onCancel,
      holdOpenUntilCancel: true,
    });

    setRequireRuntimeOverride(async () => ({ ok: true, scope: scope as never }));

    const user = userEvent.setup();
    render(<App />);

    // First make a local vocabulary edit (status 4 on "madrugada")
    const madrugadaToken = document.querySelector('[data-testid="lute-token"][data-term-key="madrugada"]')!;
    await user.click(madrugadaToken);
    await user.click(screen.getByTestId('lute-status-btn-4'));
    expect(madrugadaToken.getAttribute('data-status')).toBe('4');

    // Start an in-flight AI gloss stream and enter a Story topic draft
    await user.click(screen.getByTestId('nimi-lute-ai-btn'));
    await user.click(screen.getByTestId('nimi-lute-run-gloss-btn'));

    await waitFor(() => {
      expect(screen.getByTestId('nimi-lute-gloss-result')).toHaveTextContent('Partial gloss draft');
    });

    // Emit transient disconnect: nimi:scope-change({ scope: null, retained: true })
    await act(async () => {
      fakeShell.dispatchEvent(
        new CustomEvent('nimi:scope-change', {
          detail: { scope: null, retained: true, reason: 'transient-disconnect' },
        }),
      );
    });

    // Active stream MUST be aborted
    await waitFor(() => {
      expect(onCancel).toHaveBeenCalledTimes(1);
    });

    // Books, vocabulary status edit (status 4), AND partial AI draft MUST remain intact!
    expect(screen.getByTestId('lute-book-title')).toHaveTextContent('Un café en Madrid');
    const madrugadaAfter = document.querySelector('[data-testid="lute-token"][data-term-key="madrugada"]');
    expect(madrugadaAfter?.getAttribute('data-status')).toBe('4');
    expect(screen.getByTestId('nimi-lute-gloss-result')).toHaveTextContent('Partial gloss draft');

    fakeShell.remove();
  });

  it('exercises optional speech slot audio synthesis on demand and stops cleanly', async () => {
    const audioBytes = new Uint8Array([1, 2, 3, 4]);
    const playSpy = vi.fn(async () => undefined);
    const submitSpy = vi.fn(async () => ({
      job: {
        jobId: 'job-speech-1',
        status: 'completed',
        artifacts: [{ artifactId: 'art-1', mimeType: 'audio/mpeg', bytes: audioBytes }],
      },
    }));

    const scope = {
      signal: new AbortController().signal,
      client: {
        ai: {
          scenarioJobs: {
            submit: submitSpy,
            subscribe: vi.fn(),
            cancel: vi.fn(),
          },
          artifacts: { read: vi.fn() },
        },
      },
    };
    setRequireRuntimeOverride(async () => ({ ok: true, scope: scope as never }));

    const result = await synthesizeAndPlaySentenceAudio({
      text: 'Cada madrugada Elena camina hasta la librería.',
      language: getLanguageById('es'),
      playAudio: playSpy,
    });

    expect(result.status).toBe('played');
    expect(submitSpy).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'speech-synthesize', language: 'es-ES' }),
      { selection: { slotId: 'speech' } },
    );
    expect(playSpy).toHaveBeenCalledWith(audioBytes, 'audio/mpeg', expect.any(AbortSignal));

    // Also verify lifecycle observer cleans up cleanly without throwing
    const stop = startPassiveNimiLifecycleObserver({ resolveShell: async () => null });
    stop();
  });
});
