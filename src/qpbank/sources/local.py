"""Local folder source: drop paper + markscheme PDFs in a folder and ingest."""
from pathlib import Path

from .base import PaperFile


def scan(folder: str | Path) -> list[PaperFile]:
    return [PaperFile(p.name, p) for p in sorted(Path(folder).rglob("*.pdf"))]


def is_markscheme(name: str) -> bool:
    n = name.lower()
    return "markscheme" in n or "mark_scheme" in n or "mark scheme" in n or n.endswith("_ms.pdf") or "_ms_" in n
