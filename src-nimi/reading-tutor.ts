import {
  getNimiShell,
  isNimiConnectionRequiredResult,
  requireNimiRuntime,
  type NimiRequireRuntimeBlockedResult,
} from '@nimiplatform/app-shell';
import type {
  NimiLocalAppScenarioJob,
  NimiLocalAppScenarioJobEvent,
  NimiLocalAppTextMessage,
  NimiLocalAppTextTurnEvent,
} from '@nimiplatform/sdk/app';

export const TUTOR_SLOT_ID = 'tutor';
export const TTS_SLOT_ID = 'tts';

export type TutorMode = 'explain_term' | 'sentence_grammar' | 'usage_examples';

export interface LuteLanguageInfo {
  readonly id: number;
  readonly code: string;
  readonly name: string;
  readonly rightToLeft: boolean;
  readonly showRomanization: boolean;
}

export interface LuteBookContextInfo {
  readonly id: number;
  readonly title: string;
  readonly pageNum: number;
  readonly pageCount: number;
  readonly pageText: string;
}

export interface LuteTermSummary {
  readonly id: string;
  readonly text: string;
  readonly translation: string;
  readonly pronunciation: string;
  readonly status: number;
  readonly languageId?: string;
  readonly languageName?: string;
  readonly notes?: string;
  readonly tags?: readonly string[];
  readonly parents?: readonly string[];
}

export interface LuteLiveContext {
  readonly version: string;
  readonly languages: readonly LuteLanguageInfo[];
  readonly activeLanguage: LuteLanguageInfo | null;
  readonly activeBook: LuteBookContextInfo | null;
  readonly existingTerm: LuteTermSummary | null;
  readonly learningTerms: readonly LuteTermSummary[];
}

export interface ParsedTutorGloss {
  readonly translation: string;
  readonly pronunciation: string;
  readonly parent: string;
  readonly explanation: string;
  readonly rawText: string;
}

export type TutorRunResult =
  | {
      readonly status: 'completed';
      readonly text: string;
      readonly parsedGloss: ParsedTutorGloss | null;
    }
  | {
      readonly status: 'canceled';
      readonly text: string;
    }
  | {
      readonly status: 'connection-required';
      readonly blocked: NimiRequireRuntimeBlockedResult;
    }
  | {
      readonly status: 'failed';
      readonly message: string;
      readonly text: string;
    };

export type ReadAloudResult =
  | { readonly status: 'played'; readonly mimeType: string; readonly byteLength: number }
  | { readonly status: 'canceled' }
  | { readonly status: 'connection-required'; readonly blocked: NimiRequireRuntimeBlockedResult }
  | { readonly status: 'failed'; readonly message: string };

export async function fetchLiveLuteContext(
  options: {
    readonly bookId?: number;
    readonly pageNum?: number;
    readonly termText?: string;
    readonly languageId?: string | number;
    readonly fetchImpl?: typeof fetch;
  } = {},
): Promise<LuteLiveContext> {
  const fetchFn = options.fetchImpl ?? fetch;
  const params = new URLSearchParams();
  if (typeof options.bookId === 'number' && Number.isSafeInteger(options.bookId) && options.bookId > 0) {
    params.set('bookId', String(options.bookId));
  }
  if (typeof options.pageNum === 'number' && Number.isSafeInteger(options.pageNum) && options.pageNum > 0) {
    params.set('pageNum', String(options.pageNum));
  }
  if (options.termText?.trim()) {
    params.set('termText', options.termText.trim());
  }
  if (options.languageId !== undefined && String(options.languageId).trim()) {
    params.set('languageId', String(options.languageId).trim());
  }

  const query = params.toString();
  const resp = await fetchFn(`/_nimi_api/context${query ? `?${query}` : ''}`, {
    headers: { Accept: 'application/json' },
  });
  if (!resp.ok) {
    throw new Error(`Failed to read LUTE v3 context (HTTP ${resp.status}).`);
  }
  return (await resp.json()) as LuteLiveContext;
}

