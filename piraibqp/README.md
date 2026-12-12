# piraibqp

Build IB practice papers from **real past-paper questions**, in a few keystrokes, or add exam-style writing
space to PDFs you already have:

```
┌   piraibqp
│  Hello! Build a practice paper from real IB past-paper questions, or add writing space to your own PDFs.
◇  What would you like to do?   Build a practice paper
◇  Subject      Biology
◇  Level        SL + HL
◇  Topics / subtopics   A Unity and diversity, C1.3 Photosynthesis
◇  How many marks?      30
◇  Duration in minutes  60
◇  Save to folder       ~/Documents/IB practice papers
◇  Found 52 matching questions (118 marks)
◇  Built 10 questions · 30 marks
└  Good luck!
```

Questions are copied **verbatim** from the original PDFs (vector crops: diagrams, tables, maths and
sub-parts intact). Nothing is generated or reworded. The answer key is the matching markscheme rows
(written papers) or answer cells (multiple choice).

## Install

Needs Node.js 20 or newer. Everything else comes with the package or is fetched automatically on first use.

```bash
npm install -g piraibqp     # note the -g: it puts the `piraibqp` command on your PATH
piraibqp
```
Or run it without installing: `npx piraibqp`.

`npm i piraibqp` **without `-g`** only adds it to the current folder's `node_modules`, so typing `piraibqp`
gives "command not found". Use `-g`, or run `npx piraibqp` (from that folder it uses the local copy).

To read the site piraibqp uses the Google Chrome, Edge or Chromium already on your computer. If there is none, it
downloads a small headless Chrome (about 90 MB) the first time it needs one, into your user cache folder, where it
survives upgrades. `piraibqp setup` does that ahead of time.

### Without Node.js: installers
The [GitHub releases](https://github.com/hxous11/piraibqp/releases) have standalone installers that bring their own
runtime:

| System | File | Notes |
| --- | --- | --- |
| macOS 11+ (Apple silicon and Intel) | `piraibqp-<version>-macos.pkg` | Installs a `piraibqp` folder (default: Applications; **Customize → Location → Other…** to choose). Unsigned: if macOS blocks it, open **System Settings → Privacy & Security → Open Anyway**. |
| Windows 10/11 (x64) | `piraibqp-<version>-windows-x64-setup.exe` | Choose the folder; adds a Start-menu entry and an uninstaller. Unsigned: SmartScreen → **More info → Run anyway**. |
| Debian / Ubuntu | `piraibqp_<version>_amd64.deb` / `_arm64.deb` | `sudo apt install ./piraibqp_<version>_amd64.deb`, then `piraibqp`. |
| Other Linux | `piraibqp-<version>-linux-x64.tar.gz` / `-arm64` | Unpack anywhere and run `./piraibqp`. |

Each installs a `piraibqp` folder with a `README.txt` on how to use it. Maintainers build them on a Mac with
`node packaging/build.mjs` (the Windows installer needs NSIS: `brew install makensis`); output goes to `packaging/dist/`.

## Use
Type to filter, `↑↓` to move, `space` to select, `enter` to confirm, `?` (on the first menu) for settings,
`ctrl+c` to quit. The first menu offers:

- **Build a practice paper** (below)
- **Add writing space to PDFs**: drag one or more PDFs, or a folder, into the terminal and press enter. Each numbered
  question gets a box of dotted lines after it (2 lines per mark), saved next to the original as
  `<name> (writing space).pdf`. Multiple-choice questions and questions that already have answer lines are left as they are.
- **Settings**

### Build a practice paper
1. **Subject**: start typing. English-language subjects only.
2. **Level**: HL, SL or SL + HL (HL-only subtopics are hidden for SL; duplicate SL/HL questions are dropped).
3. **Topics / subtopics**: read from the latest English subject guide on the site. Selecting a topic selects all its subtopics.
4. **Marks**: type the total you want. Questions are spread across the chosen subtopics.
5. **Duration**: 2 minutes per mark is filled in; type another number to change it. It is printed on the cover.
6. **Folder**: where the PDF goes. The answer key follows the questions in the same PDF.

Questions put in a paper during the last 2 hours are not picked again while there are others, so building twice in a
row gives a different paper.

### Settings (`?`)
- **Save papers to**: the default folder.
- **Writing space**: on (default) or off. On adds a box of dotted lines after each written question, 2 lines per
  mark, unless the question already has its own answer lines.
- **Answer key**: after the questions, a separate PDF, or off.
- **Clear cache**: deletes downloaded PDFs, extracted questions and topic lists (fetched again when needed).

You don't pick years or papers: piraibqp uses the current syllabus's papers, newest session first, and downloads
only as many as it needs to find enough matching questions. The first build of a subject takes a few minutes; later
ones reuse what was downloaded.

### Subjects
Topic lists are read from each subject's guide. They work for the current **Biology, Chemistry, Physics and
Mathematics: analysis and approaches** guides; for other subjects the topic step is skipped and questions come from all
topics. Scanned papers without a text layer cannot be cut into questions and are left out.

Other commands: `piraibqp refresh` (re-read the site's subject list and guides), `piraibqp cache [clear]`, `piraibqp where`, `piraibqp setup`.

## Troubleshooting
- **"command not found"** after `npm i piraibqp`: install with `-g`, or use `npx piraibqp` (see Install).
- **"Could not load a page ... after 3 tries"**: the site did not answer (offline, or it is busy). Try again later.
  piraibqp waits between pages, retries, and restarts its browser if it crashes (if your Chrome keeps closing, it
  switches to its own headless Chrome).
- **"is showing a verification page"**: the site is behind a bot check, which piraibqp does not get past. Use the
  default site or another one with `PIRAIBQP_SITE`.
- **Stale or odd results**: `piraibqp refresh` re-reads the site; `piraibqp cache clear` empties the PDF cache.
- **Anything else**: run with `DEBUG=1 piraibqp` and open an issue with the output.

## How it works
- **Site** (`src/site.js`): `https://dl.ibdocs.re` by default (`PIRAIBQP_SITE` to change), read with a headless Chrome that
  identifies itself as `piraibqp/<version> (personal study tool)`, one page at a time with a pause. It does not solve
  verification/CAPTCHA pages; if a site shows one, piraibqp stops and says so.
- **Index**: subject lists, document listings and the parsed syllabus are cached as JSON (subjects 14 days; a subject's topics and paper list 24 hours).
  English documents only (German/Spanish/... versions are skipped).
- **PDFs** are downloaded only when needed, the first time. Extracted questions are kept (small JSON);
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
