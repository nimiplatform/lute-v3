import { describe, expect, it, vi } from 'vitest';
import type { NimiAppSessionSnapshot } from '@nimiplatform/app-shell';
import {
  buildReadingTutorMessages,
  parseTutorGloss,
  runReadingTutorStream,
  synthesizeReadAloud,
  TTS_SLOT_ID,
  TUTOR_SLOT_ID,
  type LuteLiveContext,
} from '../../src-nimi/reading-tutor.js';
import {
  attachLuteScopeLifecycle,
  resolveLuteSnapshotViewKey,
  type LuteScopeResetReason,
} from '../../src-nimi/scope-lifecycle.js';

const sampleContext: LuteLiveContext = {
  version: '3.10.3',
  languages: [
    { id: 1, code: 'es', name: 'Spanish', rightToLeft: false, showRomanization: false },
  ],
  activeLanguage: { id: 1, code: 'es', name: 'Spanish', rightToLeft: false, showRomanization: false },
  activeBook: {
    id: 4,
    title: 'El Café de la Mañana',
    pageNum: 1,
    pageCount: 2,
    pageText: 'Buenos días, amigo. Quiero un café con leche en la biblioteca tranquila.',
  },
  existingTerm: {
    id: '12',
    text: 'buenos días',
    translation: 'good morning',
    pronunciation: 'BWEH-nos DEE-ahs',
    status: 2,
  },
  learningTerms: [
    { id: '12', text: 'buenos días', translation: 'good morning', pronunciation: '', status: 2 },
    { id: '13', text: 'biblioteca', translation: 'library', pronunciation: '', status: 1 },
  ],
};

