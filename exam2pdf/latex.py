"""LaTeX template, figure cropping and compilation."""
import re
import shutil
import subprocess
from pathlib import Path

import pymupdf

TEMPLATE = r"""
\documentclass[12pt,a4paper]{article}
\usepackage[utf8]{inputenc}
\usepackage[T1]{fontenc}
\usepackage[a4paper,left=1.65cm,right=1.65cm,top=2.2cm,bottom=2.2cm,headheight=14pt]{geometry}
\usepackage{amsmath,amssymb}
\usepackage{graphicx,xcolor,array,booktabs,enumitem,needspace}
\usepackage{tikz,pgfplots}
\pgfplotsset{compat=1.16}
\usetikzlibrary{arrows.meta,calc,positioning,patterns,decorations.pathmorphing,decorations.markings,angles,quotes,intersections,shapes.geometric}
\tikzset{every picture/.style={font=\small,>=Stealth},every node/.style={inner sep=2pt}}
\pgfplotsset{every axis/.append style={font=\small},tick label style={font=\small},label style={font=\small}}
\usepackage[breakable,skins]{tcolorbox}
\usepackage{fancyhdr,lastpage}
\usepackage{pgffor}

\setlength{\parindent}{0pt}
\setlength{\parskip}{3pt}
\raggedbottom

% ---------- page-break control: fill each page, never strand a single line ----------
\clubpenalty=10000
\widowpenalty=10000
\displaywidowpenalty=10000
\newdimen\dsrem

% ---------- header / footer (same on every page, as in the reference paper) ----------
\pagestyle{fancy}
\fancyhf{}
\fancyhead[L]{\small @@HEADER@@}
\fancyhead[R]{\small @@SUBTITLE@@}
\fancyfoot[C]{\small Page \thepage\ of \pageref{LastPage}}
\renewcommand{\headrulewidth}{0.4pt}
\renewcommand{\footrulewidth}{0pt}

% ---------- exam macros ----------
\newcommand{\qmarks}[1]{\hfill\mbox{\textbf{[#1]}}}
\newcounter{qnum}
\newcounter{qpartc}[qnum]
\newcounter{qsubc}[qpartc]
\renewcommand{\theqpartc}{\alph{qpartc}}
\renewcommand{\theqsubc}{\roman{qsubc}}
% Numbering is automatic: question 1,2,3..., parts (a),(b)..., sub-parts (i),(ii)... Label arguments are ignored.
% Only a short Needspace so a heading is never stranded at the bottom of a page,
% but a new question can start low on the page instead of jumping to the next one.
\newcommand{\Question}[4][]{%
  \par\Needspace{5\baselineskip}\vspace{10pt}\stepcounter{qnum}%
  \noindent{\large\bfseries Question \theqnum}\hfill{\small #4%
    \if\relax\detokenize{#4}\relax\else\if\relax\detokenize{#1}\relax\else\quad\fi\fi #1}%
  \par\nobreak\vspace{1pt}\hrule height 0.4pt\vspace{4pt}\nobreak%
  \if\relax\detokenize{#3}\relax\else\noindent\textbf{[Maximum mark: #3]}\par\nobreak\fi}
\newcommand{\qpart}[1]{\stepcounter{qpartc}\par\Needspace{3\baselineskip}\vspace{4pt}\noindent\textbf{(\theqpartc)}\ }
\newcommand{\qsubpart}[1]{\stepcounter{qsubc}\par\Needspace{3\baselineskip}\vspace{2pt}\noindent\hspace*{1.6em}\textbf{(\theqsubc)}\ }
\newcommand{\opt}[2]{\par\vspace{5pt}{\raggedright\leftskip=0pt\noindent\hangindent=2.4em\hangafter=1\makebox[2.4em][l]{#1.}#2\par}}
% Small drawing areas stay in one piece; tall ones are built from 10 mm strips so they can
% break across pages (the remaining height continues on the next page).
\newcommand{\drawspace}[1]{\par
  \ifdim#1>70mm
    \begingroup\parskip=0pt \offinterlineskip \dsrem=#1\relax
    \loop\ifdim\dsrem>0pt
      \ifdim\dsrem>10mm
        \noindent\rule{0pt}{10mm}\par
      \else
        \noindent\rule{0pt}{\dsrem}\par
      \fi
      \advance\dsrem by -10mm
    \repeat
    \endgroup
  \else
    \Needspace{#1}\vspace{#1}\par
  \fi}
\newcommand{\dotline}{\hbox to \linewidth{\leaders\hbox to 4.4pt{\hss\scriptsize.\hss}\hfill\vrule width 0pt height 1.45\baselineskip}}
% Breakable answer box: each dotted line is its own paragraph, so the box fills the rest of the
% page and continues on the next. The first two and last two lines are kept together (no 1-line slivers).
\newcommand{\answerbox}[1]{%
  \begin{tcolorbox}[breakable, enhanced, colback=white, colframe=black,
      boxrule=0.5pt, left=2mm, right=2mm, top=0mm, bottom=0mm,
      before skip=2mm, after skip=3mm]
    \foreach \i in {1,...,#1}{%
      \noindent\rule{0pt}{8mm}\leaders\hbox to 4pt{\hss.\hss}\hfill\kern0pt\par
      \ifnum\i=1 \nobreak\fi
      \ifnum\i=\numexpr#1-1\relax \nobreak\fi
    }%
  \end{tcolorbox}%
}

\begin{document}
\begin{center}
  {\LARGE\bfseries @@TITLE@@\par}
  @@SUBTITLE_BLOCK@@
\end{center}
\vspace{2pt}\hrule height 0.8pt
\vspace{22pt}
\noindent\textbf{Name:}\ \rule[-2pt]{8.2cm}{0.4pt}\hfill\textbf{Date:}\ \rule[-2pt]{4.0cm}{0.4pt}
\par\vspace{4pt}

@@BODY@@

\end{document}
""".lstrip()

