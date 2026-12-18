import { describe, expect, it, vi } from 'vitest';
import type { NimiAppIntegrationProvider } from '@nimiplatform/sdk/app';
import { createInitialStoreState } from '../lute/starterData';
import {
  LUTE_LIST_LEARNING_TERMS_OP,
  LUTE_VOCABULARY_INTEGRATION_ID,
  selectLuteLearningTerms,
  serveLuteVocabularyScope,
} from './vocabulary-provider';

describe('LUTE v3 vocabulary integration provider', () => {
  it('selects active learning terms (statuses 1–4) sorted by status for active language', () => {
    const state = createInitialStoreState();
    const out = selectLuteLearningTerms(state, { languageId: 'es' });
    expect(out.languageId).toBe('es');
    expect(out.languageName).toBe('Spanish');
    expect(out.activeBookTitle).toContain('Madrid');
    expect(out.terms.length).toBeGreaterThan(0);
    expect(out.terms.every((t) => t.status >= 1 && t.status <= 4)).toBe(true);
  });

  it('registers provider, serves vocabulary.list_learning_terms, and unregisters on abort', async () => {
    const controller = new AbortController();
    const state = createInitialStoreState();
    let polls = 0;

    const provider: NimiAppIntegrationProvider = {
      registerProvider: vi.fn(async (input) => {
        expect(input.integrationId).toBe(LUTE_VOCABULARY_INTEGRATION_ID);
        expect(input.operations[0]?.retryPolicy).toBe('none');
        return {
          targetRef: 'iap_lute_test',
          integrationId: input.integrationId,
          displayName: input.displayName,
          kind: 'app',
          accountLabel: '',
          available: true,
          operations: [...input.operations],
          permittedOperations: [],
          skill: input.skill,
        };
      }),
      pollProvider: vi.fn(async () => {
        polls += 1;
        if (polls === 1) {
          return {
            calls: [
              {
                callId: 'call-vocab-1',
                targetRef: 'iap_lute_test',
                operation: LUTE_LIST_LEARNING_TERMS_OP,
                inputJson: JSON.stringify({ languageId: 'es', limit: 10 }),
                files: undefined,
              },
            ],
            canceledCallIds: [],
          };
        }
        controller.abort();
        return { calls: [], canceledCallIds: [] };
      }),
      completeProvider: vi.fn(async () => ({}) as never),
      unregisterProvider: vi.fn(async () => ({}) as never),
    };

    await serveLuteVocabularyScope(provider, () => state, controller.signal);

    expect(provider.registerProvider).toHaveBeenCalledTimes(1);
    expect(provider.completeProvider).toHaveBeenCalledTimes(1);
    const completed = vi.mocked(provider.completeProvider).mock.calls[0]?.[0];
    expect(completed?.errorCode).toBe('');
    const payload = JSON.parse(completed?.resultJson ?? '{}') as { terms: unknown[]; languageId: string };
    expect(payload.languageId).toBe('es');
    expect(payload.terms.length).toBeGreaterThan(0);
    expect(provider.unregisterProvider).toHaveBeenCalledWith({ targetRef: 'iap_lute_test' });
  });
});
