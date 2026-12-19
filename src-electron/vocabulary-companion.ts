import type { NimiElectronAppBusinessServices } from '@nimiplatform/kit/shell/electron/main';
import type { NimiIntegrationProviderCall } from '@nimiplatform/sdk/app';

export type LuteIntegrationClient = Pick<
  NimiElectronAppBusinessServices['integration'],
  'registerProvider' | 'pollProvider' | 'completeProvider' | 'unregisterProvider'
>;

export interface LuteBackendClient {
  apiRequest(
    pathname: string,
    search?: string,
    init?: {
      readonly method?: string;
      readonly body?: string;
      readonly headers?: Record<string, string>;
      readonly signal?: AbortSignal;
    },
  ): Promise<Response>;
}

export const LUTE_VOCABULARY_INTEGRATION_ID = 'io.github.nimiplatform.lute-v3.vocabulary.v1';
export const LUTE_VOCABULARY_DISPLAY_NAME = 'LUTE v3 · Graded Reading Vocabulary';
export const LUTE_LIST_LEARNING_TERMS_OP = 'vocabulary.list_learning_terms';

export interface LuteExportedTerm {
  readonly id: string;
  readonly text: string;
  readonly translation: string;
  readonly pronunciation: string;
  readonly languageId: string;
  readonly languageName: string;
  readonly status: number;
  readonly notes: string;
  readonly tags: readonly string[];
}

export interface ListLearningTermsInput {
  readonly languageId?: string;
  readonly includeKnown?: boolean;
  readonly limit?: number;
}

export interface ListLearningTermsOutput {
  readonly languageId: string;
  readonly languageName: string;
  readonly activeBookTitle: string;
  readonly terms: readonly LuteExportedTerm[];
}

const LIST_LEARNING_TERMS_INPUT_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  properties: {
    languageId: { type: 'string', maxLength: 64 },
    includeKnown: { type: 'boolean' },
    limit: { type: 'integer', minimum: 1, maximum: 200 },
  },
});

const LIST_LEARNING_TERMS_OUTPUT_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  properties: {
    languageId: { type: 'string' },
    languageName: { type: 'string' },
    activeBookTitle: { type: 'string' },
    terms: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          text: { type: 'string' },
          translation: { type: 'string' },
          pronunciation: { type: 'string' },
          languageId: { type: 'string' },
          languageName: { type: 'string' },
          status: { type: 'integer' },
          notes: { type: 'string' },
          tags: { type: 'array', items: { type: 'string' } },
        },
        required: [
          'id',
          'text',
          'translation',
          'pronunciation',
          'languageId',
          'languageName',
          'status',
          'notes',
          'tags',
        ],
      },
    },
  },
  required: ['languageId', 'languageName', 'activeBookTitle', 'terms'],
});

export const LUTE_VOCABULARY_OPERATIONS = [
  {
    name: LUTE_LIST_LEARNING_TERMS_OP,
    displayName: 'List active graded-reading vocabulary',
    description:
      "Read the user's active learning terms (statuses 1–4, or all graded terms 1–5) directly from LUTE v3's SQLite database for spaced repetition or typing practice.",
    inputSchemaJson: LIST_LEARNING_TERMS_INPUT_SCHEMA,
    outputSchemaJson: LIST_LEARNING_TERMS_OUTPUT_SCHEMA,
    effect: 'read' as const,
    supportsCancel: false,
    retryPolicy: 'none' as const,
  },
] as const;

type LuteOperationName = (typeof LUTE_VOCABULARY_OPERATIONS)[number]['name'];
const OPERATION_NAMES = new Set<string>(LUTE_VOCABULARY_OPERATIONS.map((op) => op.name));

function parseJsonObjectInput(rawInputJson: string): Record<string, unknown> {
  const trimmed = rawInputJson.trim();
  if (!trimmed) {
    return {};
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    throw new Error('LUTE_INVALID_INPUT');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('LUTE_INVALID_INPUT');
  }
  return parsed as Record<string, unknown>;
}

