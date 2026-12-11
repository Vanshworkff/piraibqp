"""exam2pdf: turn an exam PDF into an IB-style write-on paper (LaTeX -> PDF) using a vision LLM."""
import argparse
import re
import shutil
import sys
from pathlib import Path

import pymupdf

from . import __version__
from .config import PROVIDERS, ConfigError, default_provider, load_config
from .latex import (apply_figure_crops, build_document, clean_model_output, compile_tex,
                    extract_errors, find_engine, renumber_questions, fill_max_marks, enforce_box_minimums, body_start_line)
from .prompts import FIX_SYSTEM_PROMPT, SYSTEM_PROMPT, fix_prompt, user_prompt
from .providers import ProviderError, TruncatedError, make_provider

FALLBACK_CHUNK = 4


def log(msg: str = ""):
    print(msg, file=sys.stderr, flush=True)


def slugify(text: str) -> str:
    return re.sub(r"[^A-Za-z0-9]+", "_", text).strip("_").lower() or "exam"


def parse_args(argv=None):
    p = argparse.ArgumentParser(
        prog="exam2pdf",
        description="Convert an exam PDF into a structured IB-style paper with write-on answer boxes.",
    )
    p.add_argument("input", type=Path, help="Source exam PDF")
    p.add_argument("-t", "--title", help="Main heading on page 1 (default: input file name)")
    p.add_argument("--subtitle", default="", help="Line under the main heading; also shown at the right of the page header")
    p.add_argument("--header", help="Left page-header text (default: the title)")
    p.add_argument("-p", "--provider", choices=PROVIDERS,
                   help="LLM provider (default: DEFAULT_PROVIDER from .env, else nim)")
    p.add_argument("-o", "--output", type=Path, help="Output PDF path (default: <title>.pdf)")
    p.add_argument("--workdir", type=Path, help="Folder for .tex, figures and logs (default: ./build/<title>)")
    p.add_argument("--engine", default="pdflatex", choices=["pdflatex", "xelatex", "lualatex"])
    p.add_argument("--chunk-size", type=int, default=0,
                   help="Pages per LLM request. 0 = whole PDF in one request (default); "
                        "if the reply is cut off the tool retries automatically in chunks of 4")
    p.add_argument("--dpi", type=int, default=130, help="Resolution of page images sent to the LLM (default 130)")
    p.add_argument("--max-fix-attempts", type=int, default=2,
                   help="Times to ask the LLM to repair LaTeX that fails to compile (default 2)")
    p.add_argument("--from-body", type=Path,
                   help="Skip the LLM: use this file as the LaTeX body (for debugging/re-compiling)")
    p.add_argument("--no-compile", action="store_true", help="Only write the .tex file")
    p.add_argument("--no-snap", action="store_true",
                   help="Use the model's figure boxes exactly as given (default: snap them to the figure's real bounds)")
    p.add_argument("--version", action="version", version=f"%(prog)s {__version__}")
    return p.parse_args(argv)


# ------------------------------------------------------------------ LLM stage
def render_pages(doc, first, last, dpi):
    """Yield (page_number, jpeg_bytes) for 1-based pages first..last inclusive."""
    for n in range(first, last + 1):
        pix = doc[n - 1].get_pixmap(dpi=dpi)
        yield n, pix.tobytes("jpeg", jpg_quality=88)


def request_parts(provider, doc, pdf_bytes, first, last, dpi, tail=""):
    total = doc.page_count
    parts = [("text", user_prompt(first, last, total, tail))]
    if provider.native_pdf and first == 1 and last == total and not tail:
        parts.append(("pdf", pdf_bytes, "application/pdf"))
    else:
        for n, jpg in render_pages(doc, first, last, dpi):
            parts.append(("text", f"--- Source page {n} of {total} ---"))
            parts.append(("image", jpg, "image/jpeg"))
    return parts


def generate_body(provider, doc, pdf_bytes, chunk_size, dpi):
    total = doc.page_count

    def run_chunked(size):
        pieces, tail = [], ""
        for first in range(1, total + 1, size):
            last = min(total, first + size - 1)
            log(f"  pages {first}-{last} ...")
            raw = provider.generate(SYSTEM_PROMPT, request_parts(provider, doc, pdf_bytes, first, last, dpi, tail))
            piece = clean_model_output(raw)
            pieces.append(piece)
            tail = "\n".join("\n".join(pieces).splitlines()[-40:])
        return "\n\n".join(pieces), None

    if chunk_size > 0:
        return run_chunked(chunk_size)
    log(f"  sending all {total} pages in one request ...")
    try:
        raw = provider.generate(SYSTEM_PROMPT, request_parts(provider, doc, pdf_bytes, 1, total, dpi))
        return clean_model_output(raw), raw
    except TruncatedError:
        log(f"  reply was cut off by the output-token limit; retrying in chunks of {FALLBACK_CHUNK} pages")
        return run_chunked(FALLBACK_CHUNK)