_SPECIALS = {
    "\\": r"\textbackslash{}", "&": r"\&", "%": r"\%", "$": r"\$", "#": r"\#",
    "_": r"\_", "{": r"\{", "}": r"\}", "~": r"\textasciitilde{}", "^": r"\textasciicircum{}",
}


def latex_escape(text: str) -> str:
    return "".join(_SPECIALS.get(c, c) for c in text)


def build_document(title: str, header: str, body: str, subtitle: str = "") -> str:
    # str.replace (not format) so braces in the template/body are never interpreted.
    sub_block = (r"\vspace{4pt}{\Large " + latex_escape(subtitle) + r"\par}") if subtitle else ""
    return (
        TEMPLATE.replace("@@HEADER@@", latex_escape(header))
        .replace("@@SUBTITLE_BLOCK@@", sub_block)
        .replace("@@SUBTITLE@@", latex_escape(subtitle))
        .replace("@@TITLE@@", latex_escape(title))
        .replace("@@BODY@@", body.strip())
    )


_TITLE_BLOCK_RE = re.compile(
    r"\\begin\{center\}\s*\{\\LARGE\\bfseries.*?\\end\{center\}.*?\\textbf\{Name:\}.*?\\textbf\{Date:\}[^\n]*\n?(?:[ \t]*\\par\\vspace\{4pt\}[^\n]*\n?)?",
    re.S,
)

# Page-break controls the model must never use: pagination belongs to the template.
_BREAK_CMDS_RE = re.compile(
    r"\\(?:maketitle|newpage|clearpage|pagebreak|nopagebreak|samepage|vfill|needspace|Needspace)\b"
    r"(?:\[[^\]]*\])?(?:\{[^}]*\})?"
)
_SAMEPAGE_ENV_RE = re.compile(r"\\(?:begin|end)\{samepage\}")


def strip_title_block(text: str) -> str:
    """Remove the template's title + Name/Date block if the model echoed it back."""
    return _TITLE_BLOCK_RE.sub("", text)


def body_start_line(tex: str, body: str) -> int:
    """1-based line number in the full document where the body starts (to map compiler line numbers)."""
    i = tex.find(body.strip())
    return tex[:i].count("\n") + 1 if i >= 0 else 1

