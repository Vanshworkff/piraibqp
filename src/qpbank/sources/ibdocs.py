"""Fetcher for the IB document mirrors (default dl.pirateib.sh / dl.ibdocs.re).

Two catalogue layouts are understood:

* the ibdocs-style ``/past-papers-by-subject/<subject>`` pages with
  ``/documents/<slug>`` links (the original layout); and
* the pirateib directory listing, where subjects are folders under
  ``IB PAST PAPERS - SUBJECT`` and papers are direct ``.pdf`` links.

Plain HTTP reads the listing pages. If Cloudflare answers with a challenge,
`qpbank.sources.solver.Fetcher` asks a local FlareSolverr for a clearance
cookie and replays it with a browser-like TLS fingerprint. The browser is only
used for the challenge; PDFs are downloaded directly and cached.
Optional dependency: ``pip install -e ".[fetch]"``.
"""
from __future__ import annotations

import base64
import binascii
import hashlib
import html as _html
import json
import os
import re
import time
import urllib.parse
from dataclasses import dataclass
from pathlib import Path

from .solver import FetchError, Fetcher, SolverUnavailable

# Default is the pirateib.sh server; override with QPBANK_SOURCE_BASE (e.g. https://dl.ibdocs.re).
BASE = os.getenv("QPBANK_SOURCE_BASE", "https://dl.pirateib.sh").rstrip("/")
UA = "qpbank/0.2 (personal tool)"
_LINK = re.compile(r'<a[^>]+href="(/documents/([^"]+))"[^>]*>(.*?)</a>', re.S)
_TITLE = re.compile(
    r"^(?P<subject>.+?) paper (?P<paper>\d[A-Za-z]?)(?: (?P<tz>TZ\d))?"
    r"(?: \[(?P<lang1>[A-Za-z]+)\])?(?: (?P<level>HL|SL))?"
    r"(?P<ms> markscheme)?(?: (?P<lang2>[A-Z][a-z]+))?\s*"
    r"(?P<session>(?:May|November) \d{4})?$")


@dataclass
class Doc:
    slug: str
    title: str
    session: str | None = None
    url: str | None = None


def parse_listing(page_html: str) -> list[Doc]:
    out = []
    for href, slug, inner in _LINK.findall(page_html):
        text = _html.unescape(re.sub(r"<[^>]+>", "", inner)).strip()
        m = re.search(r"(?:May|November) \d{4}$", text)
        session = m.group(0) if m else None
        title = text[: -len(session)].strip() if session else text
        out.append(Doc(slug, title, session))
    return out


def parse_title(title: str, session: str | None = None) -> dict:
    """Deterministic metadata from a listing title; unknown parts stay None (fix by hand)."""
    m = _TITLE.match(f"{title} {session}".strip() if session else title)
    if not m:
        return {"title": title, "session": session}
    d = m.groupdict()
    return {"title": title, "subject": d["subject"], "paper": d["paper"], "tz": d["tz"],
            "level": d["level"], "kind": "markscheme" if d["ms"] else "paper",
            "language": d["lang1"] or d["lang2"] or "English", "session": d["session"] or session}


# --- directory-listing layout (pirateib) ---------------------------------------

_INDEX_DATA = re.compile(
    r'<template[^>]*\bid="index-data"[^>]*>(.*?)</template>', re.S | re.I)
_HREF = re.compile(r'href="([^"]+)"', re.I)
_CONTENT_URL = re.compile(r'"contentUrl"\s*:\s*"([^"]+)"', re.I)
_PDF_ANCHOR = re.compile(r'<a[^>]+href="([^"]+\.pdf(?:\?[^"]*)?)"', re.I)
_PDF_ANY = re.compile(r'https?://[^"\'\s<>]+\.pdf(?:\?[^"\'\s<>]*)?', re.I)
_SESSION = re.compile(
    r"(?P<year>(?:19|20)\d{2})\s+(?P<month>May|November)\s+Examination\s+Session", re.I)


def _norm(value: str) -> str:
    return re.sub(r"[\s_\-]+", " ", value).strip().lower()


def _folder_url(page_url: str, name: str) -> str:
    base = page_url if page_url.endswith("/") else page_url + "/"
    return urllib.parse.urljoin(base, urllib.parse.quote(name, safe="") + "/")


def _index_entries(page_html: str) -> list[dict] | None:
    """Entries from the site's base64 `index-data` template, if present."""
    match = _INDEX_DATA.search(page_html)
    if not match:
        return None
    raw = _html.unescape(match.group(1)).strip()
    if not raw:
        return None
    try:
        data = json.loads(base64.b64decode(raw))
    except (binascii.Error, ValueError, json.JSONDecodeError):
        return None
    paths = data.get("paths") if isinstance(data, dict) else None
    if not isinstance(paths, list):
        return None
    return [item for item in paths if isinstance(item, dict) and item.get("name")]


