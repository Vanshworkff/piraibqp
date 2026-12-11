# exam2pdf

Turns an exam PDF into an IB-style paper with write-on answer boxes (dotted lines), via a vision LLM and LaTeX.

```
exam PDF --> VLM (NVIDIA NIM or Gemini) --> LaTeX body --> fixed template --> pdflatex --> final PDF
```

The layout follows RV-D1.pdf (Computer Modern, header with title and subtitle, bold question headings with a rule, right-aligned notes, letter-keyed option tables), with write-on boxes added. The tool owns the preamble, title block, Name/Date fields, header, "Page x of y" footer and the answer-box
style. The model only writes the body using a handful of macros, so the look stays identical on every paper.

## Setup
```bash
pip install -r requirements.txt
cp .env.example .env        # then fill in keys and model codes
# TeX Live or MiKTeX must provide pdflatex (packages: tikz, pgfplots, tcolorbox, fancyhdr, lastpage, needspace)
```

## Usage
```bash
python -m exam2pdf RV-D1.pdf --title "IB Physics HL" --subtitle "Gravitational Fields & Potential"
python -m exam2pdf RV-D1.pdf -t "Mock Paper 1" --provider google -o mock1.pdf
```

| Option | Meaning |
|---|---|
| `-t, --title` | Main heading on page 1 (default: file name) |
| `--subtitle` | Line under the heading; also at the right of the page header |
| `--header` | Left page-header text (default: the title) |
| `-p, --provider` | `nim` (default) or `google` |
| `-o, --output` | Output PDF (the `.tex` is saved beside it) |
| `--chunk-size N` | Pages per request. 0 = whole PDF in one request (default). If the reply is cut off, the tool retries in chunks of 4 automatically |
| `--dpi` | Page-image resolution sent to the model (default 130) |
| `--max-fix-attempts` | Times the model is asked to repair LaTeX that fails to compile (default 2) |
| `--engine` | `pdflatex` (default), `xelatex`, `lualatex` |
| `--from-body FILE` | Skip the LLM and compile a body you wrote or edited (see `examples/sample_body.tex`) |
| `--no-compile` | Only write the `.tex` |

Working files go to `build/<title>/`: `body.tex`, `exam.tex`, `llm_raw.txt`, `figures/`, and `last_error.txt` on failure.

## Providers
- **NIM**: OpenAI-compatible endpoint. NIM vision models take images, so pages are rendered and sent as images.
  Pick a model that accepts many images per request (see its page on build.nvidia.com) or use `--chunk-size`.
- **Google**: the PDF is sent natively (inline, up to about 20 MB).

## Figures
The model is told to redraw every figure in TikZ/pgfplots first. Only if that is not realistic it emits
`\figcrop{page}{x0}{y0}{x1}{y1}` (0-1000 coordinates); the tool then crops that region from the source page at 250 dpi.
Crop accuracy depends on the model. If a crop is off, edit the numbers in `build/<title>/body.tex` and re-run with `--from-body`.