# ------------------------------------------------------------------ main
def main(argv=None) -> int:
    args = parse_args(argv)
    if not args.input.is_file():
        log(f"Input not found: {args.input}")
        return 2

    title = args.title or args.input.stem.replace("_", " ").replace("-", " ")
    header = args.header or title
    slug = slugify(title)
    out_pdf = (args.output or Path(f"{slug}.pdf")).resolve()
    work = (args.workdir or Path("build") / slug).resolve()
    work.mkdir(parents=True, exist_ok=True)
    tex_path = work / "exam.tex"

    pdf_bytes = args.input.read_bytes()
    doc = pymupdf.open(stream=pdf_bytes, filetype="pdf")
    log(f"Input: {args.input.name} ({doc.page_count} pages)")

    provider = None
    # ---- 1. LLM -> body
    if args.from_body:
        body = clean_model_output(args.from_body.read_text(encoding="utf-8"))
    else:
        name = args.provider or default_provider()
        try:
            cfg = load_config(name)
        except ConfigError as exc:
            log(f"Config error: {exc}")
            return 2
        provider = make_provider(cfg)
        log(f"Provider: {cfg.provider}  model: {cfg.model}")
        try:
            result = generate_body(provider, doc, pdf_bytes, args.chunk_size, args.dpi)
        except ProviderError as exc:
            log(f"LLM request failed: {exc}")
            if "image" in str(exc).lower():
                log("Hint: the model may accept fewer images per request. Try --chunk-size 1 or 2.")
            return 1
        body, raw = result
        if raw:
            (work / "llm_raw.txt").write_text(raw, encoding="utf-8")

    # One continuous 1..N numbering, whatever numbers the source sections used
    body = enforce_box_minimums(fill_max_marks(renumber_questions(body)))
    (work / "body.tex").write_text(body, encoding="utf-8")
    n_q = len(re.findall(r"\\Question[\[{]", body))
    if n_q == 0:
        log("Warning: no \\Question found in the model output. Check build/<title>/llm_raw.txt "
            "(or body.tex); the model may have ignored the output format.")
    log(f"Body generated: {n_q} question(s), {len(re.findall(r'answerbox', body))} answer box(es)")

    # ---- 2. figures + document
    body = apply_figure_crops(body, doc, work, log=log, snap=not args.no_snap)
    tex = build_document(title, header, body, args.subtitle)
    tex_path.write_text(tex, encoding="utf-8")
    log(f"Wrote {tex_path}")
    if args.no_compile:
        return 0

    # ---- 3. compile (+ LLM repair loop)
    if not find_engine(args.engine):
        log(f"'{args.engine}' not found on PATH. Install TeX Live / MiKTeX, or re-run with --no-compile.")
        return 3
    attempt = 0
    while True:
        log(f"Compiling with {args.engine} ...")
        ok, log_text = compile_tex(tex_path, args.engine)
        if ok:
            break
        errors = extract_errors(log_text)
        (work / "last_error.txt").write_text(errors, encoding="utf-8")
        if provider is None or attempt >= args.max_fix_attempts:
            log("Compilation failed:\n" + errors)
            log(f"Fix {tex_path} by hand and run: {args.engine} -interaction=nonstopmode exam.tex (in {work})")
            return 4
        attempt += 1
        log(f"  compile error; asking the LLM to repair the LaTeX (attempt {attempt}/{args.max_fix_attempts})")
        try:
            fixed = provider.generate(
                FIX_SYSTEM_PROMPT, [("text", fix_prompt(body, errors, body_start_line(tex, body)))]
            )
        except ProviderError as exc:
            log(f"Repair request failed: {exc}")
            return 4
        body = enforce_box_minimums(fill_max_marks(renumber_questions(clean_model_output(fixed))))
        tex = build_document(title, header, body, args.subtitle)
        tex_path.write_text(tex, encoding="utf-8")

    shutil.copyfile(tex_path.with_suffix(".pdf"), out_pdf)
    shutil.copyfile(tex_path, out_pdf.with_suffix(".tex"))
    log(f"Done: {out_pdf}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())