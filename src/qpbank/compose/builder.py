"""Compose a practice paper by stamping verbatim vector regions of source pages.

No LaTeX, no LLM: question content is copied exactly from the source PDFs
(show_pdf_page with a clip rect), followed by blank writing space. Markschemes
are built the same way into a separate answer-key PDF.
"""
from __future__ import annotations

from dataclasses import dataclass

import pymupdf

PAGE_W, PAGE_H, MARGIN = 595, 842, 40


@dataclass
class Item:
    src_path: str
    page: int
    y0: float
    y1: float
    space_pt: float = 120     # blank answer space after the question


def _line_box(page, y, h):
    r = pymupdf.Rect(MARGIN, y, PAGE_W - MARGIN, y + h)
    page.draw_rect(r, color=(0.6, 0.6, 0.6), width=0.5, dashes="[2 3] 0")


def build(items: list[Item], out_path: str, answer_space: bool = True) -> str:
    out = pymupdf.open()
    page = out.new_page(width=PAGE_W, height=PAGE_H)
    y = MARGIN
    cache: dict[str, pymupdf.Document] = {}
    for it in items:
        src = cache.setdefault(it.src_path, pymupdf.open(it.src_path))
        sp = src[it.page]
        h = it.y1 - it.y0
        space = it.space_pt if answer_space else 0
        if y + h + space > PAGE_H - MARGIN and y > MARGIN:
            page = out.new_page(width=PAGE_W, height=PAGE_H)
            y = MARGIN
        clip = pymupdf.Rect(0, it.y0, sp.rect.width, it.y1)
        target = pymupdf.Rect(MARGIN, y, PAGE_W - MARGIN, y + h * (PAGE_W - 2 * MARGIN) / sp.rect.width)
        page.show_pdf_page(target, src, it.page, clip=clip)
        y = target.y1
        if space:
            _line_box(page, y + 4, space)
            y += space + 12
    out.save(out_path)
    return out_path
