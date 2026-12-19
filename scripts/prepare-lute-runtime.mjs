import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const venvDir = path.join(appRoot, '.venv');
const venvPython = process.platform === 'win32'
  ? path.join(venvDir, 'Scripts', 'python.exe')
  : path.join(venvDir, 'bin', 'python');

const IMPORT_CHECK_SCRIPT = [
  'import json, os, sys',
  'import lute, flask, flask_sqlalchemy, flask_wtf, waitress, yaml, openepub, pypdf, bs4, ahocorapy, requests, jaconv, platformdirs, subtitle_parser',
  'print(json.dumps({"version": lute.__version__, "lute_file": os.path.realpath(lute.__file__), "python": f"{sys.version_info.major}.{sys.version_info.minor}.{sys.version_info.micro}"}))',
].join('; ');

function probePythonCandidate(command, extraArgs = []) {
  const res = spawnSync(
    command,
    [
      ...extraArgs,
      '-c',
      'import sys; print(f"{sys.version_info.major}|{sys.version_info.minor}|{sys.version_info.micro}|{sys.executable}")',
    ],
    { encoding: 'utf8', windowsHide: true },
  );
  if (res.status !== 0 || !res.stdout) {
    return null;
  }
  const line = res.stdout.trim().split(/\r?\n/u).pop() || '';
  const parts = line.split('|');
  if (parts.length < 4) {
    return null;
  }
  const major = Number(parts[0]);
  const minor = Number(parts[1]);
  const micro = Number(parts[2]);
  const executable = parts.slice(3).join('|').trim();
  if (major !== 3 || minor < 8 || minor > 12 || !executable || !existsSync(executable)) {
    return null;
  }
  return { major, minor, micro, executable };
}

function findSupportedBasePython() {
  const candidates = [];
  if (process.env.LUTE_PYTHON_BIN?.trim()) {
    candidates.push([process.env.LUTE_PYTHON_BIN.trim(), []]);
  }

  const home = os.homedir();
  if (process.platform === 'win32') {
    candidates.push([path.join(home, '.local', 'bin', 'python3.12.exe'), []]);
    const appData = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
    const uvPythonRoot = path.join(appData, 'uv', 'python');
    if (existsSync(uvPythonRoot)) {
      try {
        const dirs = readdirSync(uvPythonRoot, { withFileTypes: true })
          .filter((d) => d.isDirectory() && /^cpython-3\.(?:12|11|10)\./u.test(d.name))
          .map((d) => d.name)
          .sort((a, b) => b.localeCompare(a));
        for (const dir of dirs) {
          candidates.push([path.join(uvPythonRoot, dir, 'python.exe'), []]);
        }
      } catch {
        // Ignore directory listing errors.
      }
    }
    candidates.push(['py', ['-3.12']]);
    candidates.push(['py', ['-3.11']]);
    candidates.push(['py', ['-3.10']]);
    candidates.push(['python3.12', []]);
    candidates.push(['python3.11', []]);
    candidates.push(['python3', []]);
    candidates.push(['python', []]);
  } else {
    candidates.push([path.join(home, '.local', 'bin', 'python3.12'), []]);
    const uvPythonRoot = path.join(home, '.local', 'share', 'uv', 'python');
    if (existsSync(uvPythonRoot)) {
      try {
        const dirs = readdirSync(uvPythonRoot, { withFileTypes: true })
          .filter((d) => d.isDirectory() && /^cpython-3\.(?:12|11|10)\./u.test(d.name))
          .map((d) => d.name)
          .sort((a, b) => b.localeCompare(a));
        for (const dir of dirs) {
          candidates.push([path.join(uvPythonRoot, dir, 'bin', 'python3'), []]);
        }
      } catch {
        // Ignore directory listing errors.
      }
    }
    candidates.push(['/opt/homebrew/bin/python3.12', []]);
    candidates.push(['/usr/local/bin/python3.12', []]);
    candidates.push(['python3.12', []]);
    candidates.push(['python3.11', []]);
    candidates.push(['python3.10', []]);
    candidates.push(['python3', []]);
    candidates.push(['python', []]);
  }

  for (const [cmd, args] of candidates) {
    const probed = probePythonCandidate(cmd, args);
    if (probed) {
      return probed;
    }
  }

  throw new Error(
    'LUTE v3 requires CPython 3.8–3.12 (recommended: 3.12; Python 3.13+ is not supported by upstream wheels). Set LUTE_PYTHON_BIN to a Python 3.12 executable and retry.',
  );
}

