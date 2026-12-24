# LUTE v3 — Learning Using Texts

LUTE v3 helps you acquire foreign languages through immersive graded reading. Powered by the real upstream **LUTE v3** Python Flask, SQLAlchemy, and SQLite engine inside a local Nimi desktop window, every word and multi-word phrase in your books is color-coded by your personal mastery level—from **Unknown (0)** and **New (1)** through **Learning (2–4)** to **Well Known (5 / Wkn)**.

## First Steps

1. **Start reading immediately** — LUTE v3 runs locally offline with no sign-in required. On first launch it initializes its SQLite database (`lute.db`) with upstream starter languages and sample texts, including an interactive Tutorial book.
2. **Import books & web pages** — Open **Books → Create new Book** to paste text or import `.txt`, `.epub`, `.pdf`, `.srt`, or `.vtt` files (with optional synced book audio), or use **Import web page**.
3. **Track words & multi-word phrases** — Click any highlighted word while reading to edit its translation, pronunciation, parent lemma, tags, and mastery status (`1`–`5`, `Wkn`, or `Ign`). Drag across adjacent words to create multi-word expressions. Every occurrence across your library updates automatically.
4. **Manage decks & export** — Open **Terms** to filter, bulk-edit, or export your vocabulary to CSV or Anki.

## On-Demand AI Reading Tutor (Nimi Runtime)

Click **AI Tutor** (`Alt+T`) in the bottom-right corner whenever you want AI assistance through your connected Nimi PC:

- **Explain Term & Etymology (`tutor` slot, required for AI)** — Reads your active LUTE v3 book page, selected word or phrase, and live SQLite gloss to explain contextual meaning, pronunciation, root lemma/etymology, and grammar—with one-click **Save Gloss to LUTE DB** to persist the gloss straight back into `lute.db`.
- **Sentence Grammar & Usage Examples (`tutor` slot)** — Breaks down complex clauses in the active sentence or provides level-appropriate usage examples.
- **Read Aloud (`tts` slot, optional)** — Synthesizes spoken audio for the active sentence or term when a speech synthesis model is configured in Nimi Center.

If Nimi is not connected or a slot is not configured yet, triggering an AI action opens Nimi Center to guide setup while leaving your local LUTE v3 library untouched.

## Cross-App Vocabulary Integration

LUTE v3 registers the `io.github.nimiplatform.lute-v3.vocabulary.v1` integration provider (`vocabulary.list_learning_terms`) while connected to Nimi Home. Approved partner apps such as **Qwerty Learner** can import your live learning vocabulary directly from `lute.db` for typing and recall practice.

## Data & Storage

- All languages, books, pages, sentences, vocabulary terms, reading statistics, and settings are stored locally in SQLite inside your Nimi host profile (`Electron userData/lute-data/lute.db`).
- Automatic and manual database backups, uploaded book audio, term images, and custom CSS themes are stored under `Electron userData/lute-data/` and never write outside the Nimi profile.
- Only the selected term, context sentence, active page excerpt, or recent learning terms you explicitly send through **AI Reading Tutor** are transmitted to your configured Nimi Runtime model.

## Limitations

- LUTE v3 runs as a native desktop app with an embedded local Python 3.12 + Flask + Waitress + SQLite engine.
- Japanese morphological parsing with MeCab (`natto-py`) is optional and only enabled if MeCab is installed on your machine; all space-delimited and character-parsed languages work out of the box.
- External online dictionaries and webpage imports require internet access.

## Help & Upstream Project

- [Nimi fork](https://github.com/nimiplatform/lute-v3) · [Report an issue](https://github.com/nimiplatform/nimi/issues)
- Upstream LUTE v3 project (MIT): https://github.com/LuteOrg/lute-v3
- LUTE v3 manual: https://luteorg.github.io/lute-manual/
