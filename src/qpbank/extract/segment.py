"""Find question boundaries in a paper PDF so questions can be cropped verbatim.

Heuristic: a question starts at a line whose first word is a bare integer ("1.", "12")
sitting in the left margin, and numbers increase by one. Each question runs until the
next one starts (or the page footer). Region = (page, y0, y1) in PDF points.
Tune per exam family; this is deliberately simple and covered by tests.
"""
from __future__ import annotations

import re
from dataclasses import dataclass

import pymupdf

NUM = re.compile(r"^(\d{1,2})\.?$")


@dataclass
class Region:
    label: str
    page: int          # 0-based
    y0: float
    y1: float


def find_questions(doc: "pymupdf.Document", margin_frac: float = 0.18) -> list[Region]:
    starts: list[tuple[int, int, float]] = []   # (qnum, page, y)
    expected = 1
    for pno, page in enumerate(doc):
        w = page.rect.width
        for x0, y0, x1, y1, text, *_ in page.get_text("words"):
            m = NUM.match(text)
            if m and x0 < w * margin_frac and int(m.group(1)) == expected:
                starts.append((expected, pno, y0))
                expected += 1
    regions: list[Region] = []
    for i, (q, pno, y) in enumerate(starts):
        top = y - 4
        if i + 1 < len(starts):
            nq, npno, ny = starts[i + 1]
            if npno == pno:
                regions.append(Region(str(q), pno, top, ny - 4))
                continue
        regions.append(Region(str(q), pno, top, doc[pno].rect.height - 40))
    return regions