describe('Nimi AI Reading Tutor Helpers', () => {
  it('declares expected slot IDs matching nimi.app.yaml', () => {
    expect(TUTOR_SLOT_ID).toBe('tutor');
    expect(TTS_SLOT_ID).toBe('tts');
  });

  it('builds grounded term explanation messages from live LUTE SQLite context', () => {
    const messages = buildReadingTutorMessages({
      mode: 'explain_term',
      termText: 'buenos días',
      sentence: 'Buenos días, amigo.',
      context: sampleContext,
    });

    expect(messages).toHaveLength(2);
    expect(messages[0]?.role).toBe('system');
    expect(messages[0]?.text).toContain('Spanish');
    expect(messages[0]?.text).toContain('Translation:');
    expect(messages[1]?.role).toBe('user');
    expect(messages[1]?.text).toContain('El Café de la Mañana (Page 1)');
    expect(messages[1]?.text).toContain('Selected Term: buenos días');
    expect(messages[1]?.text).toContain('Existing Saved Gloss in LUTE: good morning');
    expect(messages[1]?.text).toContain('Buenos días, amigo.');
  });

  it('parses structured AI gloss lines cleanly for saving back to lute.db', () => {
    const parsed = parseTutorGloss(
      [
        '**Translation:** good morning; hello (morning greeting)',
        'Pronunciation: /BWEH-nos DEE-ahs/',
        'Parent: día',
        'Etymology & Grammar: Masculine plural adjective + plural noun used idiomatically as a greeting.',
      ].join('\n'),
      'buenos días',
    );

    expect(parsed.translation).toBe('good morning; hello (morning greeting)');
    expect(parsed.pronunciation).toBe('BWEH-nos DEE-ahs');
    expect(parsed.parent).toBe('día');
    expect(parsed.explanation).toContain('idiomatically');
  });

  it('fails closed cleanly with connection-required when optional tts slot is unconfigured without blocking reading', async () => {
    const blockedResult = {
      ok: false as const,
      reason: 'slot-unconfigured' as const,
      reasonCode: 'NIMI_CONNECTION_REQUIRED' as const,
      prompted: true,
      slotId: 'tts',
    };
    const mockRequireRuntime = vi.fn().mockResolvedValue(blockedResult);

    const result = await synthesizeReadAloud({
      text: 'Buenos días, amigo.',
      languageCode: 'es',
      requireRuntime: mockRequireRuntime as never,
    });

    expect(mockRequireRuntime).toHaveBeenCalledWith({
      feature: 'Read Aloud',
      action: 'ai',
      slotId: 'tts',
    });
    expect(result.status).toBe('connection-required');
  });

  it('returns connection-required for tutor slot when Nimi Runtime is not connected', async () => {
    const blockedResult = {
      ok: false as const,
      reason: 'disconnected' as const,
      reasonCode: 'NIMI_CONNECTION_REQUIRED' as const,
      prompted: true,
      slotId: 'tutor',
    };
    const mockRequireRuntime = vi.fn().mockResolvedValue(blockedResult);

    const result = await runReadingTutorStream({
      mode: 'explain_term',
      termText: 'biblioteca',
      sentence: 'Quiero leer en la biblioteca.',
      context: sampleContext,
      requireRuntime: mockRequireRuntime as never,
    });

    expect(mockRequireRuntime).toHaveBeenCalledWith({
      feature: 'AI Reading Tutor',
      action: 'ai',
      slotId: 'tutor',
    });
    expect(result.status).toBe('connection-required');
  });

  it('submits optional speech-synthesize scenario job on tts slot and plays audio when configured', async () => {
    const audioBytes = new Uint8Array([82, 73, 70, 70, 0, 0, 0, 0]);
    const submit = vi.fn().mockResolvedValue({
      job: {
        jobId: 'job-tts-1',
        status: 'completed',
        artifacts: [{ artifactId: 'art-tts-1', mimeType: 'audio/wav', bytes: audioBytes }],
      },
    });
    const mockRequireRuntime = vi.fn().mockResolvedValue({
      ok: true,
      scope: {
        signal: new AbortController().signal,
        client: {
          ai: {
            scenarioJobs: { submit, subscribe: vi.fn(), cancel: vi.fn() },
            artifacts: { read: vi.fn() },
          },
        },
      },
    });
    const playAudio = vi.fn().mockResolvedValue(undefined);

    const result = await synthesizeReadAloud({
      text: 'Buenos días, amigo.',
      languageCode: 'es',
      playAudio,
      requireRuntime: mockRequireRuntime as never,
    });

    expect(submit).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'speech-synthesize',
        text: 'Buenos días, amigo.',
        language: 'es',
        audioFormat: 'wav',
      }),
      { selection: { slotId: 'tts' } },
    );
    expect(playAudio).toHaveBeenCalledWith(audioBytes, 'audio/wav', expect.any(AbortSignal));
    expect(result).toEqual({
      status: 'played',
      mimeType: 'audio/wav',
      byteLength: audioBytes.byteLength,
    });
  });

  it('cancels in-flight AI tutor stream on abort during streamTurn setup without leaking stale deltas', async () => {
    const streamCancel = vi.fn().mockResolvedValue(undefined);
    let resolveStream!: (value: unknown) => void;
    const streamTurn = vi.fn().mockImplementation(
      () => new Promise((resolve) => {
        resolveStream = resolve;
      }),
    );
    const abortController = new AbortController();
    const deltas: string[] = [];

    const tutorPromise = runReadingTutorStream({
      mode: 'explain_term',
      termText: 'biblioteca',
      sentence: 'Quiero leer en la biblioteca.',
      context: sampleContext,
      signal: abortController.signal,
      onDelta: (t) => deltas.push(t),
      requireRuntime: vi.fn().mockResolvedValue({
        ok: true,
        scope: {
          signal: new AbortController().signal,
          client: { ai: { text: { streamTurn } } },
        },
      }) as never,
    });

    await vi.waitFor(() => expect(streamTurn).toHaveBeenCalledTimes(1));
    abortController.abort();
    resolveStream({
      cancel: streamCancel,
      async *[Symbol.asyncIterator]() {
        yield { type: 'delta', text: 'STALE TUTOR OUTPUT' };
        yield { type: 'completed' };
      },
    });

    expect(await tutorPromise).toEqual({ status: 'canceled', text: '' });
    expect(streamCancel).toHaveBeenCalledTimes(1);
    expect(deltas).toEqual([]);
  });

  it('cancels in-flight TTS scenario job and suppresses audio playback on sign-out/revocation abort', async () => {
    const cancelJob = vi.fn().mockResolvedValue(undefined);
    const subCancel = vi.fn().mockResolvedValue(undefined);
    const playAudio = vi.fn().mockResolvedValue(undefined);
    let releaseSub!: () => void;

    const submit = vi.fn().mockResolvedValue({
      job: {
        jobId: 'job-tts-cancel-1',
        status: 'running',
        artifacts: [],
      },
    });
    const subscribe = vi.fn().mockResolvedValue({
      cancel: subCancel,
      async *[Symbol.asyncIterator]() {
        await new Promise<void>((resolve) => {
          releaseSub = resolve;
        });
        yield {
          eventType: 'completed',
          job: {
            jobId: 'job-tts-cancel-1',
            status: 'completed',
            artifacts: [{ artifactId: 'art-1', mimeType: 'audio/wav', bytes: new Uint8Array([1, 2, 3, 4]) }],
          },
        };
      },
    });

    const target = new EventTarget();
    const ttsAbort = new AbortController();
    const scopeAbort = new AbortController();
    let currentSnapshot: NimiAppSessionSnapshot = {
      identity: { status: 'signed-in', user: null, viewKey: 'identity-1', signal: new AbortController().signal },
      runtime: {
        status: 'connected',
        scope: { viewKey: 'connection-1', signal: scopeAbort.signal, client: {} as never, features: {} as never },
      },
      busy: 'none',
      issue: null,
      pendingRevocation: false,
      revoked: false,
      view: {
        viewKey: 'view-lute-a',
        scope: { viewKey: 'connection-1', signal: scopeAbort.signal, client: {} as never, features: {} as never },
      },
      webView: null,
    };

    const detach = attachLuteScopeLifecycle(target, {
      getSnapshot: () => currentSnapshot,
      onAccountReset: () => {
        ttsAbort.abort();
      },
    });

    const ttsPromise = synthesizeReadAloud({
      text: 'Buenos días, amigo.',
      languageCode: 'es',
      signal: ttsAbort.signal,
      playAudio,
      requireRuntime: vi.fn().mockResolvedValue({
        ok: true,
        scope: {
          signal: scopeAbort.signal,
          client: {
            ai: {
              scenarioJobs: { submit, subscribe, cancel: cancelJob },
              artifacts: { read: vi.fn() },
            },
          },
        },
      }) as never,
    });

    await vi.waitFor(() => expect(subscribe).toHaveBeenCalledWith('job-tts-cancel-1'));

    // Trigger sign-out / revocation -> lifecycle listener immediately aborts TTS request
    currentSnapshot = {
      ...currentSnapshot,
      runtime: { status: 'disconnected' },
      view: null,
      revoked: true,
    };
    target.dispatchEvent(new CustomEvent('nimi:revoked', { detail: { reasonCode: 'RUNTIME_CLIENT_SOURCE_PAUSED' } }));
    releaseSub();

    const ttsResult = await ttsPromise;
    expect(ttsResult).toEqual({ status: 'canceled' });
    expect(cancelJob).toHaveBeenCalledWith('job-tts-cancel-1', 'user_cancelled');
    expect(subCancel).toHaveBeenCalled();
    expect(playAudio).not.toHaveBeenCalled();
    detach();

    // Also verify abort during artifacts.read suppresses playback
    const readAbort = new AbortController();
    let resolveArtifactRead!: (value: { bytes: Uint8Array; mimeType: string }) => void;
    const readArtifact = vi.fn().mockImplementation(
      () => new Promise((resolve) => {
        resolveArtifactRead = resolve;
      }),
    );
    const playAudioAfterRead = vi.fn().mockResolvedValue(undefined);
    const readPromise = synthesizeReadAloud({
      text: 'Hola mundo.',
      languageCode: 'es',
      signal: readAbort.signal,
      playAudio: playAudioAfterRead,
      requireRuntime: vi.fn().mockResolvedValue({
        ok: true,
        scope: {
          signal: new AbortController().signal,
          client: {
            ai: {
              scenarioJobs: {
                submit: vi.fn().mockResolvedValue({
                  job: {
                    jobId: 'job-tts-read-2',
                    status: 'completed',
                    artifacts: [{ artifactId: 'art-read-2', mimeType: 'audio/wav' }],
                  },
                }),
                subscribe: vi.fn(),
                cancel: vi.fn(),
              },
              artifacts: { read: readArtifact },
            },
          },
        },
      }) as never,
    });

    await vi.waitFor(() => expect(readArtifact).toHaveBeenCalledWith('art-read-2'));
    readAbort.abort();
    resolveArtifactRead({ bytes: new Uint8Array([82, 73, 70, 70]), mimeType: 'audio/wav' });
    expect(await readPromise).toEqual({ status: 'canceled' });
    expect(playAudioAfterRead).not.toHaveBeenCalled();
  });
});