def _entry_url(page_url: str, entry: dict) -> str:
    return _folder_url(page_url, str(entry["name"])) if entry.get("path_type") in (
        "Dir", "SymlinkDir") else urllib.parse.urljoin(
        page_url if page_url.endswith("/") else page_url + "/",
        urllib.parse.quote(str(entry["name"]), safe=""))


def _dedupe(pairs: list[tuple[str, str]]) -> list[tuple[str, str]]:
    seen: set[str] = set()
    out = []
    for name, url in pairs:
        if url in seen:
            continue
        seen.add(url)
        out.append((name, url))
    return out


def _child_dirs(page_html: str, page_url: str) -> list[tuple[str, str]]:
    entries = _index_entries(page_html)
    if entries is not None:
        return _dedupe([(str(e["name"]), _entry_url(page_url, e)) for e in entries
                        if e.get("path_type") in ("Dir", "SymlinkDir")])

    # Rendered-HTML fallback: follow only same-host directory links below this page.
    base = page_url if page_url.endswith("/") else page_url + "/"
    base_parts = urllib.parse.urlsplit(base)
    out = []
    for href in _HREF.findall(page_html):
        href = _html.unescape(href)
        if not href or href.startswith(("#", "?", "//")):
            continue
        url = urllib.parse.urljoin(base, href)
        parts = urllib.parse.urlsplit(url)
        if parts.scheme not in ("http", "https") or parts.netloc != base_parts.netloc:
            continue
        if not parts.path.startswith(base_parts.path):
            continue
        rel = parts.path[len(base_parts.path):]
        if not rel or (not rel.endswith("/") and "." in rel.rsplit("/", 1)[-1]):
            continue
        if not rel.endswith("/"):
            continue
        name = urllib.parse.unquote(rel.rstrip("/").rsplit("/", 1)[-1])
        out.append((name, url))
    return _dedupe(out)


def _pdf_links(page_html: str, page_url: str) -> list[tuple[str, str]]:
    entries = _index_entries(page_html)
    out: list[tuple[str, str]] = []
    if entries is not None:
        for entry in entries:
            name = str(entry["name"])
            if entry.get("path_type") in ("File", "SymlinkFile") and name.lower().endswith(".pdf"):
                out.append((name, _entry_url(page_url, entry)))
        return _dedupe(out)

    for href in _HREF.findall(page_html):
        url = urllib.parse.urljoin(page_url, _html.unescape(href))
        path = urllib.parse.unquote(urllib.parse.urlsplit(url).path)
        if path.lower().endswith(".pdf"):
            out.append((Path(path).name, url))
    return _dedupe(out)


def _name_to_title(name: str) -> str:
    title = urllib.parse.unquote(Path(urllib.parse.urlsplit(name).path).name or name)
    if title.lower().endswith(".pdf"):
        title = title[:-4]
    return re.sub(r"\s+", " ", title.replace("_", " ")).strip()


def _session_from_url(url: str) -> str | None:
    path = urllib.parse.unquote(urllib.parse.urlsplit(url).path)
    match = _SESSION.search(path)
    if not match:
        return None
    return f"{match.group('month').capitalize()} {match.group('year')}"


def _session_key(doc: Doc) -> tuple[int, int]:
    match = re.match(r"(May|November)\s+(\d{4})", doc.session or "", re.I)
    if not match:
        return (0, 0)
    month = 5 if match.group(1).lower() == "may" else 11
    return (int(match.group(2)), month)


def parse_dir_listing(page_html: str, page_url: str, session: str | None = None) -> list[Doc]:
    """Direct .pdf links from a rendered page or a raw pirateib index page."""
    if session is None:
        session = _session_from_url(page_url)
    return [Doc(slug=url, title=_name_to_title(name), session=session, url=url)
            for name, url in _pdf_links(page_html, page_url)]


def extract_pdf_url(page_html: str, page_url: str) -> str | None:
    """Find the PDF URL on a document page (JSON-LD contentUrl or a direct link)."""
    for pattern in (_CONTENT_URL, _PDF_ANCHOR, _PDF_ANY):
        match = pattern.search(page_html)
        if not match:
            continue
        raw = _html.unescape(match.group(1)).replace("\\/", "/")
        return raw if raw.startswith(("http://", "https://")) else urllib.parse.urljoin(
            page_url, raw)
    return None


# --- subject discovery ----------------------------------------------------------

_SUBJECT_ROOT = "IB PAST PAPERS - SUBJECT/"


