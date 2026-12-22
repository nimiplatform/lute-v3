"""
Nimi Electron host launcher for real upstream LUTE v3 (Flask + SQLAlchemy + SQLite + Waitress).

Starts upstream lute.app_factory.create_app() and data_initialization() against an isolated
Nimi userData config.yml, gates all requests with a per-launch host key, exposes live SQLite
vocabulary & reading context endpoints under /_nimi_api/*, and injects the on-demand Nimi
Reading Tutor overlay on top-level HTML pages without modifying upstream Lute source files.
"""

from __future__ import annotations

import argparse
import hmac
import logging
import os
import re
import signal
import sqlite3
import sys
import threading
from typing import Any

from flask import jsonify, request
from sqlalchemy import desc
from waitress import serve

import lute
from lute.app_factory import create_app, data_initialization
from lute.db import db
from lute.models.book import Book, Text
from lute.models.language import Language
from lute.models.repositories import UserSettingRepository
from lute.models.term import Status, Term
from lute.term.model import Repository as TermBusinessRepository

logging.getLogger("waitress.queue").setLevel(logging.ERROR)
logging.getLogger("natto").setLevel(logging.CRITICAL)

ZWS = "\u200b"

LANGUAGE_CODE_MAP: dict[str, str] = {
    "afrikaans": "af",
    "albanian": "sq",
    "amharic": "am",
    "arabic": "ar",
    "armenian": "hy",
    "azerbaijani": "az",
    "basque": "eu",
    "belarusian": "be",
    "bengali": "bn",
    "bosnian": "bs",
    "breton": "br",
    "bulgarian": "bg",
    "catalan": "ca",
    "cebuano": "ceb",
    "chinese": "zh",
    "classical chinese": "zh",
    "croatian": "hr",
    "czech": "cs",
    "danish": "da",
    "dutch": "nl",
    "english": "en",
    "esperanto": "eo",
    "estonian": "et",
    "farsi": "fa",
    "finnish": "fi",
    "french": "fr",
    "galician": "gl",
    "georgian": "ka",
    "german": "de",
    "greek": "el",
    "hebrew": "he",
    "hindi": "hi",
    "hungarian": "hu",
    "icelandic": "is",
    "indonesian": "id",
    "italian": "it",
    "japanese": "ja",
    "kazakh": "kk",
    "khmer": "km",
    "korean": "ko",
    "latin": "la",
    "latvian": "lv",
    "lithuanian": "lt",
    "macedonian": "mk",
    "mandarin": "zh",
    "mandarin chinese": "zh",
    "nahuatl": "nah",
    "navajo": "nv",
    "norwegian": "no",
    "persian": "fa",
    "polish": "pl",
    "portuguese": "pt",
    "punjabi": "pa",
    "romanian": "ro",
    "russian": "ru",
    "sanskrit": "sa",
    "serbian": "sr",
    "slovak": "sk",
    "slovene": "sl",
    "slovenian": "sl",
    "spanish": "es",
    "swahili": "sw",
    "swedish": "sv",
    "thai": "th",
    "tibetan": "bo",
    "turkish": "tr",
    "ukrainian": "uk",
    "vietnamese": "vi",
}

SKIP_OVERLAY_PREFIXES = (
    "/_nimi_api/",
    "/read/termform/",
    "/read/edit_term/",
    "/read/term_bulk_edit_form",
    "/read/start_reading/",
    "/read/refresh_page/",
    "/read/termpopup/",
    "/read/empty",
    "/read/flashcopied",
    "/term/sentences/",
)


def _log(msg: Any) -> None:
    if isinstance(msg, (list, tuple)):
        text = "\n".join(str(line) for line in msg)
    else:
        text = str(msg)
    sys.stderr.write(f"[lute-server] {text}\n")
    sys.stderr.flush()


def clean_term_text(value: str | None) -> str:
    if not value:
        return ""
    return value.replace(ZWS, "").strip()