describe('LUTE v3 App Shell 0.28.0 Scope Lifecycle & Isolation', () => {
  it('reads view identity strictly from snapshot.view.viewKey (never ephemeral scope.viewKey) and handles late-mount revoked immediately', () => {
    const viewOnlySnapshot = {
      identity: { status: 'signed-in', user: null, viewKey: 'identity-1', signal: new AbortController().signal },
      runtime: {
        status: 'connected',
        scope: { viewKey: 'connection-12', signal: new AbortController().signal, client: {} as never, features: {} as never },
      },
      busy: 'none',
      issue: null,
      pendingRevocation: false,
      revoked: false,
      view: null,
      webView: null,
    } as unknown as NimiAppSessionSnapshot;

    expect(resolveLuteSnapshotViewKey(viewOnlySnapshot)).toBeNull();
    expect(
      resolveLuteSnapshotViewKey({
        ...viewOnlySnapshot,
        view: { viewKey: 'view-lute-user-a', scope: null },
      } as unknown as NimiAppSessionSnapshot),
    ).toBe('view-lute-user-a');

    const resets: LuteScopeResetReason[] = [];
    const detach = attachLuteScopeLifecycle(new EventTarget(), {
      getSnapshot: () => ({ ...viewOnlySnapshot, revoked: true }),
      onAccountReset: (reason) => resets.push(reason),
    });
    expect(resets).toEqual(['revoked']);
    detach();
  });

  it('preserves drafts on guest view===null, first connect, and same-view reconnect; resets once on revocation, sign-out, session-changed, and direct viewKey switch', () => {
    const target = new EventTarget();
    const resets: LuteScopeResetReason[] = [];
    let currentSnapshot: NimiAppSessionSnapshot = {
      identity: { status: 'checking' },
      runtime: { status: 'disconnected' },
      busy: 'none',
      issue: null,
      pendingRevocation: false,
      revoked: false,
      view: null,
      webView: null,
    };

    const detach = attachLuteScopeLifecycle(target, {
      getSnapshot: () => currentSnapshot,
      onAccountReset: (reason) => resets.push(reason),
    });

    // 1. Guest initial state (view === null, revoked === false) MUST NOT trigger reset
    expect(resets).toEqual([]);

    // 2. First-time connect (`null` -> `view-A`, retained: false): MUST NOT trigger reset
    const scopeA1 = { viewKey: 'connection-1', signal: new AbortController().signal, client: {} as never, features: {} as never };
    currentSnapshot = {
      ...currentSnapshot,
      identity: { status: 'signed-in', user: null, viewKey: 'identity-1', signal: new AbortController().signal },
      runtime: { status: 'connected', scope: scopeA1 },
      view: { viewKey: 'view-A', scope: scopeA1 },
      revoked: false,
    };
    target.dispatchEvent(new CustomEvent('nimi:scope-change', {
      detail: { scope: scopeA1, viewKey: 'view-A', retained: false, reason: 'connected' },
    }));
    target.dispatchEvent(new CustomEvent('nimi:state-change', { detail: { snapshot: currentSnapshot } }));
    expect(resets).toEqual([]);

    // 3. Same-view transient disconnect + reconnect with a NEW ephemeral scope.viewKey (`connection-2`): MUST NOT reset
    currentSnapshot = {
      ...currentSnapshot,
      runtime: { status: 'recovering' },
      view: { viewKey: 'view-A', scope: null },
      revoked: false,
    };
    target.dispatchEvent(new CustomEvent('nimi:scope-change', {
      detail: { scope: null, viewKey: 'view-A', retained: true, reason: 'transient-disconnect' },
    }));
    target.dispatchEvent(new CustomEvent('nimi:state-change', { detail: { snapshot: currentSnapshot } }));
    expect(resets).toEqual([]);

    const scopeA2 = { viewKey: 'connection-2', signal: new AbortController().signal, client: {} as never, features: {} as never };
    currentSnapshot = {
      ...currentSnapshot,
      runtime: { status: 'connected', scope: scopeA2 },
      view: { viewKey: 'view-A', scope: scopeA2 },
      revoked: false,
    };
    target.dispatchEvent(new CustomEvent('nimi:scope-change', {
      detail: { scope: scopeA2, viewKey: 'view-A', retained: true, reason: 'connected' },
    }));
    target.dispatchEvent(new CustomEvent('nimi:state-change', { detail: { snapshot: currentSnapshot } }));
    expect(resets).toEqual([]);

    // 4. Direct viewKey switch (`view-A` -> `view-B`): resets ONCE across same-tick events
    const scopeB = { viewKey: 'connection-3', signal: new AbortController().signal, client: {} as never, features: {} as never };
    currentSnapshot = {
      ...currentSnapshot,
      identity: { status: 'signed-in', user: null, viewKey: 'identity-2', signal: new AbortController().signal },
      runtime: { status: 'connected', scope: scopeB },
      view: { viewKey: 'view-B', scope: scopeB },
      revoked: false,
    };
    target.dispatchEvent(new CustomEvent('nimi:scope-change', {
      detail: { scope: scopeB, viewKey: 'view-B', retained: false, reason: 'connected' },
    }));
    target.dispatchEvent(new CustomEvent('nimi:state-change', { detail: { snapshot: currentSnapshot } }));
    expect(resets).toEqual(['view-switched']);

    // 5. `session-changed` resets once
    currentSnapshot = {
      ...currentSnapshot,
      runtime: { status: 'disconnected' },
      view: null,
      revoked: false,
    };
    target.dispatchEvent(new CustomEvent('nimi:scope-change', {
      detail: { scope: null, viewKey: null, retained: false, reason: 'session-changed' },
    }));
    target.dispatchEvent(new CustomEvent('nimi:state-change', { detail: { snapshot: currentSnapshot } }));
    expect(resets).toEqual(['view-switched', 'session-changed']);

    // 6. Reconnect to `view-C` and sign-out: resets once
    const scopeC = { viewKey: 'connection-4', signal: new AbortController().signal, client: {} as never, features: {} as never };
    currentSnapshot = {
      ...currentSnapshot,
      identity: { status: 'signed-in', user: null, viewKey: 'identity-3', signal: new AbortController().signal },
      runtime: { status: 'connected', scope: scopeC },
      view: { viewKey: 'view-C', scope: scopeC },
      revoked: false,
    };
    target.dispatchEvent(new CustomEvent('nimi:scope-change', {
      detail: { scope: scopeC, viewKey: 'view-C', retained: false, reason: 'connected' },
    }));
    target.dispatchEvent(new CustomEvent('nimi:state-change', { detail: { snapshot: currentSnapshot } }));

    currentSnapshot = {
      ...currentSnapshot,
      identity: { status: 'signed-out' },
      runtime: { status: 'disconnected', reason: 'signed-out' },
      view: null,
      revoked: false,
    };
    target.dispatchEvent(new CustomEvent('nimi:scope-change', {
      detail: { scope: null, viewKey: null, retained: false, reason: 'signed-out' },
    }));
    target.dispatchEvent(new CustomEvent('nimi:state-change', { detail: { snapshot: currentSnapshot } }));
    expect(resets).toEqual(['view-switched', 'session-changed', 'signed-out']);

    detach();
  });
});