export async function saveGlossToLute(
  input: {
    readonly languageId: string | number;
    readonly text: string;
    readonly translation: string;
    readonly pronunciation?: string;
    readonly parent?: string;
    readonly status?: number;
  },
  fetchImpl: typeof fetch = fetch,
): Promise<LuteTermSummary> {
  const resp = await fetchImpl('/_nimi_api/terms/save_gloss', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(input),
  });
  if (!resp.ok) {
    const errPayload = await resp.json().catch(() => ({})) as { error?: string };
    throw new Error(errPayload.error || `Failed to save gloss to LUTE v3 (HTTP ${resp.status}).`);
  }
  const data = (await resp.json()) as { ok?: boolean; term?: LuteTermSummary };
  if (!data.term) {
    throw new Error('LUTE v3 did not return the saved term.');
  }
  return data.term;
}

export function buildReadingTutorMessages(input: {
  readonly mode: TutorMode;
  readonly termText: string;
  readonly sentence: string;
  readonly customPrompt?: string;
  readonly context: LuteLiveContext | null;
}): NimiLocalAppTextMessage[] {
  const languageName = input.context?.activeLanguage?.name || 'the target language';
  const bookTitle = input.context?.activeBook?.title || '';
  const pageNum = input.context?.activeBook?.pageNum;
  const pageExcerpt = (input.context?.activeBook?.pageText || '').trim().slice(0, 1400);
  const existing = input.context?.existingTerm;
  const recentTerms = (input.context?.learningTerms || [])
    .slice(0, 10)
    .map((t) => (t.translation ? `${t.text} (${t.translation})` : t.text))
    .join(', ');

  let systemLines: string[];
  if (input.mode === 'explain_term') {
    systemLines = [
      'You are the LUTE v3 AI Reading Tutor, a concise language-acquisition specialist for graded reading.',
      `Explain the selected ${languageName} word or phrase grounded in the exact sentence and book excerpt provided.`,
      'Use these exact labeled lines first so the learner can save the gloss straight into LUTE v3:',
      'Translation: <natural contextual translation in English (3-10 words)>',
      'Pronunciation: <helpful pronunciation guide, IPA, or romanization/furigana>',
      'Parent: <dictionary lemma / infinitive / root word in the target language>',
      'Etymology & Grammar: <concise breakdown of roots, inflection/conjugation, idiom, and role in this sentence>',
      'Usage: <1-2 short natural example sentences with English translations>',
    ];
  } else if (input.mode === 'sentence_grammar') {
    systemLines = [
      'You are the LUTE v3 AI Reading Tutor specializing in comprehensible-input reading.',
      `Provide a clear, structured grammatical breakdown of the ${languageName} sentence in context:`,
      '1. Natural idiomatic translation',
      '2. Clause-by-clause and key phrase breakdown (tense, mood, case, particles, or word order)',
      '3. Subtle nuance or idiom notes to watch for while reading this book',
    ];
  } else {
    systemLines = [
      'You are the LUTE v3 AI Reading Tutor.',
      `Give 3 short, natural, level-appropriate example sentences in ${languageName} demonstrating how the selected word or expression is used across everyday contexts, each with an English translation and brief register note.`,
    ];
  }

  const userLines: string[] = [
    `Language: ${languageName}`,
    bookTitle ? `Active Book: ${bookTitle}${pageNum ? ` (Page ${pageNum})` : ''}` : '',
    input.termText.trim() ? `Selected Term: ${input.termText.trim()}` : '',
    existing?.translation ? `Existing Saved Gloss in LUTE: ${existing.translation} (status ${existing.status})` : '',
    input.sentence.trim() ? `Context Sentence / Passage:\n${input.sentence.trim()}` : '',
    !input.sentence.trim() && pageExcerpt ? `Active Book Page Excerpt:\n${pageExcerpt}` : '',
    recentTerms ? `Learner's Active Learning Vocabulary: ${recentTerms}` : '',
    input.customPrompt?.trim() ? `Learner's Question: ${input.customPrompt.trim()}` : '',
  ].filter(Boolean);

  return [
    { role: 'system', text: systemLines.join('\n') },
    { role: 'user', text: userLines.join('\n\n') || `Help me study ${languageName} vocabulary from my LUTE library.` },
  ];
}

