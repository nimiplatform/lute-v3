import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const localNimiDir = path.join(appRoot, '.nimi', 'local');
const runtimeRootDir = path.join(localNimiDir, 'lute-runtime');
const stagedPythonDir = path.join(runtimeRootDir, 'python');
const runtimeManifestPath = path.join(runtimeRootDir, 'runtime-manifest.json');
const pipCacheDir = path.join(localNimiDir, 'pip-cache');
const isWindows = process.platform === 'win32';

const RUNTIME_SCHEMA_VERSION = 2;
const PYTHON_MINOR_TAG = '3.12';

/**
 * Pinned, SHA256-verified Astral python-build-standalone `install_only_stripped`
 * archives engineered for full relocatability on Windows x64 and macOS arm64.
 *
 * Reusable portable-Python pattern across Nimi Python desktop apps:
 * - Zero `.venv`, zero `pyvenv.cfg`, zero host interpreter dependency, zero editable `.pth` links
 * - Runtime dependencies + non-editable `lute3` wheel installed directly into standalone `site-packages`
 * - Invoked in isolated no-bytecode mode (`-I -B -X utf8 -u`) so host `PYTHON*`, user site-packages,
 *   and `.pyc` writes inside signed app bundles are strictly eliminated
 */
export const PORTABLE_PYTHON_BUILDS = Object.freeze({
  'win32-x64': Object.freeze({
    releaseTag: '20261215',
    pythonVersion: '3.12.16',
    filename: 'cpython-3.12.16+20261215-x86_64-pc-windows-msvc-install_only_stripped.tar.gz',
    url: 'https://github.com/astral-sh/python-build-standalone/releases/download/20261215/cpython-3.12.16%2B20261215-x86_64-pc-windows-msvc-install_only_stripped.tar.gz',
    sha256: '51ce1061f62891598a63d3adefd55d4e6381ac82f2d2dbc7fe352511789831da',
  }),
  'darwin-arm64': Object.freeze({
    releaseTag: '20261215',
    pythonVersion: '3.12.16',
    filename: 'cpython-3.12.16+20261215-aarch64-apple-darwin-install_only_stripped.tar.gz',
    url: 'https://github.com/astral-sh/python-build-standalone/releases/download/20261215/cpython-3.12.16%2B20261215-aarch64-apple-darwin-install_only_stripped.tar.gz',
    sha256: '608715a9847420a9928bdf8d2fb8138b85fdd688880a5f957c25513160597255',
  }),
});

export const LUTE_RUNTIME_REQUIREMENTS = Object.freeze([
  'Flask-SQLAlchemy>=3.1.1,<4',
  'Flask-WTF>=1.2.1,<2',
  'natto-py>=1.0.1,<2',
  'jaconv>=0.3.4,<1',
  'platformdirs>=3.10.0,<4',
  'requests>=2.31.0,<3',
  'beautifulsoup4>=4.12.2,<5',
  'PyYAML>=6.0.1,<7',
  'toml>=0.10.2,<1',
  'waitress>=2.1.2,<3',
  'openepub>=0.0.9,<1',
  'pyparsing>=3.1.4',
  'pypdf>=3.17.4',
  'subtitle-parser>=1.3.0',
  'ahocorapy>=1.6.2',
]);

function getTargetPlatformKey() {
  return `${process.platform}-${process.arch}`;
}

function getPinnedPythonSpec() {
  const key = getTargetPlatformKey();
  const spec = PORTABLE_PYTHON_BUILDS[key];
  if (!spec) {
    throw new Error(
      `Unsupported host platform for portable LUTE v3 Python runtime: ${key}. Supported targets: ${Object.keys(PORTABLE_PYTHON_BUILDS).join(', ')}.`,
    );
  }
  return spec;
}

export function resolvePortablePythonExecutable(pythonRoot) {
  if (isWindows) {
    return path.join(pythonRoot, 'python.exe');
  }
  const versioned = path.join(pythonRoot, 'bin', `python${PYTHON_MINOR_TAG}`);
  if (existsSync(versioned)) {
    return versioned;
  }
  return path.join(pythonRoot, 'bin', 'python3');
}

