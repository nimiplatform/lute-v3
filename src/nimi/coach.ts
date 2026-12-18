import { getNimiShell } from '@nimiplatform/app-shell';
import type {
  NimiLocalAppScenarioJob,
  NimiLocalAppScenarioJobEvent,
  NimiLocalAppTextMessage,
  NimiLocalAppTextTurnEvent,
  NimiLocalAppTextTurnInput,
} from '@nimiplatform/sdk/app';
import type { LanguageConfig, Term } from '../lute/types';
import {
  guardNimiRuntime,
  isNimiConnectionRequiredResult,
  registerActiveNimiOperation,
  type NimiRequireRuntimeBlockedResult,
} from './runtime';

export interface ParsedGloss {
  readonly translation: string;
  readonly pronunciation: string;
  readonly parent: string;
  readonly grammarNote: string;
  readonly rawText: string;
}

export type GlossStreamOutcome =
  | { readonly status: 'completed'; readonly gloss: ParsedGloss }
  | { readonly status: 'cancelled'; readonly partialText: string }
  | { readonly status: 'connection-required'; readonly blocked: NimiRequireRuntimeBlockedResult }
  | { readonly status: 'failed'; readonly message: string; readonly partialText: string };

export interface ParsedGradedStory {
  readonly title: string;
  readonly level: string;
  readonly text: string;
  readonly reusedTerms: readonly string[];
  readonly rawText: string;
}

export type GradedStoryOutcome =
  | { readonly status: 'completed'; readonly story: ParsedGradedStory }
  | { readonly status: 'cancelled'; readonly partialText: string }
  | { readonly status: 'connection-required'; readonly blocked: NimiRequireRuntimeBlockedResult }
  | { readonly status: 'failed'; readonly message: string; readonly partialText: string };

export type ReadAloudOutcome =
  | { readonly status: 'played'; readonly mimeType: string; readonly byteLength: number }
  | { readonly status: 'cancelled' }
  | { readonly status: 'connection-required'; readonly blocked: NimiRequireRuntimeBlockedResult }
  | { readonly status: 'failed'; readonly message: string };

type RawStreamOutcome =
  | { readonly status: 'completed'; readonly text: string }
  | { readonly status: 'cancelled'; readonly partialText: string }
  | { readonly status: 'connection-required'; readonly blocked: NimiRequireRuntimeBlockedResult }
  | { readonly status: 'failed'; readonly message: string; readonly partialText: string };

