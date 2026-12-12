import base64
import json

from qpbank.sources.ibdocs import (
    Doc,
    extract_pdf_url,
    parse_dir_listing,
    parse_title,
    _child_dirs,
)
from qpbank.sources.solver import HttpResult, _is_challenge


def index_page(paths) -> str:
    payload = base64.b64encode(json.dumps({"paths": paths}).encode()).decode()
    return f'<html><template id="index-data">{payload}</template></html>'


def test_pirateib_directory_listing():
    page = index_page([
        {"path_type": "File", "name": "Biology_paper_2__TZ1_HL_markscheme.pdf", "size": 1},
        {"path_type": "File", "name": "Biology_paper_2__[German]_HL.pdf", "size": 1},
        {"path_type": "Dir", "name": "2024 May Examination Session"},
    ])
    url = ("https://dl.pirateib.sh/IB%20PAST%20PAPERS%20-%20SUBJECT/Group%204%20-%20"
           "Sciences/Biology_HL/2022%20November%20Examination%20Session/")
    docs = parse_dir_listing(page, url)
    assert [d.title for d in docs] == [
        "Biology paper 2 TZ1 HL markscheme",
        "Biology paper 2 [German] HL",
    ]
    assert all(d.session == "November 2022" for d in docs)
    assert docs[0].url and docs[0].url.endswith(
        "/2022%20November%20Examination%20Session/Biology_paper_2__TZ1_HL_markscheme.pdf")

    dirs = _child_dirs(page, url)
    assert dirs == [("2024 May Examination Session",
                     "https://dl.pirateib.sh/IB%20PAST%20PAPERS%20-%20SUBJECT/Group%204%20-%20"
                     "Sciences/Biology_HL/2022%20November%20Examination%20Session/"
                     "2024%20May%20Examination%20Session/")]


def test_new_title_metadata():
    meta = parse_title("Biology paper 2 TZ1 HL markscheme", "November 2022")
    assert (meta["subject"], meta["paper"], meta["tz"], meta["level"], meta["kind"],
            meta["session"]) == ("Biology", "2", "TZ1", "HL", "markscheme", "November 2022")


def test_extract_pdf_url():
    json_ld = ('<script type="application/ld+json">'
               '{"contentUrl":"https://ibdocs.re/p/IB%20PAST%20PAPERS/Biology.pdf"}'
               '</script>')
    assert extract_pdf_url(json_ld, "https://dl.ibdocs.re/documents/x") == \
        "https://ibdocs.re/p/IB%20PAST%20PAPERS/Biology.pdf"
    anchor = '<a href="/p/Biology.pdf">download</a>'
    assert extract_pdf_url(anchor, "https://dl.ibdocs.re/documents/x") == \
        "https://dl.ibdocs.re/p/Biology.pdf"


def test_challenge_detection():
    challenge = HttpResult(403, {"cf-mitigated": "challenge"},
                           b"Just a moment...", "Just a moment...")
    assert _is_challenge(challenge)
    soft_challenge = HttpResult(200, {"content-type": "text/html"},
                                b"<title>Just a moment...</title>",
                                "<title>Just a moment...</title>")
    assert _is_challenge(soft_challenge)
    normal = HttpResult(200, {"content-type": "text/html"}, b"<h1>Biology</h1>",
                        "<h1>Biology</h1>")
    assert not _is_challenge(normal)
    assert isinstance(Doc("slug", "title"), Doc)
