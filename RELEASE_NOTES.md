# Release Notes — LUTE v3 3.10.5

- Packaged upstream **LUTE v3 3.10.3** (Python Flask, SQLAlchemy, and SQLite graded reading & vocabulary mastery engine, MIT) as a Nimi native desktop app (`windows-x86_64` and `macos-aarch64`) with a self-contained, zero-`.pyc` portable Python 3.12 runtime and local SQLite persistence inside the Nimi host profile (`lute-data/`).
- Added the non-intrusive on-demand **AI Reading Tutor** (`Alt+T`) backed by Nimi Runtime (`tutor` text generation and optional `tts` speech synthesis) with one-click **Save Gloss to LUTE DB**, plus cross-app vocabulary sharing (`io.github.nimiplatform.lute-v3.vocabulary.v1`).
- Adopted Nimi App Shell 0.28.0, SDK 0.27.1, and App Tools 0.18.1 with canonical `snapshot.revoked` handling, stable view identity (`snapshot.view.viewKey`), and monotonic account-epoch isolation for active AI/TTS requests while preserving local books, terms, and drafts across transient disconnects.
- Canonicalized filesystem paths (`realpathSync.native`) in portable Python relocation tests and decoupled the Nimi package version (`3.10.4`) from the embedded upstream LUTE Python version (`3.10.3`) for clean cross-platform CI verification.
- Release 3.10.5: configured dedicated Apple Silicon macOS build workflow and upgraded `@nimiplatform/app-tools` to `0.18.4` for dual-platform desktop packaging.