export function resolvePortableSitePackagesDir(pythonRoot) {
  return isWindows
    ? path.join(pythonRoot, 'Lib', 'site-packages')
    : path.join(pythonRoot, 'lib', `python${PYTHON_MINOR_TAG}`, 'site-packages');
}

export function resolveStagedRuntimePaths(root = appRoot) {
  const runtimeDir = path.join(root, '.nimi', 'local', 'lute-runtime');
  const pythonDir = path.join(runtimeDir, 'python');
  return {
    runtimeDir,
    pythonDir,
    pythonExe: resolvePortablePythonExecutable(pythonDir),
    sitePackagesDir: resolvePortableSitePackagesDir(pythonDir),
    manifestPath: path.join(runtimeDir, 'runtime-manifest.json'),
  };
}

export function readUpstreamLuteVersion() {
  const initSource = readFileSync(path.join(appRoot, 'lute', '__init__.py'), 'utf8');
  const match = /^__version__\s*=\s*["']([^"']+)["']/mu.exec(initSource);
  if (!match || !match[1].trim()) {
    throw new Error('lute/__init__.py is missing a valid __version__ string.');
  }
  return match[1].trim();
}

function runChecked(command, args, options = {}) {
  const result = spawnSync(command, args, {
    stdio: 'inherit',
    windowsHide: true,
    ...options,
  });
  if (result.error) {
    throw new Error(`Failed to execute ${command}: ${result.error.message}`);
  }
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(' ')} exited with status ${String(result.status)}`);
  }
}

function sha256File(filePath) {
  return createHash('sha256').update(readFileSync(filePath)).digest('hex');
}

function maxMtimeMs(targetPath, ignoreNames = new Set()) {
  if (!existsSync(targetPath)) return 0;
  const stats = statSync(targetPath);
  if (stats.isFile()) return Math.floor(stats.mtimeMs);
  let latest = 0;
  for (const entry of readdirSync(targetPath, { withFileTypes: true })) {
    if (
      ignoreNames.has(entry.name)
      || entry.name.endsWith('.pyc')
      || entry.name.endsWith('.pyo')
    ) {
      continue;
    }
    const childMax = maxMtimeMs(path.join(targetPath, entry.name), ignoreNames);
    if (childMax > latest) latest = childMax;
  }
  return latest;
}

function ensureLanguageDefsSubmodule() {
  const defsRoot = path.join(appRoot, 'lute', 'db', 'language_defs');
  const englishDef = path.join(defsRoot, 'english', 'definition.yaml');
  if (existsSync(englishDef)) {
    return;
  }
  process.stdout.write('[lute-runtime] Initializing upstream lute/db/language_defs submodule...\n');
  const res = spawnSync(
    'git',
    ['-c', 'url.https://github.com/.insteadOf=git@github.com:', 'submodule', 'update', '--init', '--recursive'],
    { cwd: appRoot, stdio: 'inherit', windowsHide: true },
  );
  if (res.status !== 0 || !existsSync(englishDef)) {
    throw new Error(
      `Upstream language definitions missing at ${englishDef}. Run "git submodule update --init --recursive".`,
    );
  }
}

function computeRuntimeFingerprint(spec, appVersion) {
  const luteMtime = maxMtimeMs(
    path.join(appRoot, 'lute'),
    new Set(['__pycache__', '.git', '.github']),
  );
  const pyprojectMtime = maxMtimeMs(path.join(appRoot, 'pyproject.toml'));
  const payload = JSON.stringify({
    schema: RUNTIME_SCHEMA_VERSION,
    target: getTargetPlatformKey(),
    pythonSha256: spec.sha256,
    appVersion,
    requirements: LUTE_RUNTIME_REQUIREMENTS,
    luteMtime,
    pyprojectMtime,
  });
  return createHash('sha256').update(payload).digest('hex');
}

async function ensureStandalonePythonArchive(spec) {
  const explicitArchive = process.env.NIMI_PYTHON_STANDALONE_ARCHIVE?.trim();
  if (explicitArchive) {
    const resolved = path.resolve(explicitArchive);
    if (!existsSync(resolved)) {
      throw new Error(`NIMI_PYTHON_STANDALONE_ARCHIVE does not exist: ${resolved}`);
    }
    const actualSha = sha256File(resolved);
    if (actualSha !== spec.sha256) {
      throw new Error(
        `SHA256 mismatch for NIMI_PYTHON_STANDALONE_ARCHIVE (${resolved}): expected ${spec.sha256}, got ${actualSha}`,
      );
    }
    return resolved;
  }

  const cacheDir = process.env.NIMI_PYTHON_STANDALONE_CACHE_DIR?.trim()
    ? path.resolve(process.env.NIMI_PYTHON_STANDALONE_CACHE_DIR.trim())
    : path.join(localNimiDir, 'python-standalone');
  mkdirSync(cacheDir, { recursive: true });
  const archivePath = path.join(cacheDir, spec.filename);

  if (existsSync(archivePath)) {
    const actualSha = sha256File(archivePath);
    if (actualSha === spec.sha256) {
      process.stdout.write(`[lute-runtime] Reusing verified standalone Python archive: ${spec.filename}\n`);
      return archivePath;
    }
    process.stdout.write(`[lute-runtime] Cached archive checksum mismatch; re-downloading ${spec.filename}...\n`);
    rmSync(archivePath, { force: true });
  }

  process.stdout.write(
    `[lute-runtime] Downloading pinned standalone CPython ${spec.pythonVersion} (${spec.releaseTag})...\n`,
  );
  const response = await fetch(spec.url, {
    redirect: 'follow',
    headers: { 'User-Agent': 'nimi-lute-runtime-builder' },
  });
  if (!response.ok) {
    throw new Error(`Failed to download standalone Python (${response.status} ${response.statusText}): ${spec.url}`);
  }
  const bytes = Buffer.from(await response.arrayBuffer());
  const actualSha = createHash('sha256').update(bytes).digest('hex');
  if (actualSha !== spec.sha256) {
    throw new Error(
      `SHA256 verification failed for ${spec.filename}: expected ${spec.sha256}, got ${actualSha}`,
    );
  }
  const tempPart = `${archivePath}.${process.pid}.part`;
  writeFileSync(tempPart, bytes);
  renameSync(tempPart, archivePath);
  process.stdout.write(
    `[lute-runtime] Verified standalone Python archive SHA256 (${(bytes.length / (1024 * 1024)).toFixed(1)} MB).\n`,
  );
  return archivePath;
}

function buildInstallEnv(extra = {}) {
  const env = { ...process.env, ...extra };
  delete env.PYTHONHOME;
  delete env.PYTHONPATH;
  delete env.PYTHONSTARTUP;
  delete env.VIRTUAL_ENV;
  env.PYTHONNOUSERSITE = '1';
  env.PYTHONUTF8 = '1';
  env.PIP_DISABLE_PIP_VERSION_CHECK = '1';
  env.PIP_NO_PYTHON_VERSION_WARNING = '1';
  return env;
}

function walkTree(dirPath, visitor) {
  if (!existsSync(dirPath)) return;
  for (const entry of readdirSync(dirPath, { withFileTypes: true })) {
    const fullPath = path.join(dirPath, entry.name);
    const lstat = lstatSync(fullPath);
    visitor(fullPath, entry.name, lstat);
    if (lstat.isDirectory()) {
      walkTree(fullPath, visitor);
    }
  }
}

function prunePortablePythonTree(pythonRoot) {
  const sitePackages = resolvePortableSitePackagesDir(pythonRoot);
  const stdlibDir = isWindows
    ? path.join(pythonRoot, 'Lib')
    : path.join(pythonRoot, 'lib', `python${PYTHON_MINOR_TAG}`);

  // Remove build headers, static libs, GUI/Tkinter, test suites, and pip CLI wrappers
  // (pip console wrappers embed absolute build-machine interpreter paths in shebangs/launchers).
  const removablePaths = [
    path.join(pythonRoot, 'include'),
    path.join(pythonRoot, 'libs'),
    path.join(pythonRoot, 'tcl'),
    path.join(pythonRoot, 'share'),
    path.join(pythonRoot, 'pythonw.exe'),
    path.join(stdlibDir, 'tkinter'),
    path.join(stdlibDir, 'idlelib'),
    path.join(stdlibDir, 'ensurepip'),
    path.join(stdlibDir, 'turtledemo'),
    path.join(stdlibDir, 'turtle.py'),
    path.join(stdlibDir, 'test'),
    path.join(stdlibDir, 'pydoc_data'),
  ];

  if (isWindows) {
    removablePaths.push(path.join(pythonRoot, 'Scripts'));
  }

  for (const target of removablePaths) {
    rmSync(target, { recursive: true, force: true });
  }

  if (!isWindows) {
    // Keep only the standalone Python interpreter binaries in bin/; remove pip-generated wrapper scripts
    // whose #! lines would otherwise reference the staging directory path.
    const binDir = path.join(pythonRoot, 'bin');
    if (existsSync(binDir)) {
      const keepBinNames = new Set(['python3', `python${PYTHON_MINOR_TAG}`]);
      for (const entry of readdirSync(binDir)) {
        if (!keepBinNames.has(entry)) {
          rmSync(path.join(binDir, entry), { recursive: true, force: true });
        }
      }
    }
  }

  // Remove pip itself (not required at runtime by LUTE v3), build-origin metadata (`direct_url.json`),
  // and submodule VCS metadata under installed `site-packages/lute`.
  if (existsSync(sitePackages)) {
    for (const entry of readdirSync(sitePackages)) {
      if (entry === 'pip' || /^pip-.*\.dist-info$/u.test(entry)) {
        rmSync(path.join(sitePackages, entry), { recursive: true, force: true });
      }
      if (entry.endsWith('.dist-info')) {
        rmSync(path.join(sitePackages, entry, 'direct_url.json'), { force: true });
      }
    }

    const installedLangDefs = path.join(sitePackages, 'lute', 'db', 'language_defs');
    for (const vcsArtifact of ['.git', '.github', '.gitignore', '.gitattributes']) {
      rmSync(path.join(installedLangDefs, vcsArtifact), { recursive: true, force: true });
    }
  }

  // Remove all __pycache__ dirs, .pyc/.pyo files (which embed staging co_filename paths),
  // and any stray VCS directories/files inside the runtime tree.
  const toDelete = [];
  walkTree(pythonRoot, (fullPath, name, lstat) => {
    if (lstat.isDirectory() && (name === '__pycache__' || name === '.git' || name === '.github')) {
      toDelete.push(fullPath);
    } else if (lstat.isFile() && (name.endsWith('.pyc') || name.endsWith('.pyo') || name === '.git')) {
      toDelete.push(fullPath);
    }
  });
  for (const target of toDelete) {
    rmSync(target, { recursive: true, force: true });
  }
}

function findHostPathViolations(text, forbiddenRoots) {
  const violations = [];
  const patterns = [
    { label: 'Windows drive path', regex: /[A-Za-z]:[\\/]/u },
    { label: 'file:// checkout URL', regex: /file:\/\/\//iu },
    { label: 'Unix absolute host path', regex: /(?:^|[\s"'=])\/(?:Users|home|opt|usr|Library|private|var|tmp|Volumes)\//u },
  ];
  for (const { label, regex } of patterns) {
    if (regex.test(text)) {
      violations.push(label);
    }
  }
  const normalizedText = text.toLowerCase();
  for (const root of forbiddenRoots) {
    if (!root) continue;
    const norm = root.toLowerCase();
    const slashNorm = norm.replace(/\\/gu, '/');
    if (normalizedText.includes(norm) || normalizedText.includes(slashNorm)) {
      violations.push(`host path reference (${root})`);
    }
  }
  return violations;
}

/**
 * Verifies that a staged or packaged Python runtime is genuinely self-contained and relocatable:
 *  (a) Zero `.venv`, zero `pyvenv.cfg`, zero host absolute paths in any `*.pth` / `direct_url.json`,
 *      zero symlinks on Windows, zero `__pycache__` / `.pyc` / `.pyo` both pre-probe and post-probe,
 *      and full upstream LUTE v3 package assets (`language_defs`, `schema`, `templates`, `static`)
 *      bundled inside `site-packages/lute`.
 *  (b) Executing the runtime under a scrubbed environment (`PATH=""`, `PYTHONHOME=""`,
 *      `PYTHONPATH=""`, `PYTHONNOUSERSITE="1"`) with `-I -B -X utf8` imports `lute` and its core
 *      dependencies strictly from inside `pythonRoot`, initializes an isolated SQLite `lute.db`,
 *      saves a real vocabulary term, and re-opens `lute.db` to confirm persistence across restarts.
 */
export function verifyPortablePythonRuntime(pythonRoot, options = {}) {
  const resolvedRoot = path.resolve(pythonRoot);
  const pythonExe = resolvePortablePythonExecutable(resolvedRoot);
  if (!existsSync(pythonExe)) {
    throw new Error(`Portable Python executable not found at ${pythonExe}`);
  }
  const sitePackages = resolvePortableSitePackagesDir(resolvedRoot);
  const requiredAssets = [
    path.join(sitePackages, 'lute', '__init__.py'),
    path.join(sitePackages, 'lute', 'db', 'schema', 'baseline.sql'),
    path.join(sitePackages, 'lute', 'db', 'language_defs', 'english', 'definition.yaml'),
    path.join(sitePackages, 'lute', 'db', 'language_defs', 'spanish', 'definition.yaml'),
    path.join(sitePackages, 'lute', 'templates', 'index.html'),
    path.join(sitePackages, 'lute', 'static', 'css', 'styles.css'),
  ];
  for (const requiredAsset of requiredAssets) {
    if (!existsSync(requiredAsset)) {
      throw new Error(
        `Required bundled LUTE v3 runtime asset missing inside portable runtime: ${requiredAsset}`,
      );
    }
  }

  const expectedVersion = options.expectedLuteVersion || readUpstreamLuteVersion();
  const forbiddenRoots = [appRoot, os.homedir()].filter(Boolean);
  const pthFilesChecked = [];

  const assertCleanRuntimeTree = (phase) => {
    walkTree(resolvedRoot, (fullPath, name, lstat) => {
      const rel = path.relative(resolvedRoot, fullPath);
      const lower = name.toLowerCase();
      if (lower === 'pyvenv.cfg') {
        throw new Error(`Portable Python runtime must not contain host-bound pyvenv.cfg (${phase}): ${rel}`);
      }
      if (lower === '.venv') {
        throw new Error(`Portable Python runtime must not contain .venv (${phase}): ${rel}`);
      }
      if (lower === '.git') {
        throw new Error(`Portable Python runtime must not contain VCS metadata (${phase}): ${rel}`);
      }
      if (lower === '__pycache__' || lower.endsWith('.pyc') || lower.endsWith('.pyo')) {
        throw new Error(`Portable Python runtime must not contain bytecode cache (${phase}): ${rel}`);
      }
      if (isWindows && lstat.isSymbolicLink()) {
        throw new Error(`Portable Windows Python runtime must not contain symbolic links (${phase}): ${rel}`);
      }
      if (phase === 'pre-probe' && lstat.isFile() && lower.endsWith('.pth')) {
        pthFilesChecked.push(rel);
        const contents = readFileSync(fullPath, 'utf8');
        const violations = findHostPathViolations(contents, forbiddenRoots);
        if (violations.length > 0) {
          throw new Error(
            `Portable Python .pth file ${rel} contains non-relocatable host path(s): ${violations.join(', ')}`,
          );
        }
      }
      if (phase === 'pre-probe' && lstat.isFile() && name === 'direct_url.json') {
        const contents = readFileSync(fullPath, 'utf8');
        const violations = findHostPathViolations(contents, forbiddenRoots);
        if (violations.length > 0) {
          throw new Error(
            `Portable Python metadata ${rel} contains non-relocatable host path(s): ${violations.join(', ')}`,
          );
        }
      }
    });
  };
  assertCleanRuntimeTree('pre-probe');

  const tempVerifyDir = mkdtempSync(path.join(os.tmpdir(), 'lute-portable-verify-'));
  try {
    const verifyScript = [
      'import importlib.metadata as md',
      'import json, pathlib, sqlite3, sys',
      'expected_root = pathlib.Path(sys.argv[1]).resolve()',
      'data_dir = pathlib.Path(sys.argv[2]).resolve()',
      'expected_lute_ver = sys.argv[3]',
      '',
      'def is_inside(candidate, root):',
      '    try:',
      '        pathlib.Path(candidate).resolve().relative_to(root)',
      '        return True',
      '    except Exception:',
      '        return False',
      '',
      'assert is_inside(sys.executable, expected_root), f"executable outside runtime: {sys.executable}"',
      'assert is_inside(sys.prefix, expected_root), f"sys.prefix outside runtime: {sys.prefix}"',
      'assert is_inside(sys.base_prefix, expected_root), f"sys.base_prefix outside runtime: {sys.base_prefix}"',
      'for entry in sys.path:',
      '    if not entry:',
      '        continue',
      '    assert is_inside(entry, expected_root), f"sys.path entry outside portable runtime: {entry}"',
      '',
      'import ahocorapy, bs4, flask, flask_sqlalchemy, flask_wtf, jaconv, lute, openepub, platformdirs, pypdf, requests, sqlalchemy, subtitle_parser, waitress, yaml',
      'from lute.app_factory import create_app, data_initialization',
      'from lute.db import db',
      'from lute.models.language import Language',
      'from lute.term.model import Repository as TermBusinessRepository',
      '',
      'assert is_inside(lute.__file__, expected_root), f"lute imported from outside portable runtime: {lute.__file__}"',
      'assert is_inside(flask.__file__, expected_root), f"flask imported from outside portable runtime: {flask.__file__}"',
      'assert is_inside(waitress.__file__, expected_root), f"waitress imported from outside portable runtime: {waitress.__file__}"',
      'lute_ver = md.version("lute3")',
      'assert lute.__version__ == expected_lute_ver, f"unexpected lute.__version__ {lute.__version__} != {expected_lute_ver}"',
      'assert lute_ver == expected_lute_ver, f"unexpected lute3 dist version {lute_ver} != {expected_lute_ver}"',
      '',
      'data_dir.mkdir(parents=True, exist_ok=True)',
      'backups_dir = data_dir / "backups"',
      'backups_dir.mkdir(parents=True, exist_ok=True)',
      'cfg_path = data_dir / "config.yml"',
      'cfg_path.write_text(',
      '    "\\n".join([',
      '        "ENV: prod",',
      '        "DBNAME: lute.db",',
      '        f"DATAPATH: {json.dumps(str(data_dir).replace(chr(92), chr(47)))}",',
      '        f"BACKUP_PATH: {json.dumps(str(backups_dir).replace(chr(92), chr(47)))}",',
      '        "",',
      '    ]),',
      '    encoding="utf-8",',
      ')',
      '',
      '# 1. Initialize real LUTE SQLite database & starter languages from bundled language_defs',
      'app1 = create_app(str(cfg_path))',
      'with app1.app_context():',
      '    data_initialization(db.session)',
      '    langs = db.session.query(Language).order_by(Language.name).all()',
      '    lang_names = [lang.name for lang in langs]',
      '    assert "English" in lang_names and "Spanish" in lang_names, f"starter languages missing: {lang_names}"',
      '    spanish = next(lang for lang in langs if lang.name == "Spanish")',
      '    repo1 = TermBusinessRepository(db.session)',
      '    term = repo1.find_or_new(spanish.id, "biblioteca")',
      '    term.translation = "library"',
      '    term.status = 2',
      '    repo1.add(term)',
      '    repo1.commit()',
      '    spanish_id = spanish.id',
      '    lang_count = len(langs)',
      '    db.session.remove()',
      '    db.engine.dispose()',
      '',
      '# 2. Re-open same lute.db in a fresh Flask app instance and verify term mastery persisted',
      'app2 = create_app(str(cfg_path))',
      'with app2.app_context():',
      '    repo2 = TermBusinessRepository(db.session)',
      '    reopened = repo2.find(spanish_id, "biblioteca")',
      '    assert reopened is not None, "saved term missing after SQLite reopen"',
      '    assert reopened.translation == "library", f"unexpected translation: {reopened.translation}"',
      '    assert int(reopened.status) == 2, f"unexpected status: {reopened.status}"',
      '    db.session.remove()',
      '    db.engine.dispose()',
      '',
      'print(json.dumps({',
      '    "ok": True,',
      '    "python": f"{sys.version_info[0]}.{sys.version_info[1]}.{sys.version_info[2]}",',
      '    "lute": lute_ver,',
      '    "sqlite": sqlite3.sqlite_version,',
      '    "flask": md.version("Flask"),',
      '    "waitress": md.version("waitress"),',
      '    "language_count": lang_count,',
      '    "lute_file": str(pathlib.Path(lute.__file__).resolve()),',
      '}))',
    ].join('\n');

    const scrubbedEnv = {
      PATH: '',
      PYTHONHOME: '',
      PYTHONPATH: '',
      PYTHONNOUSERSITE: '1',
      ...(isWindows && process.env.SYSTEMROOT ? { SYSTEMROOT: process.env.SYSTEMROOT } : {}),
    };

    const tempDataDir = path.join(tempVerifyDir, 'lute-data');
    const result = spawnSync(
      pythonExe,
      ['-I', '-B', '-X', 'utf8', '-c', verifyScript, resolvedRoot, tempDataDir, expectedVersion],
      {
        cwd: tempVerifyDir,
        env: scrubbedEnv,
        encoding: 'utf8',
        windowsHide: true,
      },
    );

    if (result.error) {
      throw new Error(`Failed to execute portable Python verification (${pythonExe}): ${result.error.message}`);
    }
    if (result.status !== 0) {
      throw new Error(
        `Portable Python verification failed (exit ${String(result.status)}):\nSTDOUT: ${result.stdout || ''}\nSTDERR: ${result.stderr || ''}`,
      );
    }

    assertCleanRuntimeTree('post-probe');
    const parsed = JSON.parse(result.stdout.trim());
    return {
      ...parsed,
      pythonRoot: resolvedRoot,
      pythonExe,
      pthFilesChecked,
    };
  } finally {
    rmSync(tempVerifyDir, { recursive: true, force: true });
  }
}

function readExistingManifest() {
  if (!existsSync(runtimeManifestPath)) return null;
  try {
    return JSON.parse(readFileSync(runtimeManifestPath, 'utf8'));
  } catch {
    return null;
  }
}

export async function ensureLuteRuntimePrepared(options = {}) {
  const forceRebuild = options.force === true || process.env.LUTE_REBUILD_RUNTIME === '1';
  const spec = getPinnedPythonSpec();
  const luteVersion = readUpstreamLuteVersion();

  ensureLanguageDefsSubmodule();

  const expectedFingerprint = computeRuntimeFingerprint(spec, luteVersion);
  const existingManifest = readExistingManifest();
  if (
    !forceRebuild
    && existingManifest?.fingerprint === expectedFingerprint
    && existsSync(resolvePortablePythonExecutable(stagedPythonDir))
  ) {
    try {
      const verified = verifyPortablePythonRuntime(stagedPythonDir, { expectedLuteVersion: luteVersion });
      process.stdout.write(
        `[lute-runtime] Verified portable runtime: Python ${verified.python}, LUTE ${verified.lute}, Flask ${verified.flask}, Waitress ${verified.waitress}, SQLite ${verified.sqlite}\n`,
      );
      return { ...resolveStagedRuntimePaths(appRoot), verified };
    } catch (error) {
      process.stdout.write(
        `[lute-runtime] Existing staged runtime failed verification (${error instanceof Error ? error.message : String(error)}); rebuilding...\n`,
      );
    }
  }

  const archivePath = await ensureStandalonePythonArchive(spec);
  mkdirSync(runtimeRootDir, { recursive: true });
  mkdirSync(pipCacheDir, { recursive: true });

  const stagingWorkDir = mkdtempSync(path.join(runtimeRootDir, 'staging-'));
  try {
    process.stdout.write(`[lute-runtime] Extracting standalone Python ${spec.pythonVersion} into staging...\n`);
    runChecked('tar', ['-xzf', archivePath, '-C', stagingWorkDir], { cwd: appRoot });

    const stagingPythonRoot = path.join(stagingWorkDir, 'python');
    const stagingPythonExe = resolvePortablePythonExecutable(stagingPythonRoot);
    if (!existsSync(stagingPythonExe)) {
      throw new Error(`Extracted standalone Python archive did not contain ${stagingPythonExe}`);
    }

    const installEnv = buildInstallEnv();

    process.stdout.write('[lute-runtime] Installing Flask, SQLAlchemy, Waitress, and LUTE v3 runtime dependencies...\n');
    runChecked(
      stagingPythonExe,
      [
        '-I',
        '-X',
        'utf8',
        '-m',
        'pip',
        'install',
        '--cache-dir',
        pipCacheDir,
        '--no-compile',
        '--no-warn-script-location',
        '--prefer-binary',
        ...LUTE_RUNTIME_REQUIREMENTS,
      ],
      { cwd: appRoot, env: installEnv },
    );

    process.stdout.write(`[lute-runtime] Installing non-editable local LUTE ${luteVersion} wheel into portable runtime...\n`);
    runChecked(
      stagingPythonExe,
      [
        '-I',
        '-X',
        'utf8',
        '-m',
        'pip',
        'install',
        '--cache-dir',
        pipCacheDir,
        '--no-compile',
        '--no-warn-script-location',
        '--no-deps',
        '.',
      ],
      { cwd: appRoot, env: installEnv },
    );

    process.stdout.write('[lute-runtime] Pruning build-only metadata, wrappers, VCS files, and bytecode caches...\n');
    prunePortablePythonTree(stagingPythonRoot);

    process.stdout.write('[lute-runtime] Verifying staged portable Python runtime in scrubbed environment...\n');
    const stagingVerified = verifyPortablePythonRuntime(stagingPythonRoot, { expectedLuteVersion: luteVersion });

    rmSync(stagedPythonDir, { recursive: true, force: true });
    renameSync(stagingPythonRoot, stagedPythonDir);

    // Re-verify after relocation to final staged directory to prove relocatability.
    const verified = verifyPortablePythonRuntime(stagedPythonDir, { expectedLuteVersion: luteVersion });

    writeFileSync(
      runtimeManifestPath,
      `${JSON.stringify(
        {
          schemaVersion: RUNTIME_SCHEMA_VERSION,
          fingerprint: expectedFingerprint,
          target: getTargetPlatformKey(),
          pythonReleaseTag: spec.releaseTag,
          pythonVersion: verified.python,
          pythonArchiveSha256: spec.sha256,
          luteVersion: verified.lute,
          sqliteVersion: verified.sqlite,
          flaskVersion: verified.flask,
          waitressVersion: verified.waitress,
          languageCount: verified.language_count,
          stagingVerifiedLuteFile: path.relative(stagingPythonRoot, stagingVerified.lute_file),
          preparedAt: new Date().toISOString(),
        },
        null,
        2,
      )}\n`,
      'utf8',
    );

    process.stdout.write(
      `[lute-runtime] Ready (portable): Python ${verified.python}, LUTE ${verified.lute}, Flask ${verified.flask}, Waitress ${verified.waitress}, SQLite ${verified.sqlite}\n`,
    );
    return { ...resolveStagedRuntimePaths(appRoot), verified };
  } finally {
    rmSync(stagingWorkDir, { recursive: true, force: true });
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  await ensureLuteRuntimePrepared();
}