export function parseTutorGloss(rawText: string, fallbackTerm: string): ParsedTutorGloss {
  const trimmed = rawText.trim();
  const extract = (pattern: RegExp): string => {
    const match = trimmed.match(pattern);
    return match?.[1] ? match[1].replace(/^\*\*|\*\*$/gu, '').trim() : '';
  };

  let translation = extract(/^(?:\*\*)?Translation(?:\*\*)?\s*:\s*(.+)$/imu);
  const pronunciation = extract(/^(?:\*\*)?Pronunciation(?:\*\*)?\s*:\s*(.+)$/imu);
  const parent = extract(/^(?:\*\*)?(?:Parent|Root|Lemma)(?:\*\*)?\s*:\s*(.+)$/imu);

  if (!translation) {
    const firstLine = trimmed
      .split(/\r?\n/u)
      .map((line) => line.replace(/^[-*#>\s]+/u, '').trim())
      .find(Boolean);
    translation = firstLine ? firstLine.slice(0, 96) : fallbackTerm;
  }

  return {
    translation,
    pronunciation: pronunciation.replace(/^\/|\/$/gu, '').trim(),
    parent,
    explanation: trimmed,
    rawText: trimmed,
  };
}

export async function runReadingTutorStream(options: {
  readonly mode: TutorMode;
  readonly termText: string;
  readonly sentence: string;
  readonly customPrompt?: string;
  readonly context: LuteLiveContext | null;
  readonly onDelta?: (accumulatedText: string) => void;
  readonly signal?: AbortSignal;
  readonly requireRuntime?: typeof requireNimiRuntime;
}): Promise<TutorRunResult> {
  const requireFn = options.requireRuntime ?? requireNimiRuntime;
  const runtimeResult = await requireFn({
    feature: 'AI Reading Tutor',
    action: 'ai',
    slotId: TUTOR_SLOT_ID,
    ...(options.signal ? { signal: options.signal } : {}),
  });

  if (options.signal?.aborted) {
    return { status: 'canceled', text: '' };
  }

  if (isNimiConnectionRequiredResult(runtimeResult)) {
    return { status: 'connection-required', blocked: runtimeResult };
  }
  if (!runtimeResult.ok) {
    return { status: 'failed', message: 'Nimi Runtime is currently unavailable.', text: '' };
  }

  const { scope } = runtimeResult;
  if (options.signal?.aborted || scope.signal.aborted) {
    return { status: 'canceled', text: '' };
  }

  const messages = buildReadingTutorMessages({
    mode: options.mode,
    termText: options.termText,
    sentence: options.sentence,
    customPrompt: options.customPrompt,
    context: options.context,
  });

  const stream = await scope.client.ai.text.streamTurn({
    selection: { slotId: TUTOR_SLOT_ID },
    messages,
    temperature: 0.35,
    maxTokens: 1000,
  });

  if (options.signal?.aborted || scope.signal.aborted) {
    void Promise.resolve(stream.cancel()).catch(() => undefined);
    return { status: 'canceled', text: '' };
  }

  let accumulated = '';
  let canceled = false;

  const cancelStream = (): void => {
    if (canceled) return;
    canceled = true;
    void Promise.resolve(stream.cancel()).catch(() => undefined);
  };

  options.signal?.addEventListener('abort', cancelStream, { once: true });
  scope.signal.addEventListener('abort', cancelStream, { once: true });

  try {
    for await (const event of stream as AsyncIterable<NimiLocalAppTextTurnEvent>) {
      if (canceled || options.signal?.aborted || scope.signal.aborted) {
        cancelStream();
        return { status: 'canceled', text: accumulated };
      }
      if (event.type === 'delta') {
        accumulated += event.text;
        options.onDelta?.(accumulated);
        if (canceled || options.signal?.aborted || scope.signal.aborted) {
          cancelStream();
          return { status: 'canceled', text: accumulated };
        }
      } else if (event.type === 'failed') {
        return {
          status: 'failed',
          message: event.actionHint || event.reasonCode || 'AI Reading Tutor generation failed.',
          text: accumulated,
        };
      } else if (event.type === 'completed') {
        break;
      }
    }
    if (canceled || options.signal?.aborted || scope.signal.aborted) {
      return { status: 'canceled', text: accumulated };
    }
    return {
      status: 'completed',
      text: accumulated,
      parsedGloss: options.termText.trim()
        ? parseTutorGloss(accumulated, options.termText.trim())
        : null,
    };
  } catch (error) {
    if (canceled || options.signal?.aborted || scope.signal.aborted) {
      return { status: 'canceled', text: accumulated };
    }
    return {
      status: 'failed',
      message: error instanceof Error ? error.message : 'AI Reading Tutor generation failed.',
      text: accumulated,
    };
  } finally {
    options.signal?.removeEventListener('abort', cancelStream);
    scope.signal.removeEventListener('abort', cancelStream);
  }
}

let activeAudioCleanup: (() => void) | null = null;

export function stopActiveReadAloud(): void {
  activeAudioCleanup?.();
  activeAudioCleanup = null;
}

async function defaultPlayAudioBytes(
  bytes: Uint8Array,
  mimeType: string,
  signal?: AbortSignal,
): Promise<void> {
  stopActiveReadAloud();
  if (signal?.aborted) return;

  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: mimeType || 'audio/wav' });
  const objectUrl = URL.createObjectURL(blob);
  const audio = new Audio(objectUrl);

  await new Promise<void>((resolve, reject) => {
    let settled = false;
    const cleanup = () => {
      audio.pause();
      audio.src = '';
      URL.revokeObjectURL(objectUrl);
      signal?.removeEventListener('abort', onAbort);
      if (activeAudioCleanup === cleanup) {
        activeAudioCleanup = null;
      }
    };
    const finish = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve();
    };
    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };
    const onAbort = () => finish();

    activeAudioCleanup = () => finish();
    signal?.addEventListener('abort', onAbort, { once: true });
    audio.onended = finish;
    audio.onerror = () => fail(new Error('Audio playback failed.'));
    void audio.play().catch((err) => fail(err instanceof Error ? err : new Error(String(err))));
  });
}

