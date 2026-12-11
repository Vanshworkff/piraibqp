# Design

## Extraction
- Segment: `extract/segment.py` finds question starts (bare integer in left margin, sequential) and cuts at the next start. Needs per-family tuning for IB: sub-parts (a)(b), multi-page questions, section headers, "Turn over" footers. Multi-page questions need a list of regions per question (schema currently single-page; widen to a regions table).
- Marks: parse "[N]" at right margin with word boxes; sum for the question.
- Markschemes: same numbering approach on the MS PDF (tables). Match by (subject, session, paper, question label). Store as `ms_regions`.
- Topics: IB markschemes do not carry syllabus topics. Options: (1) manual tags in TUI, (2) a keyword-to-topic map per subject maintained by you (deterministic, no AI generation), (3) optional local classifier that only *labels* questions, never rewrites them. Start with 1+2.
- Scanned PDFs need OCR; assume digital for now.

## Packaging (everything bundled)
PyInstaller one-file per OS bundles Python, PyMuPDF, Textual. No TeX, no API keys, no network needed at run time. Build on each OS (macOS arm64/x64, Windows, Linux).

## Roadmap
1. Real IB sample set -> tune segmenter -> measure % questions cut correctly.
2. Markscheme regions + answer-key PDF.
3. TUI: filter (subject/topic/year/marks), pick, reorder, build, history.
4. Packaging with PyInstaller.
5. GUI (see GUI.md).