def canonical_language_id(language: Language) -> str:
    raw_name = (language.name or "").strip().lower()
    if raw_name in LANGUAGE_CODE_MAP:
        return LANGUAGE_CODE_MAP[raw_name]
    slug = re.sub(r"[^a-z0-9]+", "-", raw_name).strip("-")[:16]
    return slug or str(language.id)


def match_language(languages: list[Language], requested: str | None) -> Language | None:
    if not requested:
        return None
    needle = requested.strip().lower()
    if not needle:
        return None
    for lang in languages:
        if str(lang.id) == needle:
            return lang
    for lang in languages:
        if canonical_language_id(lang).lower() == needle:
            return lang
    for lang in languages:
        if (lang.name or "").strip().lower() == needle:
            return lang
    return None


def resolve_target_language(
    languages: list[Language],
    requested_language_id: str | None,
    include_known: bool,
) -> Language | None:
    if requested_language_id is not None and requested_language_id.strip() != "":
        return match_language(languages, requested_language_id)

    if not languages:
        return None

    # 1. Honor explicit current_language_id setting in Lute when set (> 0).
    us_repo = UserSettingRepository(db.session)
    try:
        current_lang_id = int(us_repo.get_value("current_language_id") or 0)
    except (TypeError, ValueError):
        current_lang_id = 0
    if current_lang_id > 0:
        for lang in languages:
            if lang.id == current_lang_id:
                return lang

    # 2. When current_language_id is 0 ("all languages"), prefer the language of the
    #    most recently added/updated learning term in SQLite.
    allowed_statuses = [1, 2, 3, 4, 5, Status.WELLKNOWN] if include_known else [1, 2, 3, 4]
    latest_term = (
        db.session.query(Term)
        .filter(Term.status.in_(allowed_statuses))
        .order_by(desc(Term.id))
        .first()
    )
    if latest_term is not None and latest_term.language is not None:
        return latest_term.language

    # 3. Otherwise prefer the language of the most recently created non-archived book.
    latest_book = (
        db.session.query(Book)
        .filter(Book.archived == False)  # noqa: E712
        .order_by(desc(Book.id))
        .first()
    )
    if latest_book is not None and latest_book.language is not None:
        return latest_book.language

    return languages[0]


def resolve_active_book(language_id: int) -> Book | None:
    # Prefer the most recently started/read non-archived book in this language.
    recent_text = (
        db.session.query(Text)
        .join(Book, Text.bk_id == Book.id)
        .filter(Book.language_id == language_id, Book.archived == False)  # noqa: E712
        .filter((Text.start_date.isnot(None)) | (Text._read_date.isnot(None)))
        .order_by(desc(Text.start_date), desc(Text._read_date), desc(Book.id))
        .first()
    )
    if recent_text is not None and recent_text.book is not None:
        return recent_text.book

    return (
        db.session.query(Book)
        .filter(Book.language_id == language_id, Book.archived == False)  # noqa: E712
        .order_by(desc(Book.id))
        .first()
    )


def map_export_status(raw_status: int) -> int:
    if raw_status == Status.WELLKNOWN:
        return 5
    if raw_status < 1:
        return 1
    if raw_status > 5:
        return 5
    return int(raw_status)


def serialize_term_for_export(term: Term, lang_code: str, lang_name: str) -> dict[str, Any] | None:
    text = clean_term_text(term.text)
    if not text:
        return None
    status = map_export_status(int(term.status or 1))
    translation = (term.translation or "").strip() or f"LUTE status {status}"
    pronunciation = (term.romanization or "").strip()
    tags = sorted([tt.text.strip() for tt in term.term_tags if tt.text and tt.text.strip()])
    parents = [clean_term_text(p.text) for p in term.parents if clean_term_text(p.text)]
    notes = f"Parent: {', '.join(parents)}" if parents else ""
    return {
        "id": str(term.id),
        "text": text,
        "translation": translation,
        "pronunciation": pronunciation,
        "languageId": lang_code,
        "languageName": lang_name,
        "status": status,
        "notes": notes,
        "tags": tags,
    }


