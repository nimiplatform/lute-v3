import { describe, expect, it, vi } from 'vitest';
import {
  buildReadingTutorMessages,
  parseTutorGloss,
  runReadingTutorStream,
  synthesizeReadAloud,
  TTS_SLOT_ID,
  TUTOR_SLOT_ID,
  type LuteLiveContext,
} from '../../src-nimi/reading-tutor.js';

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
});
