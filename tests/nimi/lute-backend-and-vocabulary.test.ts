import { spawnSync } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import { cp, mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  ensureLuteRuntimePrepared,
  resolveStagedRuntimePaths,
  verifyPortablePythonRuntime,
} from '../../scripts/prepare-lute-runtime.mjs';
import {
  LuteBackend,
  resolveLutePythonBinary,
  resolveLuteServerScript,
} from '../../src-electron/backend.js';
import {
  LUTE_LIST_LEARNING_TERMS_OP,
  LUTE_VOCABULARY_INTEGRATION_ID,
  LUTE_VOCABULARY_OPERATIONS,
  VocabularyCompanion,
  type ListLearningTermsOutput,
  type LuteIntegrationClient,
} from '../../src-electron/vocabulary-companion.js';

const testDir = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(testDir, '..', '..');

function canonicalPath(targetPath: string): string {
  try {
    return realpathSync.native(targetPath);
  } catch {
    return path.resolve(targetPath);
  }
}

function isPidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

describe('Real Upstream LUTE v3 Python + SQLite + Waitress Engine & Vocabulary Companion', () => {
  let tempUserDataDir: string;
  let backend: LuteBackend;
  let readyPort: number;
  let dataDir: string;
  let dbPath: string;
  let spanishLangId: number;
  let createdBookId: number;

  beforeAll(async () => {
    await ensureLuteRuntimePrepared();
    tempUserDataDir = await mkdtemp(path.join(os.tmpdir(), 'lute-v3-nimi-test-'));
    backend = new LuteBackend({
      appRoot,
      userDataDir: tempUserDataDir,
      packaged: false,
      injectNimiOverlay: true,
    });
    const state = await backend.waitForReady();
    readyPort = state.port;
    dataDir = state.dataDir;
    dbPath = state.dbPath;
  }, 300_000);

  afterAll(async () => {
    if (backend) {
      await backend.close();
    }
    if (tempUserDataDir) {
      await rm(tempUserDataDir, { recursive: true, force: true }).catch(() => undefined);
    }
  });

  it('packages a genuinely relocatable portable Python runtime with zero host paths, zero bytecode writes, and strict loopback/packaged boundaries', async () => {
    const { pythonDir, pythonExe } = resolveStagedRuntimePaths(appRoot);
    const report = verifyPortablePythonRuntime(pythonDir);

    expect(report.ok).toBe(true);
    expect(report.python).toMatch(/^3\.12\./u);
    expect(report.lute).toBe('3.10.3');
    expect(report.language_count).toBeGreaterThanOrEqual(5);
    expect(canonicalPath(report.lute_file).toLowerCase().startsWith(canonicalPath(pythonDir).toLowerCase())).toBe(true);

    // Relocate the entire portable Python tree outside the repo and verify scrubbed-env Lute SQLite init + reopen
    const relocatedBase = await mkdtemp(path.join(os.tmpdir(), 'lute-v3-relocated-runtime-'));
    try {
      const relocatedPythonDir = path.join(relocatedBase, 'python');
      await cp(pythonDir, relocatedPythonDir, { recursive: true, dereference: true });
      const relocatedReport = verifyPortablePythonRuntime(relocatedPythonDir);
      expect(relocatedReport.ok).toBe(true);
      expect(relocatedReport.lute).toBe('3.10.3');
      expect(
        canonicalPath(relocatedReport.lute_file).toLowerCase().startsWith(canonicalPath(relocatedPythonDir).toLowerCase()),
      ).toBe(true);
    } finally {
      await rm(relocatedBase, { recursive: true, force: true }).catch(() => undefined);
    }

    // Production packaged mode must fail closed to process.resourcesPath and ignore *_PYTHON* env vars & explicitBin
    const prevRuntimeEnv = process.env.LUTE_PYTHON_RUNTIME_BIN;
    const prevVenvEnv = process.env.LUTE_VENV_PYTHON;
    const prevResourcesPath = (process as { resourcesPath?: string }).resourcesPath;
    const emptyResourcesDir = await mkdtemp(path.join(os.tmpdir(), 'lute-v3-empty-resources-'));
    try {
      process.env.LUTE_PYTHON_RUNTIME_BIN = pythonExe;
      process.env.LUTE_VENV_PYTHON = pythonExe;
      (process as { resourcesPath?: string }).resourcesPath = emptyResourcesDir;
      expect(() => resolveLutePythonBinary(appRoot, true, pythonExe)).toThrow(
        /Packaged portable LUTE v3 Python runtime not found/u,
      );
    } finally {
      if (prevRuntimeEnv === undefined) delete process.env.LUTE_PYTHON_RUNTIME_BIN;
      else process.env.LUTE_PYTHON_RUNTIME_BIN = prevRuntimeEnv;
      if (prevVenvEnv === undefined) delete process.env.LUTE_VENV_PYTHON;
      else process.env.LUTE_VENV_PYTHON = prevVenvEnv;
      if (prevResourcesPath === undefined) delete (process as { resourcesPath?: string }).resourcesPath;
      else (process as { resourcesPath?: string }).resourcesPath = prevResourcesPath;
      await rm(emptyResourcesDir, { recursive: true, force: true }).catch(() => undefined);
    }

    // Loopback & host-key security boundary checks on lute_nimi_server.py
    const serverScript = resolveLuteServerScript(appRoot, false);
    const configPath = path.join(dataDir, 'config.yml');
    const scrubbedEnv = {
      PATH: '',
      PYTHONHOME: '',
      PYTHONPATH: '',
      PYTHONNOUSERSITE: '1',
      ...(process.platform === 'win32' && process.env.SYSTEMROOT ? { SYSTEMROOT: process.env.SYSTEMROOT } : {}),
    };

    const nonLoopback = spawnSync(
      pythonExe,
      ['-I', '-B', '-X', 'utf8', serverScript, '--host', '0.0.0.0', '--port', '0', '--config', configPath],
      { env: { ...scrubbedEnv, LUTE_NIMI_HOST_KEY: 'test-key' }, encoding: 'utf8', windowsHide: true },
    );
    expect(nonLoopback.status).toBe(2);
    expect(nonLoopback.stderr).toMatch(/non-loopback/iu);

    const missingKey = spawnSync(
      pythonExe,
      ['-I', '-B', '-X', 'utf8', serverScript, '--host', '127.0.0.1', '--port', '0', '--config', configPath],
      { env: scrubbedEnv, encoding: 'utf8', windowsHide: true },
    );
    expect(missingKey.status).toBe(2);
    expect(missingKey.stderr).toMatch(/LUTE_NIMI_HOST_KEY/u);
  }, 120_000);

  it('starts real upstream LUTE v3 against isolated DATAPATH, rejects missing host key, and serves real HTML UI', async () => {
    expect(existsSync(dbPath)).toBe(true);
    expect(canonicalPath(dbPath).toLowerCase().startsWith(canonicalPath(tempUserDataDir).toLowerCase())).toBe(true);

    // Loopback port must fail closed without host key
    const unauthorized = await fetch(`http://127.0.0.1:${readyPort}/_nimi_api/health`);
    expect(unauthorized.status).toBe(403);

    const healthResp = await backend.apiRequest('/_nimi_api/health');
    expect(healthResp.status).toBe(200);
    const health = (await healthResp.json()) as {
      ok: boolean;
      version: string;
      datapath: string;
      database: string;
      python_version: string;
      sqlite_version: string;
    };
    expect(health.ok).toBe(true);
    expect(health.version).toBe('3.10.3');
    expect(health.python_version).toMatch(/^3\.12\./u);
    expect(health.sqlite_version).toMatch(/^3\./u);

    // Upstream Lute home page returns 200 OK with injected Nimi overlay script
    const homeResp = await backend.apiRequest('/');
    expect(homeResp.status).toBe(200);
    const html = await homeResp.text();
    expect(html).toContain('Lute');
    expect(html).toContain('/_nimi/nimi-overlay.js');
    expect(html).toContain('/_nimi/nimi-overlay.css');

    // Confirm real predefined languages loaded from bundled site-packages/lute/db/language_defs
    const ctxResp = await backend.apiRequest('/_nimi_api/context');
    expect(ctxResp.status).toBe(200);
    const ctx = (await ctxResp.json()) as {
      languages: Array<{ id: number; code: string; name: string }>;
    };
    const spanish = ctx.languages.find((l) => l.name === 'Spanish');
    expect(spanish).toBeDefined();
    expect(spanish?.code).toBe('es');
    spanishLangId = spanish!.id;
  });

  it('creates a real book & saves real learning terms into lute.db and matches qwerty-learner vocabulary contract', async () => {
    // 1. Create a real Spanish book through upstream Lute's POST /book/new route
    const bookForm = new URLSearchParams({
      language_id: String(spanishLangId),
      title: 'El Café de la Mañana',
      text: 'Buenos días, amigo. Quiero un café con leche en la biblioteca tranquila.',
      split_by: 'paragraphs',
      threshold_page_tokens: '250',
      source_uri: '',
      book_tags: JSON.stringify([{ value: 'graded' }]),
    });
    const createBookResp = await backend.apiRequest('/book/new', '', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: bookForm,
    });
    expect(createBookResp.status).toBe(302);
    const location = createBookResp.headers.get('location') || '';
    const match = location.match(/\/read\/(\d+)\/page\/1/u);
    expect(match).not.toBeNull();
    createdBookId = Number(match![1]);
    expect(createdBookId).toBeGreaterThan(0);

    // 2. Render real reading page & start_reading tokenized spans (and verify fragment has no overlay injected)
    const readPageResp = await backend.apiRequest(`/read/${createdBookId}/page/1`);
    expect(readPageResp.status).toBe(200);
    const readPageHtml = await readPageResp.text();
    expect(readPageHtml).toContain('El Café de la Mañana');
    expect(readPageHtml).toContain('/_nimi/nimi-overlay.js');

    const startReadResp = await backend.apiRequest(`/read/start_reading/${createdBookId}/1`);
    expect(startReadResp.status).toBe(200);
    const startReadHtml = await startReadResp.text();
    expect(startReadHtml).toContain('textsentence');
    expect(startReadHtml).not.toContain('/_nimi/nimi-overlay.js');

    // 3. Save real terms through upstream Lute's /read/termform/<langId>/<text> endpoint
    const saveTerm = async (fields: {
      text: string;
      translation: string;
      romanization?: string;
      status: number;
      tags?: string[];
      parents?: string[];
    }) => {
      const form = new URLSearchParams({
        language_id: String(spanishLangId),
        original_text: fields.text,
        text: fields.text,
        translation: fields.translation,
        romanization: fields.romanization ?? '',
        status: String(fields.status),
        parentslist: JSON.stringify((fields.parents ?? []).map((p) => ({ value: p }))),
        termtagslist: JSON.stringify((fields.tags ?? []).map((t) => ({ value: t }))),
        current_image: '',
      });
      const encoded = encodeURIComponent(fields.text);
      const resp = await backend.apiRequest(`/read/termform/${spanishLangId}/${encoded}`, '', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: form,
      });
      expect(resp.status).toBe(200);
      const body = await resp.text();
      // Embedded iframe updated template must NOT inject the Nimi overlay
      expect(body).not.toContain('/_nimi/nimi-overlay.js');
    };

    await saveTerm({
      text: 'buenos días',
      translation: 'good morning',
      romanization: 'BWEH-nos DEE-ahs',
      status: 1,
      tags: ['greeting', 'phrase'],
    });
    await saveTerm({
      text: 'biblioteca',
      translation: 'library',
      romanization: 'bee-blee-oh-TEH-kah',
      status: 3,
      tags: ['place'],
    });
    await saveTerm({
      text: 'tranquila',
      translation: 'quiet; calm',
      status: 99, // Well Known -> excluded unless includeKnown=true, mapped to status 5 when included
      parents: ['tranquilo'],
    });
    await saveTerm({
      text: 'con',
      translation: 'with',
      status: 98, // Ignored -> always excluded
    });

    // 4. Query via VocabularyCompanion against live SQLite backend (matching qwerty-learner contract)
    const mockIntegration: LuteIntegrationClient = {
      registerProvider: vi.fn(),
      pollProvider: vi.fn(),
      completeProvider: vi.fn(),
      unregisterProvider: vi.fn(),
    };
    const companion = new VocabularyCompanion(mockIntegration, backend);
    const signal = new AbortController().signal;

    // Default call (no languageId, includeKnown omitted): auto-selects Spanish learning terms (statuses 1..4)
    const defaultPayload = await companion.executeOperation(
      LUTE_LIST_LEARNING_TERMS_OP,
      JSON.stringify({ limit: 50 }),
      signal,
    );
    expect(defaultPayload.languageId).toBe('es');
    expect(defaultPayload.languageName).toBe('Spanish');
    expect(defaultPayload.activeBookTitle).toBe('El Café de la Mañana');
    expect(defaultPayload.terms.length).toBe(2);

    const phraseTerm = defaultPayload.terms.find((t) => t.text === 'buenos días');
    expect(phraseTerm).toBeDefined();
    expect(phraseTerm?.text).not.toContain('\u200B'); // Zero-width spaces stripped!
    expect(phraseTerm?.translation).toBe('good morning');
    expect(phraseTerm?.pronunciation).toBe('BWEH-nos DEE-ahs');
    expect(phraseTerm?.languageId).toBe('es');
    expect(phraseTerm?.languageName).toBe('Spanish');
    expect(phraseTerm?.status).toBe(1);
    expect(phraseTerm?.tags).toEqual(['greeting', 'phrase']);

    const libraryTerm = defaultPayload.terms.find((t) => t.text === 'biblioteca');
    expect(libraryTerm).toBeDefined();
    expect(libraryTerm?.status).toBe(3);

    // Status 99 (Well Known) and 98 (Ignored) must not appear by default
    expect(defaultPayload.terms.some((t) => t.text === 'tranquila')).toBe(false);
    expect(defaultPayload.terms.some((t) => t.text === 'con')).toBe(false);

    // includeKnown=true includes status 99 mapped to status 5, while still excluding ignored (98)
    const withKnown = await companion.executeOperation(
      LUTE_LIST_LEARNING_TERMS_OP,
      JSON.stringify({ languageId: 'es', includeKnown: true, limit: 50 }),
      signal,
    );
    expect(withKnown.languageId).toBe('es');
    const knownTerm = withKnown.terms.find((t) => t.text === 'tranquila');
    expect(knownTerm).toBeDefined();
    expect(knownTerm?.status).toBe(5);
    expect(knownTerm?.notes).toContain('tranquilo');
    expect(withKnown.terms.some((t) => t.text === 'con')).toBe(false);

    // Respects limit=1
    const limited = await companion.executeOperation(
      LUTE_LIST_LEARNING_TERMS_OP,
      JSON.stringify({ languageId: 'es', limit: 1 }),
      signal,
    );
    expect(limited.terms).toHaveLength(1);
    expect(limited.terms[0]?.text).toBe('buenos días');

    // Respects explicit languageId filtering for another language
    const germanPayload = await companion.executeOperation(
      LUTE_LIST_LEARNING_TERMS_OP,
      JSON.stringify({ languageId: 'de', limit: 20 }),
      signal,
    );
    expect(germanPayload.languageId).toBe('de');
    expect(germanPayload.languageName).toBe('German');
    expect(germanPayload.terms).toHaveLength(0);

    // Fail-closed input validation
    await expect(
      companion.executeOperation(LUTE_LIST_LEARNING_TERMS_OP, JSON.stringify({ limit: 0 }), signal),
    ).rejects.toThrow('LUTE_INVALID_INPUT');
    await expect(
      companion.executeOperation(LUTE_LIST_LEARNING_TERMS_OP, JSON.stringify({ limit: 500 }), signal),
    ).rejects.toThrow('LUTE_INVALID_INPUT');
    await expect(
      companion.executeOperation(LUTE_LIST_LEARNING_TERMS_OP, JSON.stringify({ includeKnown: 'yes' }), signal),
    ).rejects.toThrow('LUTE_INVALID_INPUT');
    await expect(
      companion.executeOperation(LUTE_LIST_LEARNING_TERMS_OP, JSON.stringify({ extra: true }), signal),
    ).rejects.toThrow('LUTE_INVALID_INPUT');

    // 5. Verify /_nimi_api/terms/save_gloss persists straight into lute.db
    const saveGlossResp = await backend.apiRequest('/_nimi_api/terms/save_gloss', '', {
      method: 'POST',
      body: JSON.stringify({
        languageId: spanishLangId,
        text: 'café',
        translation: 'coffee; cafe',
        pronunciation: 'kah-FEH',
        status: 2,
      }),
    });
    expect(saveGlossResp.status).toBe(200);
    const savedGloss = (await saveGlossResp.json()) as {
      ok: boolean;
      term: { text: string; translation: string; pronunciation: string; status: number };
    };
    expect(savedGloss.ok).toBe(true);
    expect(savedGloss.term.text).toBe('café');
    expect(savedGloss.term.translation).toBe('coffee; cafe');
    expect(savedGloss.term.status).toBe(2);
  });

  it('registers io.github.nimiplatform.lute-v3.vocabulary.v1 and serves qwerty-learner call lifecycle end-to-end', async () => {
    const registerProvider = vi.fn().mockResolvedValue({ targetRef: 'target:lute-vocab-1' });
    const unregisterProvider = vi.fn().mockResolvedValue({});
    let resolveCompleted!: () => void;
    const completedPromise = new Promise<void>((resolve) => {
      resolveCompleted = resolve;
    });
    const completeProvider = vi.fn().mockImplementation(async () => {
      resolveCompleted();
      return {};
    });
    let pollCount = 0;

    const integration: LuteIntegrationClient = {
      registerProvider,
      unregisterProvider,
      completeProvider,
      pollProvider: vi.fn().mockImplementation(async () => {
        pollCount += 1;
        if (pollCount === 1) {
          return {
            calls: [
              {
                callId: 'call-qwerty-1',
                targetRef: 'target:lute-vocab-1',
                consumerRef: 'consumer:qwerty-learner',
                operation: LUTE_LIST_LEARNING_TERMS_OP,
                inputJson: JSON.stringify({ languageId: 'es', limit: 50 }),
              },
            ],
            canceledCallIds: [],
          };
        }
        await completedPromise;
        companion.stop();
        return { calls: [], canceledCallIds: [] };
      }),
    };

    const companion = new VocabularyCompanion(integration, backend);
    await companion.serve();

    expect(registerProvider).toHaveBeenCalledTimes(1);
    const registerArg = registerProvider.mock.calls[0]?.[0];
    expect(registerArg.integrationId).toBe(LUTE_VOCABULARY_INTEGRATION_ID);
    expect(LUTE_VOCABULARY_OPERATIONS.every((op) => op.retryPolicy === 'none' && op.supportsCancel === false)).toBe(true);
    expect(completeProvider).toHaveBeenCalledWith(
      expect.objectContaining({
        callId: 'call-qwerty-1',
        errorCode: '',
      }),
    );

    const payload = JSON.parse(completeProvider.mock.calls[0]?.[0]?.resultJson ?? '{}') as ListLearningTermsOutput;
    expect(payload.languageId).toBe('es');
    expect(payload.languageName).toBe('Spanish');
    expect(payload.activeBookTitle).toBe('El Café de la Mañana');
    expect(payload.terms.map((t) => t.text)).toEqual(expect.arrayContaining(['buenos días', 'café', 'biblioteca']));
    expect(unregisterProvider).toHaveBeenCalledWith({ targetRef: 'target:lute-vocab-1' });
  });

  it('persists books and learning terms in lute.db across a full backend restart, kills the worker cleanly, and leaves zero bytecode cache', async () => {
    const firstPid = backend.getChildPid();
    expect(typeof firstPid).toBe('number');

    // Cleanly stop first Python/Waitress process and confirm zero orphan
    await backend.close();
    if (typeof firstPid === 'number') {
      expect(isPidAlive(firstPid)).toBe(false);
    }

    // Start a brand-new LuteBackend pointing at the exact same tempUserDataDir
    const restarted = new LuteBackend({
      appRoot,
      userDataDir: tempUserDataDir,
      packaged: false,
      injectNimiOverlay: false,
    });
    backend = restarted;
    const state = await restarted.waitForReady();
    const restartedPid = restarted.getChildPid();
    expect(state.dbPath).toBe(dbPath);
    expect(typeof restartedPid).toBe('number');
    expect(restartedPid).not.toBe(firstPid);

    // Verify book page & saved learning terms survived restart in lute.db
    const ctxResp = await restarted.apiRequest('/_nimi_api/context', `?bookId=${createdBookId}&pageNum=1`);
    expect(ctxResp.status).toBe(200);
    const ctx = (await ctxResp.json()) as {
      activeBook: { id: number; title: string; pageText: string } | null;
      learningTerms: Array<{ text: string; translation: string }>;
    };
    expect(ctx.activeBook?.id).toBe(createdBookId);
    expect(ctx.activeBook?.title).toBe('El Café de la Mañana');
    expect(ctx.activeBook?.pageText).toContain('Buenos días, amigo');

    const mockIntegration: LuteIntegrationClient = {
      registerProvider: vi.fn(),
      pollProvider: vi.fn(),
      completeProvider: vi.fn(),
      unregisterProvider: vi.fn(),
    };
    const companion = new VocabularyCompanion(mockIntegration, restarted);
    const persisted = await companion.executeOperation(
      LUTE_LIST_LEARNING_TERMS_OP,
      JSON.stringify({ languageId: 'es', limit: 50 }),
      new AbortController().signal,
    );
    expect(persisted.activeBookTitle).toBe('El Café de la Mañana');
    expect(persisted.terms.map((t) => t.text)).toEqual(expect.arrayContaining(['buenos días', 'café', 'biblioteca']));

    // Clean shutdown of restarted worker and confirm process exit
    await restarted.close();
    if (typeof restartedPid === 'number') {
      expect(isPidAlive(restartedPid)).toBe(false);
    }

    // Confirm `-I -B` runtime execution wrote ZERO __pycache__ / .pyc / .pyo files into the portable runtime tree
    const { pythonDir } = resolveStagedRuntimePaths(appRoot);
    const postRunCheck = verifyPortablePythonRuntime(pythonDir);
    expect(postRunCheck.ok).toBe(true);
  });
});