async function runCoachTextStream(input: {
  readonly feature: string;
  readonly messages: NimiLocalAppTextMessage[];
  readonly temperature?: number;
  readonly maxTokens?: number;
  readonly signal?: AbortSignal;
  readonly onDelta?: (delta: string, accumulated: string) => void;
}): Promise<RawStreamOutcome> {
  const guard = await guardNimiRuntime({
    feature: input.feature,
    action: 'ai',
    slotId: 'coach',
  });
  if (!guard.ok) {
    return { status: 'connection-required', blocked: guard };
  }

  const scope = guard.scope;
  if (scope.signal.aborted || input.signal?.aborted) {
    return { status: 'cancelled', partialText: '' };
  }

  let cancelled = false;
  let streamCancel: (() => Promise<void>) | null = null;
  const triggerCancel = () => {
    if (cancelled) return;
    cancelled = true;
    void streamCancel?.().catch(() => undefined);
  };

  const unregister = registerActiveNimiOperation(triggerCancel);
  const onCallerAbort = () => triggerCancel();
  const onScopeAbort = () => triggerCancel();
  input.signal?.addEventListener('abort', onCallerAbort, { once: true });
  scope.signal.addEventListener('abort', onScopeAbort, { once: true });

  let accumulated = '';
  let sawTerminal = false;

  try {
    const turnInput: NimiLocalAppTextTurnInput = {
      selection: { slotId: 'coach' },
      messages: input.messages,
      ...(input.temperature !== undefined ? { temperature: input.temperature } : {}),
      ...(input.maxTokens !== undefined ? { maxTokens: input.maxTokens } : {}),
    };

    const stream = await scope.client.ai.text.streamTurn(turnInput);
    streamCancel = () => stream.cancel();

    if (cancelled || scope.signal.aborted || input.signal?.aborted) {
      await stream.cancel().catch(() => undefined);
      return { status: 'cancelled', partialText: accumulated };
    }

    for await (const event of stream as AsyncIterable<NimiLocalAppTextTurnEvent>) {
      if (cancelled || scope.signal.aborted || input.signal?.aborted) {
        await stream.cancel().catch(() => undefined);
        return { status: 'cancelled', partialText: accumulated };
      }

      if (event.type === 'delta') {
        accumulated += event.text;
        input.onDelta?.(event.text, accumulated);
      } else if (event.type === 'completed') {
        sawTerminal = true;
        return { status: 'completed', text: accumulated };
      } else if (event.type === 'failed') {
        sawTerminal = true;
        const message = event.actionHint
          ? `${event.reasonCode}: ${event.actionHint}`
          : `AI generation failed (${event.reasonCode})`;
        return { status: 'failed', message, partialText: accumulated };
      }
    }

    if (!sawTerminal) {
      if (cancelled) {
        return { status: 'cancelled', partialText: accumulated };
      }
      if (accumulated.trim().length > 0) {
        return { status: 'completed', text: accumulated };
      }
      return {
        status: 'failed',
        message: 'Stream ended before returning text.',
        partialText: accumulated,
      };
    }

    return { status: 'completed', text: accumulated };
  } catch (error) {
    if (cancelled || scope.signal.aborted || input.signal?.aborted) {
      return { status: 'cancelled', partialText: accumulated };
    }
    if (isNimiConnectionRequiredResult(error)) {
      return { status: 'connection-required', blocked: error };
    }
    return {
      status: 'failed',
      message: error instanceof Error ? error.message : String(error),
      partialText: accumulated,
    };
  } finally {
    unregister();
    input.signal?.removeEventListener('abort', onCallerAbort);
    scope.signal.removeEventListener('abort', onScopeAbort);
  }
}

export function buildContextGlossMessages(input: {
  readonly termText: string;
  readonly sentence: string;
  readonly paragraph: string;
  readonly language: LanguageConfig;
  readonly existingTerm?: Term | null;
}): NimiLocalAppTextMessage[] {
  const systemPrompt = [
    'You are LUTE AI Reading Coach, a concise language-acquisition tutor specializing in graded reading.',
    'Explain the selected word or phrase in the exact context of the sentence and paragraph provided.',
    'Always respond in clear English using these exact labeled lines so the learner can save your gloss straight into their vocabulary deck:',
    'Translation: <natural contextual translation in English (3-10 words)>',
    'Pronunciation: <helpful pronunciation guide, IPA, or furigana/romaji>',
    'Parent: <dictionary lemma / infinitive / root word in the target language>',
    'Grammar: <1-3 concise sentences explaining conjugation, case, idioms, register, and role in this exact sentence>',
  ].join('\n');

  const userLines = [
    `Language: ${input.language.name} (${input.language.nativeName})`,
    `Selected term: ${input.termText}`,
    input.existingTerm?.translation ? `Current saved gloss: ${input.existingTerm.translation}` : '',
    `Sentence: ${input.sentence}`,
    `Paragraph: ${input.paragraph}`,
  ].filter(Boolean);

  return [
    { role: 'system', text: systemPrompt },
    { role: 'user', text: userLines.join('\n') },
  ];
}