def clean_model_output(text: str) -> str:
    """Strip code fences and any preamble the model added despite instructions."""
    t = text.strip()
    t = re.sub(r"^```[a-zA-Z]*\s*\n", "", t)
    t = re.sub(r"\n```\s*$", "", t)
    m = re.search(r"\\begin\{document\}(.*)\\end\{document\}", t, re.S)
    if m:
        t = m.group(1)
    t = strip_title_block(t)
    # remove samepage environments first (otherwise \begin{samepage} would be left as a broken \begin{})
    t = _SAMEPAGE_ENV_RE.sub("", t)
    t = _BREAK_CMDS_RE.sub("", t)
    # options and answer boxes must never sit inside centering/box wrappers copied from the source layout
    # (a wrapper around an \answerbox would make it unbreakable across pages)
    def _unwrap(m):
        inner = m.group(2)
        if ("\\opt{" in inner or "\\answerbox{" in inner) and "tabular" not in inner:
            return inner
        return m.group(0)
    t = re.sub(r"\\begin\{(center|minipage|flushright)\}(?:\[[^\]]*\])?(?:\{[^}]*\})?(.*?)\\end\{\1\}", _unwrap, t, flags=re.S)
    return t.strip()


# ---------------------------------------------------------------- figure snapping
def _page_objects(page):
    """Rects of graphics on a page: (images, drawing clusters, words). Works for text-layer and outlined-text PDFs."""
    W, H = page.rect.width, page.rect.height
    too_big = 0.8 * W * H
    drawings = [d for d in page.get_drawings() if d["rect"].get_area() <= too_big]
    try:
        clusters = [pymupdf.Rect(r) for r in page.cluster_drawings(drawings=drawings)]
    except Exception:  # older PyMuPDF
        clusters = [pymupdf.Rect(d["rect"]) for d in drawings]
    clusters = [c for c in clusters if not (c.width > 0.6 * W and c.height < 3)]  # page rules
    images = [pymupdf.Rect(i["bbox"]) for i in page.get_image_info()]
    images = [i for i in images if i.get_area() <= too_big]
    words = [pymupdf.Rect(w[:4]) for w in page.get_text("words")]
    return images, clusters, words


def _body_text_bands(small_rects, page_width):
    """y-bands of long running text lines (7+ word-sized pieces spanning half the page): never part of a figure."""
    rows = {}
    for r in small_rects:
        rows.setdefault(round(((r.y0 + r.y1) / 2) / 5), []).append(r)
    bands = []
    for rs in rows.values():
        if len(rs) >= 7 and (max(r.x1 for r in rs) - min(r.x0 for r in rs)) >= 0.5 * page_width:
            bands.append(pymupdf.Rect(0, min(r.y0 for r in rs) - 1, page_width, max(r.y1 for r in rs) + 1))
    return bands


def _dist(a, b):
    dx = max(a.x0 - b.x1, b.x0 - a.x1, 0)
    dy = max(a.y0 - b.y1, b.y0 - a.y1, 0)
    return (dx * dx + dy * dy) ** 0.5


