# piraibqp

Build IB practice papers from **real past-paper questions**, in a few keystrokes:

```
┌   piraibqp  v0.1.0
│  Hello! Let's build a practice paper from real IB past-paper questions.
◇  Subject      Biology
◇  Level        SL + HL
◇  Topics / subtopics   A Unity and diversity, C1.3 Photosynthesis
◇  Which exam sessions?   Latest syllabus (May 2025 onwards)
◇  Papers       Paper 1A, Paper 1B, Paper 2
◇  Found 105 questions (314 marks). How long should the paper be?   About 30 marks
◇  Answer key   After the questions
◇  Save to folder   ~/Documents/IB practice papers
◇  Built 10 questions · 30 marks
└  Good luck!
```

Questions are copied **verbatim** from the original PDFs (vector crops: diagrams, tables, maths and
sub-parts intact). Nothing is generated or reworded. The answer key is the matching markscheme rows
(written papers) or answer cells (multiple choice).

## Install

Needs Node.js 20 or newer. Everything else comes with the package or is fetched automatically on first use.

```bash
npm install -g piraibqp     # a few seconds: no browser download at install time
piraibqp
```
Or without installing: `npx piraibqp`.

To read the site piraibqp uses the Google Chrome, Edge or Chromium already on your computer. If there is none, it
downloads a small headless Chrome (about 90 MB) the first time it needs one, into your user cache folder, where it
survives upgrades. `piraibqp setup` does that ahead of time.

## Use
Type to filter, `↑↓` to move, `space` to select, `enter` to confirm, `ctrl+c` to quit.

1. **Subject**: start typing. English-language subjects only.
2. **Level**: HL, SL or SL + HL (HL-only subtopics are hidden for SL; duplicate SL/HL questions are dropped).
3. **Topics / subtopics**: read from the latest English subject guide on the site. Selecting a topic selects all its subtopics.
4. **Exam sessions**: the latest syllabus by default (sessions from the guide's first-assessment year), all years, or pick.
5. **Papers**: 1A / 1B / 2 ... as listed for that subject.
6. **Length**: about 30 / 60 / 100 marks, all matching questions, or a custom total (spread across the chosen subtopics).
7. **Answer key** (after the questions / separate PDF / none), **writing space**, **title**, **folder**.

Other commands: `piraibqp refresh` (re-read the site's subject list and guides), `piraibqp cache [clear]`, `piraibqp where`, `piraibqp setup`.

## How it works
- **Site** (`src/site.js`): `https://dl.ibdocs.re` by default (`PIRAIBQP_SITE` to change), read with a headless Chrome that
  identifies itself as `piraibqp/<version> (personal study tool)`, one page at a time with a pause. It does not solve
  verification/CAPTCHA pages; if a site shows one, piraibqp stops and says so.
- **Index**: subject lists, document listings and the parsed syllabus are cached as JSON (subjects 14 days, listings 7).
  English documents only (German/Spanish/... versions are skipped).
- **PDFs** are downloaded only for the sessions you choose, the first time. Extracted questions are kept (small JSON);
  the PDFs themselves are a cache capped at 200 MB and are fetched again when a build needs a trimmed one.
- **Extraction** (`src/extract/`): MuPDF text geometry. Questions start at `N.` in the left margin; headers, footers,
  "Turn over", continuation notes and blank pages are trimmed. Marks come from `[n]` / `[Maximum marks: n]`.
- **Topics** (`src/syllabus.js`, `src/classify.js`): subtopic headings and their guide text are read from the guide PDF;
  each question is tagged with the subtopic whose guide wording it matches best (TF-IDF, deterministic, no AI).
  Works for the current Biology, Chemistry, Physics and Maths guides; for guides it cannot read, the topic step is skipped.
- **Composer** (`src/compose.js`): pdf-lib places the crops on A4 with captions, optional ruled space, then the key.

Data lives in the package's `data/` folder (or `PIRAIBQP_HOME`, or your OS app-data folder if that is not writable).

## Limits
- Topic tagging is keyword based: most questions land in the right subtopic, some (multi-topic or very short ones)
  do not. Check the subtopic shown in each caption.
- Papers without a markscheme on the site get "Markscheme not available" in the key.
- Older-syllabus papers are tagged against the latest guide; choose "Latest syllabus" for a clean match.

## Development
```bash
npm install
npm test
node bin/piraibqp.js
```
## License
AGPL-3.0-or-later (piraibqp uses MuPDF, which is AGPL).

Dependencies: `@clack/prompts` (prompts), `mupdf` (PDF text/geometry, AGPL), `pdf-lib` (composition),
`puppeteer-core` + `@puppeteer/browsers` (drive Chrome; download the headless build only when needed).