def query_vocabulary_payload(
    requested_language_id: str | None = None,
    include_known: bool = False,
    limit: int = 50,
) -> dict[str, Any]:
    clamped_limit = max(1, min(200, int(limit)))
    languages = db.session.query(Language).order_by(Language.name).all()
    target_lang = resolve_target_language(languages, requested_language_id, include_known)

    if target_lang is None:
        fallback_id = (requested_language_id or "").strip() or "en"
        return {
            "languageId": fallback_id,
            "languageName": fallback_id,
            "activeBookTitle": "",
            "terms": [],
        }

    lang_code = canonical_language_id(target_lang)
    lang_name = (target_lang.name or lang_code).strip()
    active_book = resolve_active_book(target_lang.id)

    allowed_statuses = [1, 2, 3, 4, 5, Status.WELLKNOWN] if include_known else [1, 2, 3, 4]
    raw_terms = (
        db.session.query(Term)
        .filter(Term.language_id == target_lang.id, Term.status.in_(allowed_statuses))
        .order_by(Term.status.asc(), desc(Term.id))
        .limit(clamped_limit * 2)
        .all()
    )

    exported: list[dict[str, Any]] = []
    for row in raw_terms:
        item = serialize_term_for_export(row, lang_code, lang_name)
        if item is not None:
            exported.append(item)
            if len(exported) >= clamped_limit:
                break

    return {
        "languageId": lang_code,
        "languageName": lang_name,
        "activeBookTitle": (active_book.title or "").strip() if active_book is not None else "",
        "terms": exported,
    }


def start_stdin_watchdog() -> None:
    """Exit cleanly when the supervising Electron parent closes stdin or terminates."""

    def _watch() -> None:
        try:
            while True:
                chunk = sys.stdin.buffer.read(1)
                if not chunk:
                    break
        except Exception:
            pass
        os._exit(0)

    thread = threading.Thread(target=_watch, name="nimi-stdin-watchdog", daemon=True)
    thread.start()


