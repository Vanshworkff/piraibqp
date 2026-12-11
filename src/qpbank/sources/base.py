"""Where paper PDFs come from. Sources only fetch files; they never alter content."""
from __future__ import annotations

import urllib.request
from dataclasses import dataclass
from pathlib import Path


@dataclass
class PaperFile:
    name: str      # file name, e.g. as downloaded
    path: Path     # local path after fetch


def fetch_with_fallback(rel_path: str, mirrors: list[str], dest: Path, timeout: int = 30) -> Path:
    """Try each base URL in order and keep the first that returns the file.

    `mirrors` is user configuration (config.toml); no site is hard-coded here.
    """
    last: Exception | None = None
    for base in mirrors:
        url = base.rstrip("/") + "/" + rel_path.lstrip("/")
        try:
            with urllib.request.urlopen(url, timeout=timeout) as r:
                data = r.read()
            if not data.startswith(b"%PDF"):
                raise ValueError("not a PDF")
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(data)
            return dest
        except Exception as exc:  # try next mirror
            last = exc
    raise RuntimeError(f"All mirrors failed for {rel_path}: {last}")
