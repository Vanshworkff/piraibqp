# QP_Resolver

Personal, offline-first IB practice-paper compiler. The tool is **piraibqp**, an npm package in [`piraibqp/`](piraibqp/):
pick subject → level → syllabus topics/subtopics → sessions, and get a printable PDF of verbatim past-paper
questions followed by the matching markscheme.

```bash
npm install -g piraibqp
piraibqp
```

See [piraibqp/README.md](piraibqp/README.md) for usage and how it works, and [docs/SOURCES.md](docs/SOURCES.md) for the
document sites.

`src/qpbank/sources/solver.py`, `src/qpbank/sources/ibdocs.py` and `tests/test_sources.py` are the owner's own
fetcher files, kept as they are; piraibqp does not use them.