function ensureLanguageDefsSubmodule() {
  const defsRoot = path.join(appRoot, 'lute', 'db', 'language_defs');
  const englishDef = path.join(defsRoot, 'english', 'definition.yaml');
  if (existsSync(englishDef)) {
    return;
  }
  process.stdout.write('[lute-v3] Initializing upstream lute/db/language_defs submodule...\n');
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

function verifyVenvImports() {
  if (!existsSync(venvPython)) {
    return null;
  }
  const probe = probePythonCandidate(venvPython);
  if (!probe) {
    return null;
  }
  const res = spawnSync(venvPython, ['-c', IMPORT_CHECK_SCRIPT], {
    cwd: appRoot,
    encoding: 'utf8',
    windowsHide: true,
    env: {
      ...process.env,
      PYTHONUTF8: '1',
      PYTHONNOUSERSITE: '1',
    },
  });
  if (res.status !== 0 || !res.stdout) {
    return null;
  }
  try {
    const parsed = JSON.parse(res.stdout.trim());
    const expectedPrefix = path.resolve(appRoot, 'lute').toLowerCase();
    const actualFile = String(parsed.lute_file || '').toLowerCase();
    if (!actualFile.startsWith(expectedPrefix)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function runChecked(command, args, label) {
  const res = spawnSync(command, args, {
    cwd: appRoot,
    stdio: 'inherit',
    windowsHide: true,
    env: {
      ...process.env,
      PYTHONUTF8: '1',
      PYTHONNOUSERSITE: '1',
    },
  });
  if (res.status !== 0) {
    throw res.error || new Error(`${label} failed with exit code ${String(res.status)}`);
  }
}

ensureLanguageDefsSubmodule();

const existing = verifyVenvImports();
if (existing) {
  process.stdout.write(
    `[lute-v3] Verified upstream LUTE v${existing.version} runtime (.venv Python ${existing.python}).\n`,
  );
  process.exit(0);
}

const basePython = findSupportedBasePython();
const existingVenvProbe = existsSync(venvPython) ? probePythonCandidate(venvPython) : null;
if (!existingVenvProbe) {
  if (existsSync(venvDir)) {
    process.stdout.write('[lute-v3] Rebuilding incompatible .venv with supported CPython...\n');
    rmSync(venvDir, { recursive: true, force: true });
  }
  process.stdout.write(
    `[lute-v3] Creating .venv with CPython ${basePython.major}.${basePython.minor}.${basePython.micro} (${basePython.executable})...\n`,
  );
  runChecked(basePython.executable, ['-m', 'venv', venvDir], 'python -m venv');
}

process.stdout.write('[lute-v3] Installing build tools and upstream lute-v3 package into .venv...\n');
runChecked(venvPython, ['-m', 'pip', 'install', '--upgrade', 'pip', 'flit_core', 'setuptools', 'wheel'], 'pip build-tools');

const editableInstall = spawnSync(
  venvPython,
  ['-m', 'pip', 'install', '-e', '.', '--no-build-isolation'],
  {
    cwd: appRoot,
    stdio: 'inherit',
    windowsHide: true,
    env: {
      ...process.env,
      PYTHONUTF8: '1',
      PYTHONNOUSERSITE: '1',
    },
  },
);

if (editableInstall.status !== 0) {
  // Fallback guard in case optional natto-py fails on a host without MeCab tooling.
  process.stderr.write('[lute-v3] Retrying dependency installation without optional natto-py...\n');
  runChecked(
    venvPython,
    [
      '-m',
      'pip',
      'install',
      'Flask-SQLAlchemy>=3.1.1,<4',
      'Flask-WTF>=1.2.1,<2',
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
    ],
    'pip install core dependencies',
  );
  runChecked(
    venvPython,
    ['-m', 'pip', 'install', '--no-deps', '--no-build-isolation', '-e', '.'],
    'pip install -e . --no-deps',
  );
}

const verified = verifyVenvImports();
if (!verified) {
  throw new Error('LUTE v3 Python runtime verification failed after installation.');
}

process.stdout.write(
  `[lute-v3] Upstream LUTE v${verified.version} runtime ready (.venv Python ${verified.python}).\n`,
);
