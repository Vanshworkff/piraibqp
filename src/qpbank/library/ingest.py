from pathlib import Path

import pymupdf

from ..config import data_dir
from ..extract.segment import find_questions
from ..sources.local import is_markscheme, scan
from .db import connect


def ingest_folder(folder: str) -> tuple[int, int]:
    con = connect(data_dir() / "bank.db")
    n_p = n_q = 0
    for pf in scan(folder):
        kind = "markscheme" if is_markscheme(pf.name) else "paper"
        doc = pymupdf.open(pf.path)
        cur = con.execute(
            "INSERT OR IGNORE INTO papers(path,kind,pages) VALUES(?,?,?)",
            (str(Path(pf.path).resolve()), kind, doc.page_count))
        if cur.rowcount == 0:
            continue
        n_p += 1
        if kind == "paper":
            for r in find_questions(doc):
                con.execute(
                    "INSERT INTO questions(paper_id,label,page_first,page_last,y0,y1) VALUES(?,?,?,?,?,?)",
                    (cur.lastrowid, r.label, r.page, r.page, r.y0, r.y1))
                n_q += 1
    con.commit()
    return n_p, n_q
