# qpbank (formerly exam2pdf / QP_Resolver)

Personal tool: build practice papers from **verbatim** questions (no AI-written or AI-edited content) with their markschemes, filterable by topic.

## Core idea
Questions are never retyped. A question is a rectangle on a source PDF page; the builder stamps that rectangle (vector, exact) onto a new page and leaves writing space under it. That removes the LLM and LaTeX from the old pipeline, which were the two heaviest dependencies.

```
paper + markscheme PDFs --ingest--> bank.db (question regions, tags)
bank.db --pick by topic/paper/marks--> compose --> practice.pdf + answer_key.pdf
```

## Layout
- `src/qpbank/sources/` getting PDFs: local folder, plus a fallback fetcher over mirror base URLs you configure
- `src/qpbank/extract/` finding question regions (and later markscheme regions)
- `src/qpbank/library/` SQLite bank (`bank.db`), ingest, tags
- `src/qpbank/compose/` PDF composition
- `src/qpbank/tui/` Textual terminal UI
- `docs/` DESIGN.md, SOURCES.md, GUI.md
- `legacy/` the old exam2pdf LLM+LaTeX prototype, kept for reference

## Dev
```
python -m venv .venv && . .venv/bin/activate && pip install -e ".[dev]"
pytest
qpbank ingest ./my_pdfs && qpbank
```
Data lives in `~/Library/Application Support/qpbank` (macOS) or XDG data dir; override with `QPBANK_HOME`. Nothing leaves the machine.

## Status
Scaffold. Works: question-boundary heuristic, verbatim composer, schema, TUI shell, one test. Not yet: markscheme matching, topic tagging, real IB layouts, TUI flows.
