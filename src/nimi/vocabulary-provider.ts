import {
  getNimiShell,
  waitForNimiShell,
  type NimiAppScope,
  type NimiShellElement,
} from '@nimiplatform/app-shell';
import type {
  NimiAppIntegrationProvider,
  NimiIntegrationProviderOperation,
} from '@nimiplatform/sdk/app';
import { getLanguageById } from '../lute/starterData';
import { loadLuteState } from '../lute/storage';
import type { LuteStoreState, TermStatus } from '../lute/types';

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
  readonly status: TermStatus;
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
    languageId: { type: 'string', maxLength: 16 },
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
        required: ['id', 'text', 'translation', 'pronunciation', 'languageId', 'languageName', 'status', 'notes', 'tags'],
      },
    },
  },
  required: ['languageId', 'languageName', 'activeBookTitle', 'terms'],
});

export const LUTE_VOCABULARY_OPERATIONS: readonly NimiIntegrationProviderOperation[] = Object.freeze([
  {
    name: LUTE_LIST_LEARNING_TERMS_OP,
    displayName: 'List active graded-reading vocabulary',
    description:
      'Read the user\'s active learning terms (statuses 1–4, or all graded terms) from LUTE v3 for spaced repetition or typing practice.',
    inputSchemaJson: LIST_LEARNING_TERMS_INPUT_SCHEMA,
    outputSchemaJson: LIST_LEARNING_TERMS_OUTPUT_SCHEMA,
    effect: 'read',
    supportsCancel: false,
    retryPolicy: 'none',
  },
]);

export function selectLuteLearningTerms(
  state: LuteStoreState,
  input: ListLearningTermsInput = {},
): ListLearningTermsOutput {
  const targetLangId =
    typeof input.languageId === 'string' && input.languageId.trim()
      ? input.languageId.trim()
      : state.activeLanguageId;
  const language = getLanguageById(targetLangId);
  const activeBook =
    state.books.find((book) => book.id === state.activeBookId && book.languageId === language.id)
    ?? state.books.find((book) => book.languageId === language.id)
    ?? state.books[0];

  const includeKnown = input.includeKnown === true;
  const rawLimit = typeof input.limit === 'number' && Number.isFinite(input.limit)
    ? Math.trunc(input.limit)
    : 50;
  const limit = Math.max(1, Math.min(200, rawLimit));

  const matching = Object.values(state.terms)
    .filter((term) => {
      if (term.languageId !== language.id) return false;
      if (term.status === 0 || term.status === 98) return false;
      if (!includeKnown && (term.status === 5 || term.status === 99)) return false;
      return term.text.trim().length > 0;
    })
    .sort((a, b) => {
      if (a.status !== b.status) return a.status - b.status;
      return b.updatedAt.localeCompare(a.updatedAt);
    })
    .slice(0, limit)
    .map<LuteExportedTerm>((term) => ({
      id: term.id,
      text: term.text,
      translation: term.translation.trim() || `LUTE status ${term.status}`,
      pronunciation: term.pronunciation.trim(),
      languageId: term.languageId,
      languageName: language.name,
      status: term.status,
      notes: term.notes.trim(),
      tags: [...term.tags],
    }));

  return {
    languageId: language.id,
    languageName: language.name,
    activeBookTitle: activeBook?.title ?? '',
    terms: matching,
  };
}

export function dispatchLuteVocabularyOperation(
  readState: () => LuteStoreState,
  operation: string,
  inputJson: string,
): unknown {
  if (operation !== LUTE_LIST_LEARNING_TERMS_OP) {
    throw new Error('LUTE_UNSUPPORTED_OPERATION');
  }
  const parsed = inputJson ? (JSON.parse(inputJson) as unknown) : {};
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('LUTE_INVALID_INPUT');
  }
  const obj = parsed as Record<string, unknown>;
  return selectLuteLearningTerms(readState(), {
    languageId: typeof obj.languageId === 'string' ? obj.languageId : undefined,
    includeKnown: typeof obj.includeKnown === 'boolean' ? obj.includeKnown : undefined,
    limit: typeof obj.limit === 'number' ? obj.limit : undefined,
  });
}