export function parseGlossOutput(rawText: string, fallbackTerm: string): ParsedGloss {
  const trimmed = rawText.trim();
  const extractField = (labelPattern: RegExp): string => {
    const match = trimmed.match(labelPattern);
    return match ? match[1].replace(/^\*\*|\*\*$/g, '').trim() : '';
  };

  let translation = extractField(/^(?:\*\*)?Translation(?:\*\*)?\s*:\s*(.+)$/im);
  const pronunciation = extractField(/^(?:\*\*)?Pronunciation(?:\*\*)?\s*:\s*(.+)$/im);
  const parent = extractField(/^(?:\*\*)?(?:Parent|Root|Lemma)(?:\*\*)?\s*:\s*(.+)$/im);

  let grammarNote = '';
  const grammarStart = trimmed.match(/^(?:\*\*)?Grammar(?:\*\*)?\s*:\s*([\s\S]+)$/im);
  if (grammarStart) {
    grammarNote = grammarStart[1].trim();
  } else {
    grammarNote = trimmed
      .split(/\r?\n/)
      .filter((line) => !/^(?:\*\*)?(?:Translation|Pronunciation|Parent|Root|Lemma)(?:\*\*)?\s*:/i.test(line.trim()))
      .join('\n')
      .trim();
  }

  if (!translation) {
    const firstNonEmpty = trimmed
      .split(/\r?\n/)
      .map((l) => l.replace(/^[-*#>\s]+/, '').trim())
      .find(Boolean);
    translation = firstNonEmpty ? firstNonEmpty.slice(0, 96) : fallbackTerm;
  }

  return {
    translation,
    pronunciation: pronunciation.replace(/^\/|\/$/g, '').trim(),
    parent,
    grammarNote,
    rawText: trimmed,
  };
}

export async function streamContextGloss(input: {
  readonly termText: string;
  readonly sentence: string;
  readonly paragraph: string;
  readonly language: LanguageConfig;
  readonly existingTerm?: Term | null;
  readonly signal?: AbortSignal;
  readonly onDelta?: (delta: string, accumulated: string) => void;
}): Promise<GlossStreamOutcome> {
  const messages = buildContextGlossMessages(input);
  const result = await runCoachTextStream({
    feature: 'Context Gloss & Grammar',
    messages,
    temperature: 0.3,
    maxTokens: 700,
    signal: input.signal,
    onDelta: input.onDelta,
  });

  if (result.status === 'connection-required') return result;
  if (result.status === 'cancelled') return result;
  if (result.status === 'failed') return result;

  return {
    status: 'completed',
    gloss: parseGlossOutput(result.text, input.termText),
  };
}

export function buildGradedStoryMessages(input: {
  readonly language: LanguageConfig;
  readonly learningTerms: readonly Term[];
  readonly knownTerms: readonly Term[];
  readonly topic: string;
  readonly targetLength: 'short' | 'medium';
}): NimiLocalAppTextMessage[] {
  const learningList = input.learningTerms.slice(0, 14).map((t) =>
    t.translation ? `${t.text} (${t.translation})` : t.text,
  );
  const knownSample = input.knownTerms
    .filter((t) => t.text.length > 2)
    .slice(0, 20)
    .map((t) => t.text);
  const wordTarget = input.targetLength === 'short' ? '120–160 words (2–3 short paragraphs)' : '200–260 words (3–4 paragraphs)';

  const systemPrompt = [
    `You write engaging, natural comprehensible-input (i+1) graded short stories in ${input.language.name} (${input.language.nativeName}).`,
    'Naturally weave in the learner’s target learning vocabulary (status 1–3) multiple times where possible, keep surrounding prose accessible and idiomatic, and introduce only a light sprinkling of fresh vocabulary.',
    'Respond using this exact clean format (no extra commentary before or after):',
    'TITLE: <short natural title in the target language>',
    'LEVEL: <e.g. i+1 A2 or i+1 N4>',
    '---',
    '<story paragraphs in the target language separated by blank lines>',
  ].join('\n');

  const userLines = [
    `Target language: ${input.language.name} (${input.language.nativeName})`,
    `Target length: ${wordTarget}`,
    input.topic.trim() ? `Requested topic/setting: ${input.topic.trim()}` : 'Topic: Choose an everyday, vivid slice-of-life story.',
    learningList.length > 0
      ? `Learning words to reuse naturally (status 1–3): ${learningList.join(', ')}`
      : 'Learning words: Write an approachable A2-level story with repeated high-frequency vocabulary.',
    knownSample.length > 0 ? `Known vocabulary context: ${knownSample.join(', ')}` : '',
  ].filter(Boolean);

  return [
    { role: 'system', text: systemPrompt },
    { role: 'user', text: userLines.join('\n') },
  ];
}

export function parseGradedStoryOutput(
  rawText: string,
  language: LanguageConfig,
  learningTerms: readonly Term[],
): ParsedGradedStory {
  const trimmed = rawText.trim();
  const titleMatch = trimmed.match(/^TITLE\s*:\s*(.+)$/im);
  const levelMatch = trimmed.match(/^LEVEL\s*:\s*(.+)$/im);

  let body = trimmed;
  const separatorIdx = trimmed.indexOf('---');
  if (separatorIdx !== -1) {
    body = trimmed.slice(separatorIdx + 3).trim();
  } else {
    body = trimmed
      .split(/\r?\n/)
      .filter((line) => !/^(?:TITLE|LEVEL)\s*:/i.test(line.trim()))
      .join('\n')
      .trim();
  }

  const lines = body.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const fallbackTitle =
    lines[0] && lines[0].length <= 64 && !/[.!?。！？]$/.test(lines[0])
      ? lines[0].replace(/^#+\s*/, '')
      : `${language.name} i+1 Graded Story`;

  const title = (titleMatch?.[1]?.trim() || fallbackTitle).replace(/^["“]|["”]$/g, '');
  const level = levelMatch?.[1]?.trim() || 'i+1';

  const normalizedBody = body.toLocaleLowerCase();
  const reusedTerms = learningTerms
    .filter((t) => normalizedBody.includes(t.normalizedText))
    .map((t) => t.text);

  return {
    title,
    level,
    text: body || trimmed,
    reusedTerms,
    rawText: trimmed,
  };
}

export async function streamGradedStory(input: {
  readonly language: LanguageConfig;
  readonly learningTerms: readonly Term[];
  readonly knownTerms: readonly Term[];
  readonly topic: string;
  readonly targetLength: 'short' | 'medium';
  readonly signal?: AbortSignal;
  readonly onDelta?: (delta: string, accumulated: string) => void;
}): Promise<GradedStoryOutcome> {
  const messages = buildGradedStoryMessages(input);
  const result = await runCoachTextStream({
    feature: 'Generate i+1 Graded Story',
    messages,
    temperature: 0.7,
    maxTokens: 1300,
    signal: input.signal,
    onDelta: input.onDelta,
  });

  if (result.status === 'connection-required') return result;
  if (result.status === 'cancelled') return result;
  if (result.status === 'failed') return result;

  return {
    status: 'completed',
    story: parseGradedStoryOutput(result.text, input.language, input.learningTerms),
  };
}

let activeAudioCleanup: (() => void) | null = null;

export function stopActiveSentenceAudio(): void {
  activeAudioCleanup?.();
  activeAudioCleanup = null;
}

async function defaultPlayAudioBytes(
  bytes: Uint8Array,
  mimeType: string,
  signal?: AbortSignal,
): Promise<void> {
  stopActiveSentenceAudio();
  if (signal?.aborted) return;

  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: mimeType || 'audio/mpeg' });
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

export async function synthesizeAndPlaySentenceAudio(input: {
  readonly text: string;
  readonly language: LanguageConfig;
  readonly signal?: AbortSignal;
  readonly playAudio?: (bytes: Uint8Array, mimeType: string, signal?: AbortSignal) => Promise<void>;
}): Promise<ReadAloudOutcome> {
  const cleaned = input.text.trim();
  if (!cleaned) {
    return { status: 'failed', message: 'Select a sentence to read aloud.' };
  }

  const guard = await guardNimiRuntime({
    feature: 'Sentence Read-Aloud',
    action: 'ai',
    slotId: 'speech',
  });
  if (!guard.ok) {
    return { status: 'connection-required', blocked: guard };
  }

  const scope = guard.scope;
  if (scope.signal.aborted || input.signal?.aborted) {
    return { status: 'cancelled' };
  }

  const controller = new AbortController();
  let activeJobId: string | null = null;
  let subCancel: (() => Promise<void>) | null = null;

  const cancelAll = () => {
    if (!controller.signal.aborted) {
      controller.abort();
    }
    stopActiveSentenceAudio();
    void subCancel?.().catch(() => undefined);
    if (activeJobId) {
      const id = activeJobId;
      activeJobId = null;
      void scope.client.ai.scenarioJobs.cancel(id, 'user_cancelled').catch(() => undefined);
    }
  };

  const unregister = registerActiveNimiOperation(cancelAll);
  const onAbort = () => cancelAll();
  input.signal?.addEventListener('abort', onAbort, { once: true });
  scope.signal.addEventListener('abort', onAbort, { once: true });

  try {
    const shell = getNimiShell();
    const voiceId = shell?.getSlotState('speech')?.voiceId;
    const submitted = await scope.client.ai.scenarioJobs.submit(
      {
        type: 'speech-synthesize',
        text: cleaned.slice(0, 800),
        language: input.language.bcp47,
        audioFormat: 'mp3',
        emotion: '',
        voiceRef: voiceId ? { type: 'preset', id: voiceId } : null,
        timingMode: 'none',
        voiceRenderHints: null,
      },
      { selection: { slotId: 'speech' } },
    );

    let job: NimiLocalAppScenarioJob = submitted.job;
    activeJobId = job.jobId;

    if (controller.signal.aborted) {
      cancelAll();
      return { status: 'cancelled' };
    }

    if (job.status !== 'completed' && job.status !== 'failed' && job.status !== 'canceled' && job.status !== 'timeout') {
      const sub = await scope.client.ai.scenarioJobs.subscribe(job.jobId);
      subCancel = () => sub.cancel();
      for await (const event of sub as AsyncIterable<NimiLocalAppScenarioJobEvent>) {
        if (controller.signal.aborted) {
          await sub.cancel().catch(() => undefined);
          return { status: 'cancelled' };
        }
        job = event.job;
        if (
          event.eventType === 'completed' ||
          event.eventType === 'failed' ||
          event.eventType === 'canceled' ||
          event.eventType === 'timeout'
        ) {
          break;
        }
      }
    }

    activeJobId = null;
    if (controller.signal.aborted || job.status === 'canceled') {
      return { status: 'cancelled' };
    }
    if (job.status !== 'completed') {
      return {
        status: 'failed',
        message: job.reasonDetail || `Speech synthesis failed (${job.reasonCode || job.status})`,
      };
    }

    const artifact = job.artifacts[0];
    if (!artifact) {
      return { status: 'failed', message: 'No audio artifact returned.' };
    }

    let bytes = artifact.bytes;
    let mimeType = artifact.mimeType || 'audio/mpeg';
    if (!bytes || bytes.byteLength === 0) {
      const read = await scope.client.ai.artifacts.read(artifact.artifactId);
      bytes = read.bytes;
      mimeType = read.mimeType || mimeType;
    }

    if (!bytes || bytes.byteLength === 0) {
      return { status: 'failed', message: 'Audio artifact was empty.' };
    }

    const player = input.playAudio ?? defaultPlayAudioBytes;
    await player(bytes, mimeType, controller.signal);
    if (controller.signal.aborted) {
      return { status: 'cancelled' };
    }
    return { status: 'played', mimeType, byteLength: bytes.byteLength };
  } catch (error) {
    if (controller.signal.aborted) {
      return { status: 'cancelled' };
    }
    if (isNimiConnectionRequiredResult(error)) {
      return { status: 'connection-required', blocked: error };
    }
    return {
      status: 'failed',
      message: error instanceof Error ? error.message : String(error),
    };
  } finally {
    unregister();
    input.signal?.removeEventListener('abort', onAbort);
    scope.signal.removeEventListener('abort', onAbort);
  }
}