export async function synthesizeReadAloud(options: {
  readonly text: string;
  readonly languageCode?: string;
  readonly signal?: AbortSignal;
  readonly playAudio?: (bytes: Uint8Array, mimeType: string, signal?: AbortSignal) => Promise<void>;
  readonly requireRuntime?: typeof requireNimiRuntime;
}): Promise<ReadAloudResult> {
  const cleaned = options.text.trim();
  if (!cleaned) {
    return { status: 'failed', message: 'Enter or select a sentence or word to read aloud.' };
  }

  const requireFn = options.requireRuntime ?? requireNimiRuntime;
  const runtimeResult = await requireFn({
    feature: 'Read Aloud',
    action: 'ai',
    slotId: TTS_SLOT_ID,
    ...(options.signal ? { signal: options.signal } : {}),
  });

  if (options.signal?.aborted) {
    return { status: 'canceled' };
  }

  if (isNimiConnectionRequiredResult(runtimeResult)) {
    return { status: 'connection-required', blocked: runtimeResult };
  }
  if (!runtimeResult.ok) {
    return { status: 'failed', message: 'Nimi Runtime is currently unavailable.' };
  }

  const { scope } = runtimeResult;
  if (options.signal?.aborted || scope.signal.aborted) {
    return { status: 'canceled' };
  }

  const controller = new AbortController();
  let activeJobId: string | null = null;
  let subCancel: (() => Promise<void>) | null = null;

  const cancelAll = () => {
    if (!controller.signal.aborted) {
      controller.abort();
    }
    stopActiveReadAloud();
    void subCancel?.().catch(() => undefined);
    if (activeJobId) {
      const id = activeJobId;
      activeJobId = null;
      void scope.client.ai.scenarioJobs.cancel(id, 'user_cancelled').catch(() => undefined);
    }
  };

  options.signal?.addEventListener('abort', cancelAll, { once: true });
  scope.signal.addEventListener('abort', cancelAll, { once: true });

  try {
    const shell = getNimiShell();
    const voiceId = shell?.getSlotState(TTS_SLOT_ID)?.voiceId;
    const submitted = await scope.client.ai.scenarioJobs.submit(
      {
        type: 'speech-synthesize',
        text: cleaned.slice(0, 800),
        language: options.languageCode || 'en',
        audioFormat: 'wav',
        emotion: '',
        voiceRef: voiceId ? { type: 'preset', id: voiceId } : null,
        timingMode: 'none',
        voiceRenderHints: null,
      },
      { selection: { slotId: TTS_SLOT_ID } },
    );

    let job: NimiLocalAppScenarioJob = submitted.job;
    activeJobId = job.jobId;

    if (controller.signal.aborted) {
      cancelAll();
      return { status: 'canceled' };
    }

    if (
      job.status !== 'completed'
      && job.status !== 'failed'
      && job.status !== 'canceled'
      && job.status !== 'timeout'
    ) {
      const sub = await scope.client.ai.scenarioJobs.subscribe(job.jobId);
      subCancel = () => sub.cancel();
      for await (const event of sub as AsyncIterable<NimiLocalAppScenarioJobEvent>) {
        if (controller.signal.aborted) {
          await sub.cancel().catch(() => undefined);
          return { status: 'canceled' };
        }
        job = event.job;
        if (
          event.eventType === 'completed'
          || event.eventType === 'failed'
          || event.eventType === 'canceled'
          || event.eventType === 'timeout'
        ) {
          break;
        }
      }
    }

    activeJobId = null;
    if (controller.signal.aborted || job.status === 'canceled') {
      return { status: 'canceled' };
    }
    if (job.status !== 'completed') {
      return {
        status: 'failed',
        message: job.reasonDetail || `Speech synthesis failed (${job.reasonCode || job.status}).`,
      };
    }

    const artifact = job.artifacts[0];
    if (!artifact) {
      return { status: 'failed', message: 'No audio artifact returned.' };
    }

    let bytes = artifact.bytes;
    let mimeType = artifact.mimeType || 'audio/wav';
    if (!bytes || bytes.byteLength === 0) {
      const read = await scope.client.ai.artifacts.read(artifact.artifactId);
      if (controller.signal.aborted) {
        return { status: 'canceled' };
      }
      bytes = read.bytes;
      mimeType = read.mimeType || mimeType;
    }

    if (controller.signal.aborted) {
      return { status: 'canceled' };
    }

    if (!bytes || bytes.byteLength === 0) {
      return { status: 'failed', message: 'Audio artifact was empty.' };
    }

    const player = options.playAudio ?? defaultPlayAudioBytes;
    await player(bytes, mimeType, controller.signal);
    if (controller.signal.aborted) {
      return { status: 'canceled' };
    }
    return { status: 'played', mimeType, byteLength: bytes.byteLength };
  } catch (error) {
    if (controller.signal.aborted) {
      return { status: 'canceled' };
    }
    return {
      status: 'failed',
      message: error instanceof Error ? error.message : 'Read-aloud synthesis failed.',
    };
  } finally {
    options.signal?.removeEventListener('abort', cancelAll);
    scope.signal.removeEventListener('abort', cancelAll);
  }
}