def register_nimi_hooks(app: Any, host_key: str, inject_overlay: bool) -> None:
    @app.before_request
    def _enforce_host_key():
        provided = request.headers.get("X-Nimi-Host-Key", "")
        if not host_key or not hmac.compare_digest(host_key, provided):
            return ("Forbidden", 403, {"Content-Type": "text/plain; charset=utf-8"})
        return None

    @app.route("/_nimi_api/health", methods=["GET"])
    def _nimi_health():
        return jsonify(
            {
                "ok": True,
                "version": lute.__version__,
                "datapath": app.config["DATAPATH"],
                "database": app.config["DATABASE"],
                "python_version": f"{sys.version_info.major}.{sys.version_info.minor}.{sys.version_info.micro}",
                "sqlite_version": sqlite3.sqlite_version,
            }
        )

    @app.route("/_nimi_api/vocabulary", methods=["GET"])
    def _nimi_vocabulary():
        language_id = request.args.get("languageId")
        include_known_raw = (request.args.get("includeKnown") or "").strip().lower()
        include_known = include_known_raw in ("1", "true", "yes")
        limit_raw = request.args.get("limit", "50")
        try:
            limit = int(limit_raw)
        except ValueError:
            return jsonify({"error": "Invalid limit parameter"}), 400
        payload = query_vocabulary_payload(
            requested_language_id=language_id,
            include_known=include_known,
            limit=limit,
        )
        return jsonify(payload)

    @app.route("/_nimi_api/context", methods=["GET"])
    def _nimi_context():
        book_id_raw = request.args.get("bookId")
        page_num_raw = request.args.get("pageNum")
        term_text_raw = (request.args.get("termText") or "").strip()
        lang_param = request.args.get("languageId")

        languages = db.session.query(Language).order_by(Language.name).all()
        book: Book | None = None
        if book_id_raw:
            try:
                book = db.session.get(Book, int(book_id_raw))
            except ValueError:
                book = None

        target_lang: Language | None = None
        if book is not None and book.language is not None:
            target_lang = book.language
        else:
            target_lang = resolve_target_language(languages, lang_param, include_known=False)
            if target_lang is not None:
                book = resolve_active_book(target_lang.id)

        page_num = 1
        page_text = ""
        if book is not None and book.page_count > 0:
            if page_num_raw:
                try:
                    page_num = book.page_in_range(int(page_num_raw))
                except ValueError:
                    page_num = 1
            elif book.current_tx_id:
                current_tx = db.session.get(Text, book.current_tx_id)
                if current_tx is not None and current_tx.order:
                    page_num = book.page_in_range(current_tx.order)
            text_obj = book.text_at_page(page_num)
            if text_obj is not None and text_obj.text:
                page_text = text_obj.text[:4000]

        existing_term_payload = None
        learning_terms: list[dict[str, Any]] = []
        if target_lang is not None:
            lang_code = canonical_language_id(target_lang)
            lang_name = (target_lang.name or lang_code).strip()
            vocab = query_vocabulary_payload(
                requested_language_id=str(target_lang.id),
                include_known=False,
                limit=25,
            )
            learning_terms = vocab["terms"]
            if term_text_raw:
                repo = TermBusinessRepository(db.session)
                found = repo.find(target_lang.id, term_text_raw)
                if found is not None:
                    existing_term_payload = {
                        "id": str(found.id or ""),
                        "text": clean_term_text(found.text),
                        "translation": (found.translation or "").strip(),
                        "pronunciation": (found.romanization or "").strip(),
                        "status": int(found.status or 0),
                        "parents": [clean_term_text(p) for p in (found.parents or []) if clean_term_text(p)],
                        "tags": list(found.term_tags or []),
                    }

        return jsonify(
            {
                "version": lute.__version__,
                "languages": [
                    {
                        "id": lang.id,
                        "code": canonical_language_id(lang),
                        "name": lang.name,
                        "rightToLeft": bool(lang.right_to_left),
                        "showRomanization": bool(lang.show_romanization),
                    }
                    for lang in languages
                ],
                "activeLanguage": (
                    {
                        "id": target_lang.id,
                        "code": canonical_language_id(target_lang),
                        "name": target_lang.name,
                        "rightToLeft": bool(target_lang.right_to_left),
                        "showRomanization": bool(target_lang.show_romanization),
                    }
                    if target_lang is not None
                    else None
                ),
                "activeBook": (
                    {
                        "id": book.id,
                        "title": book.title,
                        "pageNum": page_num,
                        "pageCount": book.page_count,
                        "pageText": page_text,
                    }
                    if book is not None
                    else None
                ),
                "existingTerm": existing_term_payload,
                "learningTerms": learning_terms,
            }
        )

    @app.route("/_nimi_api/terms/save_gloss", methods=["POST"])
    def _nimi_save_gloss():
        body = request.get_json(silent=True)
        if not isinstance(body, dict):
            return jsonify({"error": "JSON object body required"}), 400

        raw_text = body.get("text")
        raw_translation = body.get("translation")
        raw_lang = body.get("languageId")
        if not isinstance(raw_text, str) or not raw_text.strip():
            return jsonify({"error": "Term text is required"}), 400
        if not isinstance(raw_translation, str) or not raw_translation.strip():
            return jsonify({"error": "Translation is required"}), 400

        languages = db.session.query(Language).order_by(Language.name).all()
        target_lang = match_language(languages, str(raw_lang) if raw_lang is not None else None)
        if target_lang is None:
            return jsonify({"error": "Target language not found"}), 404

        repo = TermBusinessRepository(db.session)
        term = repo.find_or_new(target_lang.id, raw_text.strip())
        term.translation = raw_translation.strip()[:500]

        pronunciation = body.get("pronunciation")
        if isinstance(pronunciation, str) and pronunciation.strip():
            term.romanization = pronunciation.strip()[:100]

        parent = body.get("parent")
        if isinstance(parent, str) and parent.strip():
            clean_parent = parent.strip()
            if clean_parent.lower() != clean_term_text(term.text).lower():
                existing_parents = list(term.parents or [])
                if clean_parent not in existing_parents:
                    existing_parents.append(clean_parent)
                term.parents = existing_parents

        status = body.get("status")
        if isinstance(status, int) and status in (1, 2, 3, 4, 5):
            term.status = status
        elif int(term.status or 0) == 0:
            term.status = 1

        saved_db_term = repo.add(term)
        repo.commit()

        lang_code = canonical_language_id(target_lang)
        lang_name = (target_lang.name or lang_code).strip()
        return jsonify(
            {
                "ok": True,
                "term": serialize_term_for_export(saved_db_term, lang_code, lang_name),
            }
        )

    if inject_overlay:
        overlay_snippet = (
            '\n<link rel="stylesheet" href="/_nimi/nimi-overlay.css">\n'
            '<script type="module" src="/_nimi/nimi-overlay.js"></script>\n'
        )
        body_close_re = re.compile(r"</body>", re.IGNORECASE)

        @app.after_request
        def _inject_nimi_overlay(response):
            if response.status_code != 200 or response.direct_passthrough:
                return response
            content_type = response.headers.get("Content-Type", "")
            if not content_type.lower().startswith("text/html"):
                return response
            req_path = request.path or ""
            if any(req_path.startswith(prefix) for prefix in SKIP_OVERLAY_PREFIXES):
                return response
            try:
                html = response.get_data(as_text=True)
            except Exception:
                return response
            if "/_nimi/nimi-overlay.js" in html:
                return response
            matches = list(body_close_re.finditer(html))
            if not matches:
                return response
            last = matches[-1]
            updated = html[: last.start()] + overlay_snippet + html[last.start() :]
            response.set_data(updated)
            response.headers.pop("Content-Length", None)
            return response


