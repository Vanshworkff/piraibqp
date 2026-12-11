import pymupdf

from qpbank.compose.builder import Item, build
from qpbank.extract.segment import find_questions


def make_paper(path):
    doc = pymupdf.open()
    page = doc.new_page()
    for i, y in enumerate((80, 300, 520), start=1):
        page.insert_text((50, y), f"{i}.", fontsize=11)
        page.insert_text((80, y), f"Question body number {i}", fontsize=11)
    doc.save(path)


def test_segment_and_build(tmp_path):
    src = tmp_path / "p.pdf"
    make_paper(src)
    regions = find_questions(pymupdf.open(src))
    assert [r.label for r in regions] == ["1", "2", "3"]
    items = [Item(str(src), r.page, r.y0, r.y1) for r in regions[:2]]
    out = build(items, str(tmp_path / "o.pdf"))
    text = pymupdf.open(out)[0].get_text()
    assert "Question body number 1" in text and "Question body number 2" in text
    assert "number 3" not in text