def _find_subject_dirs(subject_slug: str, fetcher: Fetcher) -> list[str]:
    """Find pirateib subject folders (e.g. Biology_HL) for a slug like ``biology``."""
    root_url = urllib.parse.urljoin(BASE + "/", urllib.parse.quote(_SUBJECT_ROOT))
    page = fetcher.get(root_url)
    if page.status != 200:
        return []

    want = _norm(subject_slug.strip("/"))
    matches: list[str] = []
    for _, group_url in _child_dirs(page.html, page.url):
        try:
            group = fetcher.get(group_url)
        except SolverUnavailable:
            raise
        except FetchError:
            continue
        if group.status != 200:
            continue
        for name, url in _child_dirs(group.html, group.url):
            normalized = _norm(name)
            if normalized == want or normalized.startswith(want + " "):
                matches.append(url)
    return list(dict.fromkeys(matches))


def _crawl_subject(subject_url: str, fetcher: Fetcher, max_depth: int = 2) -> list[Doc]:
    docs: list[Doc] = []
    seen: set[str] = {subject_url}
    queue: list[tuple[str, int]] = [(subject_url, 0)]
    while queue:
        url, depth = queue.pop(0)
        try:
            page = fetcher.get(url)
        except SolverUnavailable:
            raise
        except FetchError:
            continue
        if page.status != 200:
            continue
        session = _session_from_url(page.url)
        for name, pdf_url in _pdf_links(page.html, page.url):
            if pdf_url in seen:
                continue
            seen.add(pdf_url)
            docs.append(Doc(slug=pdf_url, title=_name_to_title(name), session=session,
                            url=pdf_url))
        if depth < max_depth:
            for _, child in _child_dirs(page.html, page.url):
                if child not in seen:
                    seen.add(child)
                    queue.append((child, depth + 1))
        time.sleep(0.08)   # keep directory crawls polite
    return docs


def list_subject(subject_slug: str, fetcher: Fetcher | None = None) -> list[Doc]:
    """List papers for a subject, handling both ibdocs and pirateib layouts."""
    owns = fetcher is None
    fetcher = fetcher or Fetcher()
    try:
        old_url = f"{BASE}/past-papers-by-subject/{urllib.parse.quote(subject_slug.strip('/'))}"
        try:
            page = fetcher.get(old_url)
        except SolverUnavailable:
            raise
        except FetchError:
            page = None
        if page is not None and page.status == 200:
            docs = parse_listing(page.html)
            if docs:
                return docs
            docs = parse_dir_listing(page.html, page.url)
            if docs:
                return docs

        # pirateib: subject folders are under IB PAST PAPERS - SUBJECT/Groups.
        docs = []
        for subject_url in _find_subject_dirs(subject_slug, fetcher):
            docs.extend(_crawl_subject(subject_url, fetcher))
        if docs:
            docs.sort(key=_session_key, reverse=True)   # newest session first
            return docs

        status = page.status if page is not None else "request failed"
        raise FetchError(
            f"No papers found for {subject_slug!r} at {BASE} (first request: {status})."
        )
    finally:
        if owns:
            fetcher.close()


def _filename(url: str) -> str:
    name = urllib.parse.unquote(Path(urllib.parse.urlsplit(url).path).name)
    return name.replace(" ", "_") or "paper.pdf"


def fetch_docs(items: list[str | Doc], dest_dir: Path, delay: float = 2.0,
               fetcher: Fetcher | None = None) -> list[Path]:
    """Download PDFs for Doc objects, direct URLs, or legacy /documents/ slugs.

    Files are stored as <sha256[:12]>_<original name>; an identical file already
    cached (same hash) is not written twice.
    """
    owns = fetcher is None
    fetcher = fetcher or Fetcher()
    dest_dir = Path(dest_dir)
    dest_dir.mkdir(parents=True, exist_ok=True)
    saved: list[Path] = []
    try:
        for item in items:
            if isinstance(item, Doc):
                slug, direct = item.slug, item.url
            else:
                slug = str(item)
                direct = slug if slug.startswith(("http://", "https://")) else None

            if direct:
                pdf_url = direct
            else:
                page_url = f"{BASE}/documents/{urllib.parse.quote(slug.strip('/'))}"
                page = fetcher.get(page_url)
                if page.status != 200:
                    raise FetchError(f"{page_url}: HTTP {page.status}")
                pdf_url = extract_pdf_url(page.html, page.url)
                if not pdf_url:
                    raise FetchError(f"No PDF link found on {page_url}")

            body = fetcher.download(pdf_url)
            if not body.startswith(b"%PDF"):
                raise FetchError(f"{pdf_url}: response is not a PDF")
            name = _filename(pdf_url)
            sha = hashlib.sha256(body).hexdigest()
            existing = list(dest_dir.glob(f"{sha[:12]}_*.pdf"))
            if existing:
                saved.append(existing[0])
            else:
                out = dest_dir / f"{sha[:12]}_{name}"
                out.write_bytes(body)
                saved.append(out)
            time.sleep(delay)
    finally:
        if owns:
            fetcher.close()
    return saved