export async function serveLuteVocabularyScope(
  provider: NimiAppIntegrationProvider,
  readState: () => LuteStoreState,
  signal: AbortSignal,
): Promise<void> {
  const target = await provider.registerProvider({
    integrationId: LUTE_VOCABULARY_INTEGRATION_ID,
    displayName: LUTE_VOCABULARY_DISPLAY_NAME,
    skill: 'Read active foreign-language learning terms and translations from LUTE v3 graded reading books.',
    operations: [...LUTE_VOCABULARY_OPERATIONS],
  });

  try {
    while (!signal.aborted) {
      let batch;
      try {
        batch = await provider.pollProvider({ waitMs: 25000 });
      } catch {
        if (signal.aborted) break;
        await new Promise((resolve) => setTimeout(resolve, 1500));
        continue;
      }
      for (const call of batch.calls) {
        if (signal.aborted) return;
        let resultJson = '';
        let errorCode = '';
        try {
          if (call.targetRef !== target.targetRef) {
            throw new Error('LUTE_TARGET_MISMATCH');
          }
          const payload = dispatchLuteVocabularyOperation(readState, call.operation, call.inputJson);
          resultJson = JSON.stringify(payload);
        } catch (cause) {
          resultJson = '';
          errorCode = cause instanceof Error && /^LUTE_[A-Z_]+$/.test(cause.message)
            ? cause.message
            : 'LUTE_OPERATION_FAILED';
        }
        if (!signal.aborted) {
          await provider.completeProvider({
            callId: call.callId,
            resultJson,
            errorCode,
          }).catch(() => undefined);
        }
      }
    }
  } finally {
    await provider.unregisterProvider({ targetRef: target.targetRef }).catch(() => undefined);
  }
}

/**
 * Passively attaches to `<nimi-shell>` and registers LUTE v3 as a local
 * `integration.provide` provider whenever the Runtime scope is connected.
 * Never opens Nimi Center or interrupts guest reading.
 */
export function attachLuteVocabularyProvider(
  options: {
    readonly shell?: NimiShellElement | null;
    readonly readState?: () => LuteStoreState;
  } = {},
): () => void {
  const readState = options.readState ?? loadLuteState;
  let disposed = false;
  let activeController: AbortController | null = null;
  let activeScopeRef: NimiAppScope | null = null;
  let boundShell: NimiShellElement | null = null;

  const stopCurrent = (): void => {
    activeController?.abort();
    activeController = null;
    activeScopeRef = null;
  };

  const startForScope = (scope: NimiAppScope | null | undefined): void => {
    if (disposed) return;
    if (!scope || scope.signal.aborted) {
      stopCurrent();
      return;
    }
    if (activeScopeRef === scope) return;
    stopCurrent();

    const candidate = (scope.client as { integration?: Partial<NimiAppIntegrationProvider> }).integration;
    if (
      !candidate
      || typeof candidate.registerProvider !== 'function'
      || typeof candidate.pollProvider !== 'function'
      || typeof candidate.completeProvider !== 'function'
      || typeof candidate.unregisterProvider !== 'function'
    ) {
      return;
    }
    const provider = candidate as NimiAppIntegrationProvider;

    const controller = new AbortController();
    activeController = controller;
    activeScopeRef = scope;

    const onScopeAbort = () => controller.abort();
    scope.signal.addEventListener('abort', onScopeAbort, { once: true });

    void serveLuteVocabularyScope(provider, readState, controller.signal)
      .catch(() => {
        // Provider unavailable or integration.provide not active on this session.
      })
      .finally(() => {
        scope.signal.removeEventListener('abort', onScopeAbort);
        if (activeController === controller) {
          activeController = null;
          activeScopeRef = null;
        }
      });
  };

  const onScopeChange = (event: Event): void => {
    const detail = (event as CustomEvent<{ scope?: NimiAppScope | null }>).detail;
    startForScope(detail?.scope ?? null);
  };

  const onRevoked = (): void => {
    stopCurrent();
  };

  const bind = (shell: NimiShellElement): void => {
    if (disposed || boundShell === shell) return;
    boundShell = shell;
    shell.addEventListener('nimi:scope-change', onScopeChange);
    shell.addEventListener('nimi:revoked', onRevoked);
    startForScope(shell.scope);
  };

  const immediate = options.shell ?? getNimiShell();
  if (immediate) {
    bind(immediate);
  } else if (typeof document !== 'undefined') {
    void waitForNimiShell({ timeoutMs: 15_000 })
      .then((shell) => bind(shell))
      .catch(() => undefined);
  }

  return () => {
    disposed = true;
    stopCurrent();
    if (boundShell) {
      boundShell.removeEventListener('nimi:scope-change', onScopeChange);
      boundShell.removeEventListener('nimi:revoked', onRevoked);
      boundShell = null;
    }
  };
}