def snap_to_figure(page, rough, gap=9.0, label_reach=24.0, pad=4.0):
    """Refine the model's approximate figure box to the real extent of the figure in the PDF.

    The model's box is only a hint. We (1) pick the graphic (image / drawing cluster) overlapping it most,
    (2) grow over connected graphics and lines, (3) add word-sized labels whose NEAREST graphic is this figure
    (so labels of a neighbouring figure are never absorbed), never touching running paragraph text.
    Returns a new Rect, or None if nothing sensible was found (caller keeps the model's box)."""
    W, H = page.rect.width, page.rect.height
    images, clusters, words = _page_objects(page)
    graphics = [c for c in images + clusters if min(c.width, c.height) >= 18]
    small = [c for c in clusters + words if c.height <= 16 and c.width <= 160]      # labels / text pieces
    thin = [c for c in clusters if min(c.width, c.height) < 18 and c not in small]  # long lines (axes, dashes)
    bands = _body_text_bands(small, W)

    def overlap(c, box):
        inter = pymupdf.Rect(c) & box
        return 0 if inter.is_empty else inter.get_area()

    def oversized_enclosure(candidate, box):
        return (
            candidate.x0 <= box.x0 and candidate.y0 <= box.y0
            and candidate.x1 >= box.x1 and candidate.y1 >= box.y1
            and candidate.get_area() > 1.5 * box.get_area()
        )

    seed = None
    for box in (rough, rough + (-0.05 * W, -0.15 * H, 0.05 * W, 0.15 * H)):
        candidates = [
            c for c in graphics
            if overlap(c, box) > 0
            and not any(
                other != c and overlap(other, box) > 0 and oversized_enclosure(c, other)
                for other in graphics
            )
        ]
        scored = [(overlap(c, box), c) for c in candidates]
        scored = [t for t in scored if t[0] > 0]
        if scored:
            seed = max(scored, key=lambda t: t[0])[1]
            break
    if seed is None:
        return None

    def in_body_text(c):
        return c.height <= 16 and any(b.y0 <= (c.y0 + c.y1) / 2 <= b.y1 for b in bands)

    # (2) grow the core over connected graphics and long thin lines
    core_members = [seed]
    union = pymupdf.Rect(seed)
    pool = [c for c in graphics + thin if c != seed]
    changed = True
    while changed:
        changed = False
        reach = union + (-gap, -gap, gap, gap)
        for c in pool[:]:
            if c.intersects(reach):
                if oversized_enclosure(c, union):
                    continue
                union |= c
                core_members.append(c)
                pool.remove(c)
                changed = True

    # (3) add labels owned by this figure (nearest graphic is one of its members, and close enough)
    members = [m for m in core_members if min(m.width, m.height) >= 18]
    core = pymupdf.Rect(union)
    others = [
        g for g in graphics
        if g not in core_members and not oversized_enclosure(g, core)
    ]
    rows = {}
    for c in small:
        rows.setdefault(round(((c.y0 + c.y1) / 2) / 5), []).append(c)
    text_lines = {}
    word_lines = {}
    for word in page.get_text("words"):
        line_key = (word[5], word[6])
        text_lines.setdefault(line_key, []).append(word[4])
        word_lines[tuple(word[:4])] = line_key

    def is_paragraph_text(c):
        """A run of words (small gaps, like a sentence) that extends well past the figure is paragraph text."""
        row = sorted(rows[round(((c.y0 + c.y1) / 2) / 5)], key=lambda r: r.x0)
        i = row.index(c)
        lo = hi = i
        while lo > 0 and row[lo].x0 - row[lo - 1].x1 <= 14:
            lo -= 1
        while hi < len(row) - 1 and row[hi + 1].x0 - row[hi].x1 <= 14:
            hi += 1
        run = row[lo:hi + 1]
        if len(run) < 4:
            return False
        if run[0].x0 < core.x0 - 30 or run[-1].x1 > core.x1 + 30:
            return True

        line_keys = {word_lines[tuple(word)] for word in run if tuple(word) in word_lines}
        for line_key in line_keys:
            line_text = " ".join(text_lines[line_key])
            outside_figure = run[0].y1 < core.y0 or run[0].y0 > core.y1
            if outside_figure and re.search(r"[.!?;:]$", line_text):
                return True
        return False

    for c in small:
        if in_body_text(c) or c in members or is_paragraph_text(c):
            continue
        d_own = min(_dist(c, m) for m in members)
        d_other = min((_dist(c, g) for g in others), default=1e9)
        if d_own <= label_reach and d_own <= d_other:
            union |= c

    if union.get_area() > 0.6 * W * H:     # absurdly large: distrust, keep the model's box
        return None
    return (union + (-pad, -pad, pad, pad)) & page.rect


# ---------------------------------------------------------------- figures
_FIG_RE = re.compile(
    r"\\figcrop\{\s*(\d+)\s*\}\{\s*([\d.]+)\s*\}\{\s*([\d.]+)\s*\}\{\s*([\d.]+)\s*\}\{\s*([\d.]+)\s*\}"
)