function assertOnlyAllowedKeys(input: Record<string, unknown>, allowed: readonly string[]): void {
  const allowedSet = new Set(allowed);
  for (const key of Object.keys(input)) {
    if (!allowedSet.has(key)) {
      throw new Error('LUTE_INVALID_INPUT');
    }
  }
}

export function validateListLearningTermsInput(rawInputJson: string): ListLearningTermsInput {
  const input = parseJsonObjectInput(rawInputJson);
  assertOnlyAllowedKeys(input, ['languageId', 'includeKnown', 'limit']);

  let languageId: string | undefined;
  if (input.languageId !== undefined) {
    if (typeof input.languageId !== 'string' || input.languageId.length > 64) {
      throw new Error('LUTE_INVALID_INPUT');
    }
    const trimmed = input.languageId.trim();
    if (trimmed) {
      languageId = trimmed;
    }
  }

  let includeKnown: boolean | undefined;
  if (input.includeKnown !== undefined) {
    if (typeof input.includeKnown !== 'boolean') {
      throw new Error('LUTE_INVALID_INPUT');
    }
    includeKnown = input.includeKnown;
  }

  let limit: number | undefined;
  if (input.limit !== undefined) {
    if (
      typeof input.limit !== 'number'
      || !Number.isSafeInteger(input.limit)
      || input.limit < 1
      || input.limit > 200
    ) {
      throw new Error('LUTE_INVALID_INPUT');
    }
    limit = input.limit;
  }

  return {
    ...(languageId !== undefined ? { languageId } : {}),
    ...(includeKnown !== undefined ? { includeKnown } : {}),
    ...(limit !== undefined ? { limit } : {}),
  };
}

function normalizeVocabularyOutput(raw: unknown): ListLearningTermsOutput {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('LUTE_OPERATION_FAILED');
  }
  const obj = raw as Record<string, unknown>;
  const languageId = typeof obj.languageId === 'string' ? obj.languageId : 'en';
  const languageName = typeof obj.languageName === 'string' ? obj.languageName : languageId;
  const activeBookTitle = typeof obj.activeBookTitle === 'string' ? obj.activeBookTitle : '';
  const rawTerms = Array.isArray(obj.terms) ? obj.terms : [];

  const terms: LuteExportedTerm[] = [];
  for (const item of rawTerms) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const rec = item as Record<string, unknown>;
    const text = typeof rec.text === 'string' ? rec.text.replace(/\u200B/gu, '').trim() : '';
    if (!text) continue;
    const rawStatus = typeof rec.status === 'number' && Number.isFinite(rec.status)
      ? Math.trunc(rec.status)
      : 1;
    const status = rawStatus === 99 ? 5 : Math.max(1, Math.min(5, rawStatus));
    const translation = typeof rec.translation === 'string' && rec.translation.trim()
      ? rec.translation.trim()
      : `LUTE status ${status}`;
    const pronunciation = typeof rec.pronunciation === 'string' ? rec.pronunciation.trim() : '';
    const notes = typeof rec.notes === 'string' ? rec.notes.trim() : '';
    const tags = Array.isArray(rec.tags)
      ? rec.tags.filter((t): t is string => typeof t === 'string' && t.trim().length > 0).map((t) => t.trim())
      : [];

    terms.push({
      id: typeof rec.id === 'string' ? rec.id : String(rec.id ?? ''),
      text,
      translation,
      pronunciation,
      languageId: typeof rec.languageId === 'string' && rec.languageId.trim() ? rec.languageId.trim() : languageId,
      languageName: typeof rec.languageName === 'string' && rec.languageName.trim() ? rec.languageName.trim() : languageName,
      status,
      notes,
      tags,
    });
  }

  return {
    languageId,
    languageName,
    activeBookTitle,
    terms,
  };
}

