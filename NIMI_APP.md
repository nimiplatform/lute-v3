# LUTE v3 — Learning Using Texts

LUTE v3 helps you acquire foreign languages through immersive graded reading. Every word and phrase in your text is color-coded by your personal mastery level—from **Unknown (0)** and **New (1)** through **Learning (2–4)** to **Well Known (5 / Known)**—so you can read at your own pace and watch your known-word percentage climb across every book.

## First Steps

1. **Start reading immediately** — LUTE v3 opens offline with starter graded stories in Spanish, French, German, Japanese, and English. No sign-in is required to read or track vocabulary.
2. **Click any word to inspect and grade it** — Select a highlighted word to open the Term Inspector on the right. Add a translation, pronunciation or romanization, root/parent lemma, tags, or notes, and assign a mastery status (`1`–`5`, `Known`, or `Ignore`) using the status buttons or keyboard shortcuts `1`–`5`. Every occurrence of that term across your library updates instantly.
3. **Highlight multi-word phrases** — Hold `Shift` and click a second word in the same paragraph to save an idiom or multi-word expression as a single tracked term.
4. **Add your own texts & export decks** — Open **Library** to paste any article, story, or `.txt` file, or open **Vocabulary** to filter your deck and export to Anki TSV, CSV, or JSON backup.

## Optional AI Reading Coach (Nimi Runtime)

Open **AI Reading Coach** in the top bar whenever you want on-demand AI assistance through your connected Nimi PC:

- **Context Gloss & Grammar (`coach` slot)** — Explains the selected word or phrase in the exact sentence and paragraph you are reading (natural translation, conjugation, root lemma, idioms) and lets you save the gloss straight to that term in one click.
- **Generate i+1 Graded Story (`coach` slot)** — Reads your active language's known and learning (status 1–3) vocabulary to write a comprehensible-input short story tailored to your level, ready to add directly to your library.
- **Sentence Read-Aloud (`speech` slot, optional)** — Synthesizes natural spoken audio for the active sentence or passage when a speech model is configured in Nimi Center.

If Nimi is not connected or a model slot is not configured yet, clicking an AI action opens Nimi Center to guide setup while leaving all your local books and vocabulary untouched.

## Data & Privacy

- All books, reading progress, and vocabulary terms are stored locally in your browser's `localStorage` on this device.
- Use **Vocabulary → Export JSON Backup** or **Export Anki TSV / CSV** at any time to back up or transfer your library.
- Only the selected word, surrounding context sentence/paragraph, or vocabulary list you explicitly send to **AI Reading Coach** is transmitted to your configured Nimi Runtime model.

## Limitations

- This standalone desktop and web reader runs entirely client-side without requiring Python, Flask, or SQLite; built-in tokenization covers space-delimited languages and Japanese (`Intl.Segmenter` with fallback segmentation) rather than server-side MeCab/Natto plugins.
- External dictionary lookup buttons open public web dictionaries in a new tab when you are online.

## Help & Upstream Project

- LUTE v3 Nimi adaptation & issue tracker: https://github.com/nimiplatform/lute-v3/issues
- Upstream LUTE v3 project (MIT): https://github.com/LuteOrg/lute-v3
- LUTE v3 manual: https://luteorg.github.io/lute-manual/