def apply_figure_crops(body: str, doc: "pymupdf.Document", work_dir: Path, dpi: int = 250,
                       pad: float = 0.012, log=print, snap: bool = True) -> str:
    """Replace each \\figcrop{page}{x0}{y0}{x1}{y1} with an \\includegraphics of the cropped region."""
    fig_dir = work_dir / "figures"
    counter = {"n": 0}

    def repl(m):
        page_no = int(m.group(1))
        x0, y0, x1, y1 = (float(m.group(i)) for i in range(2, 6))
        if not 1 <= page_no <= doc.page_count:
            log(f"  ! figcrop refers to missing page {page_no}; skipped")
            return "% figcrop skipped (bad page)"
        if x1 < x0:
            x0, x1 = x1, x0
        if y1 < y0:
            y0, y1 = y1, y0
        x0, y0 = max(0.0, x0 / 1000 - pad), max(0.0, y0 / 1000 - pad)
        x1, y1 = min(1.0, x1 / 1000 + pad), min(1.0, y1 / 1000 + pad)
        if (x1 - x0) < 0.02 or (y1 - y0) < 0.02:
            log(f"  ! figcrop on page {page_no} is degenerate; skipped")
            return "% figcrop skipped (degenerate box)"
        page = doc[page_no - 1]
        r = page.rect
        clip = pymupdf.Rect(r.x0 + x0 * r.width, r.y0 + y0 * r.height,
                            r.x0 + x1 * r.width, r.y0 + y1 * r.height)
        if snap:
            snapped = snap_to_figure(page, clip)
            if snapped is not None:
                clip = snapped
                log(f"  figure on page {page_no}: snapped to the figure's real bounds")
            else:
                log(f"  figure on page {page_no}: nothing to snap to, using the model's box")
        counter["n"] += 1
        fig_dir.mkdir(parents=True, exist_ok=True)
        name = f"p{page_no:02d}_fig{counter['n']:02d}.png"
        page.get_pixmap(dpi=dpi, clip=clip).save(str(fig_dir / name))
        frac = min(0.95, max(0.15, (clip.width / r.width) / 0.8))  # source text block is ~80% of page width
        return (
            r"\par\medskip\noindent\hfil"
            rf"\includegraphics[width={frac:.2f}\linewidth,height=0.38\textheight,keepaspectratio]{{figures/{name}}}"
            r"\hfil\par\medskip"
        )

    out = _FIG_RE.sub(repl, body)
    if counter["n"]:
        log(f"  cropped {counter['n']} figure(s) into {fig_dir}")
    return out

def renumber_questions(body: str) -> str:
    """Force 1..N numbering; keep and sanitise the optional source code in \\Question[CODE]."""
    n = 0

    def repl(m):
        nonlocal n
        n += 1
        code = m.group(1)
        if code is not None:
            code = code.strip().replace("\\_", "_").replace("_", "\\_")
        return "\\Question%s{%d}" % (f"[{code}]" if code else "", n)

    return re.sub(r"\\Question(?:\[([^\]]*)\])?\{[^}]*\}", repl, body)


# ---------------------------------------------------------------- compile
def find_engine(engine: str):
    return shutil.which(engine)


def compile_tex(tex_path: Path, engine: str = "pdflatex", runs: int = 2):
    """Run the LaTeX engine. Returns (ok, log_text). Two runs resolve 'Page x of y'."""
    cmd = [engine, "-interaction=nonstopmode", "-halt-on-error", "-file-line-error", tex_path.name]
    for _ in range(runs):
        try:
            proc = subprocess.run(cmd, cwd=tex_path.parent, capture_output=True, text=True, timeout=300,
                                  errors="replace")
        except subprocess.TimeoutExpired:
            return False, "LaTeX compilation timed out after 300 s."
        if proc.returncode != 0:
            log_file = tex_path.with_suffix(".log")
            log_text = log_file.read_text(errors="replace") if log_file.exists() else proc.stdout
            return False, log_text
    return tex_path.with_suffix(".pdf").exists(), ""


def extract_errors(log_text: str, max_lines: int = 40) -> str:
    lines = log_text.splitlines()
    for i, line in enumerate(lines):
        if line.startswith("!") or re.match(r"^\S+\.tex:\d+:", line):
            return "\n".join(lines[max(0, i - 1): i + max_lines])
    return "\n".join(lines[-max_lines:])

def fill_max_marks(body: str) -> str:
    """Where \\Question has an empty MAX_MARKS, set it to the sum of the \\qmarks{n} inside that question."""
    out = []
    for piece in re.split(r"(?=\\Question[\[{])", body):
        m = re.match(r"\\Question(?:\[[^\]]*\])?\{([^}]*)\}\{([^}]*)\}", piece)
        if m and not m.group(2).strip():
            total = sum(int(x) for x in re.findall(r"\\qmarks\{\s*(\d+)\s*\}", piece))
            if total:
                piece = piece[:m.start(2)] + str(total) + piece[m.end(2):]
        out.append(piece)
    return "".join(out)

def enforce_box_minimums(body: str, min_marks: int = 10, min_lines: int = 20) -> str:
    """Parts worth >= min_marks must have an answer box of at least min_lines lines."""
    pat = re.compile(r"(\\qmarks\{\s*(\d+)\s*\}(?:(?!\\qpart|\\qsubpart|\\Question|\\answerbox).)*?\\answerbox\{)\s*(\d+)\s*\}", re.S)

    def repl(m):
        lines = int(m.group(3))
        if int(m.group(2)) >= min_marks:
            lines = max(lines, min_lines)
        return f"{m.group(1)}{lines}}}"

    return pat.sub(repl, body)