export class VocabularyCompanion {
  private readonly lifetime = new AbortController();
  private target?: string;
  private readonly active = new Map<string, AbortController>();

  constructor(
    private readonly integration: LuteIntegrationClient,
    private readonly backend: LuteBackendClient,
  ) {}

  getTargetRef(): string | undefined {
    return this.target;
  }

  async serve(): Promise<void> {
    const registration = await this.integration.registerProvider({
      integrationId: LUTE_VOCABULARY_INTEGRATION_ID,
      displayName: LUTE_VOCABULARY_DISPLAY_NAME,
      operations: [...LUTE_VOCABULARY_OPERATIONS],
      skill: 'Read active foreign-language learning terms and translations directly from LUTE v3 graded reading SQLite books.',
    });
    this.target = registration.targetRef;

    try {
      while (!this.lifetime.signal.aborted) {
        const batch = await this.integration.pollProvider({ waitMs: 25_000 });
        if (this.lifetime.signal.aborted) {
          break;
        }
        for (const canceledCallId of batch.canceledCallIds) {
          this.active.get(canceledCallId)?.abort();
        }
        for (const call of batch.calls) {
          void this.handleCall(call).catch(() => {
            // Invalidated sessions cannot deliver completions.
          });
        }
      }
    } finally {
      this.stop();
      if (this.target) {
        try {
          await this.integration.unregisterProvider({ targetRef: this.target });
        } catch {
          // Ignore unregister failure after session invalidation or shutdown.
        }
      }
    }
  }

  stop(): void {
    this.lifetime.abort();
    for (const controller of this.active.values()) {
      controller.abort();
    }
  }

  async executeOperation(
    operation: LuteOperationName,
    rawInputJson: string,
    signal: AbortSignal,
  ): Promise<ListLearningTermsOutput> {
    if (operation !== LUTE_LIST_LEARNING_TERMS_OP) {
      throw new Error('LUTE_UNSUPPORTED_OPERATION');
    }
    const validated = validateListLearningTermsInput(rawInputJson);
    signal.throwIfAborted();

    const params = new URLSearchParams();
    if (validated.languageId !== undefined) {
      params.set('languageId', validated.languageId);
    }
    if (validated.includeKnown !== undefined) {
      params.set('includeKnown', String(validated.includeKnown));
    }
    params.set('limit', String(validated.limit ?? 50));

    const response = await this.backend.apiRequest('/_nimi_api/vocabulary', `?${params.toString()}`, {
      method: 'GET',
      signal,
    });
    if (!response.ok) {
      throw new Error(`LUTE_REQUEST_${response.status}`);
    }
    const rawPayload = (await response.json()) as unknown;
    return normalizeVocabularyOutput(rawPayload);
  }

  private async dispatch(
    call: NimiIntegrationProviderCall,
    signal: AbortSignal,
  ): Promise<ListLearningTermsOutput> {
    if (call.targetRef !== this.target || !call.consumerRef || !OPERATION_NAMES.has(call.operation)) {
      throw new Error('LUTE_OPERATION_UNAVAILABLE');
    }
    return this.executeOperation(call.operation as LuteOperationName, call.inputJson, signal);
  }

  private async handleCall(call: NimiIntegrationProviderCall): Promise<void> {
    const controller = new AbortController();
    this.active.set(call.callId, controller);
    try {
      let resultJson = '';
      let errorCode = '';
      try {
        resultJson = JSON.stringify(await this.dispatch(call, controller.signal));
      } catch (error) {
        errorCode = error instanceof Error && /^LUTE_[A-Z0-9_]+$/u.test(error.message)
          ? error.message
          : 'LUTE_OPERATION_FAILED';
      }
      if (controller.signal.aborted || this.lifetime.signal.aborted) {
        return;
      }
      await this.integration.completeProvider({
        callId: call.callId,
        resultJson,
        errorCode,
      });
    } finally {
      this.active.delete(call.callId);
    }
  }
}