def main() -> None:
    parser = argparse.ArgumentParser(description="Managed LUTE v3 WSGI server for Nimi.")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=None)
    parser.add_argument("--config", default=None)
    args = parser.parse_args()

    if args.host not in ("127.0.0.1", "localhost", "::1"):
        _log(f"Refusing non-loopback bind host: {args.host}")
        sys.exit(2)

    config_path = (args.config or os.environ.get("LUTE_NIMI_CONFIG", "")).strip()
    if not config_path or not os.path.exists(config_path):
        _log(f"LUTE_NIMI_CONFIG file not found: {config_path}")
        sys.exit(2)

    if args.port is not None:
        port = args.port
    else:
        port_raw = os.environ.get("LUTE_NIMI_PORT", "").strip()
        if not port_raw:
            _log("LUTE_NIMI_PORT is required.")
            sys.exit(2)
        port = int(port_raw)

    host_key = os.environ.pop("LUTE_NIMI_HOST_KEY", "").strip()
    if not host_key:
        _log("LUTE_NIMI_HOST_KEY is required.")
        sys.exit(2)

    inject_overlay = os.environ.get("LUTE_NIMI_INJECT_OVERLAY", "1").strip() != "0"
    watch_stdin = os.environ.get("LUTE_WATCH_STDIN", "1").strip() != "0"

    def _handle_signal(_signum, _frame):
        os._exit(0)

    signal.signal(signal.SIGINT, _handle_signal)
    if hasattr(signal, "SIGTERM"):
        signal.signal(signal.SIGTERM, _handle_signal)

    if watch_stdin:
        start_stdin_watchdog()

    app = create_app(config_path, output_func=_log)
    with app.app_context():
        data_initialization(db.session, _log)
    register_nimi_hooks(app, host_key, inject_overlay)

    _log(f"Serving LUTE v{lute.__version__} on http://{args.host}:{port}")
    serve(app, host=args.host, port=port, threads=8)


if __name__ == "__main__":
    main()
