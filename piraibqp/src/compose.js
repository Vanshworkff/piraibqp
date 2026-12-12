// Compose the practice paper: verbatim question crops (vector copies of the source pages, clipped),
// optional ruled writing space, then the matching markscheme crops as the answer key.
import fs from "node:fs";
import path from "node:path";
import { clip, endPath, PDFDocument, popGraphicsState, pushGraphicsState, rectangle, rgb, StandardFonts } from "pdf-lib";

const PORTRAIT = [595.28, 841.89];
const LANDSCAPE = [841.89, 595.28];
const M = 36;
const CAP_H = 14;
const GRAY = rgb(0.45, 0.45, 0.45);

/** pdf-lib's standard fonts only speak WinAnsi. */
const ansi = (s) => String(s).replace(/[–—]/g, "-").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[^\x20-\x7e·•é]/g, "");

class Sources {
  constructor() {
    this.docs = new Map();
    this.forms = new Map(); // output document -> embedded source pages
  }
  async embedded(out, file, page, sp, box) {
    const k = `${file}#${page}`;
    if (!this.forms.has(out)) this.forms.set(out, new Map());
    const m = this.forms.get(out);
    if (!m.has(k)) m.set(k, await out.embedPage(sp, { left: box.x, bottom: box.y, right: box.x + box.width, top: box.y + box.height }));
    return m.get(k);
  }
  async get(file) {
    if (!this.docs.has(file)) this.docs.set(file, await PDFDocument.load(fs.readFileSync(file), { ignoreEncryption: true, updateMetadata: false }));
    return this.docs.get(file);
  }
}

class Flow {
  constructor(out, size, src, fonts, onNewPage) {
    Object.assign(this, { out, size, src, fonts, onNewPage, page: null, y: 0 });
  }
  get bottom() {
    return this.size[1] - M - 8;
  }
  newPage() {
    this.page = this.out.addPage(this.size);
    this.y = M + 4;
    this.onNewPage?.(this);
  }
  ensure(need) {
    if (!this.page || this.y + need > this.bottom) this.newPage();
  }
  text(str, x, y, size, bold = false, color = rgb(0, 0, 0)) {
    this.page.drawText(ansi(str), { x, y: this.size[1] - y, size, font: bold ? this.fonts.bold : this.fonts.regular, color });
  }
  caption(str) {
    this.text(str, M, this.y + 9, 8, false, GRAY);
    this.y += CAP_H;
  }
  async geometry(r) {
    const doc = await this.src.get(r.file);
    const sp = doc.getPage(r.page);
    const box = sp.getCropBox();
    const pad = box.width < 700 ? 26 : 18;
    const x0 = r.cell ? r.x0 : pad;
    const x1 = r.cell ? r.x1 : box.width - pad;
    let scale = Math.min((this.size[0] - 2 * M) / (x1 - x0), r.cell ? 1.15 : 1.25);
    return { doc, sp, box, x0, x1, scale, h: (r.y1 - r.y0) * scale };
  }
  async heightOf(r) {
    return Math.min((await this.geometry(r)).h, this.bottom - (M + 4));
  }
  async stamp(r, x = M) {
    const g = await this.geometry(r);
    let { scale, h } = g;
    const avail = this.bottom - (M + 4);
    if (h > avail) {
      scale *= avail / h;
      h = avail;
    }
    // each source page is embedded once and drawn clipped, so a page cut into several questions
    // is not copied into the output several times
    const emb = await this.src.embedded(this.out, r.file, r.page, g.sp, g.box);
    const H = this.size[1];
    const w = (g.x1 - g.x0) * scale;
    this.page.pushOperators(pushGraphicsState(), rectangle(x, H - this.y - h, w, h), clip(), endPath());
    this.page.drawPage(emb, { x: x - g.x0 * scale, y: H - this.y - (g.box.height - r.y0) * scale, xScale: scale, yScale: scale });
    this.page.pushOperators(popGraphicsState());
    return h;
  }
  /**
   * Writing space like an exam booklet: a ruled box of dotted lines, split over pages when it is long.
   * lines: how many dotted lines (2 per mark).
   */
  writingBox(lines) {
    const PITCH = 24, TOP = 20, BOTTOM = 28;
    while (lines > 0) {
      let fit = Math.floor((this.bottom - this.y - TOP - BOTTOM) / PITCH);
      if (fit < Math.min(2, lines)) {
        this.newPage();
        continue;
      }
      const n = Math.min(fit, lines);
      const h = TOP + n * PITCH + BOTTOM;
      const top = this.size[1] - this.y;
      this.page.drawRectangle({ x: M, y: top - h, width: this.size[0] - 2 * M, height: h, borderColor: rgb(0.25, 0.25, 0.25), borderWidth: 0.8 });
      for (let i = 0; i < n; i++) {
        const yy = top - TOP - (i + 1) * PITCH + 6;
        this.page.drawLine({ start: { x: M + 30, y: yy }, end: { x: this.size[0] - M - 30, y: yy }, thickness: 1.1, color: rgb(0.1, 0.1, 0.1), dashArray: [0.01, 5.2], lineCap: 1 });
      }
      this.y += h + 6;
      lines -= n;
    }
  }
}

/** Largest size (down to min) at which the text fits; truncated with "..." if it still does not. */
function fit(font, str, size, min, width) {
  let s = ansi(str);
  while (size > min && font.widthOfTextAtSize(s, size) > width) size -= 1;
  while (s.length > 4 && font.widthOfTextAtSize(s, size) > width) s = `${s.slice(0, -4).trimEnd()}...`;
  return { s, size };
}

/** Dotted lines after a question: 2 per mark (3 marks if unknown); none for multiple choice, questions that
 *  already have answer lines, or when off. */
const linesFor = (it, o) => (o.space && o.space !== "none" && !it.mcq && !it.lined ? 2 * (it.marks || 3) : 0);
const marksText = (m) => (m ? `  ·  [${m} mark${m === 1 ? "" : "s"}]` : "");

function cover(out, items, o, fonts) {
  let page = out.addPage(PORTRAIT);
  const H = PORTRAIT[1];
  const t = (p, s, x, y, size, bold, color = rgb(0, 0, 0)) => p.drawText(ansi(s), { x, y: H - y, size, font: bold ? fonts.bold : fonts.regular, color });
  const head = fit(fonts.bold, o.title, 24, 14, PORTRAIT[0] - 2 * M - 20);
  t(page, head.s, M + 10, 110, head.size, true);
  const total = items.reduce((n, i) => n + (i.marks || 0), 0);
  t(page, `${items.length} questions${total ? `  ·  ${total} marks` : ""}`, M + 10, 138, 11, false, GRAY);
  if (o.subtitle) t(page, fit(fonts.regular, o.subtitle, 9, 9, PORTRAIT[0] - 2 * M - 20).s, M + 10, 156, 9, false, GRAY);
  t(page, `Compiled ${new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}`, M + 10, o.subtitle ? 170 : 156, 9, false, GRAY);
  let y = 210;
  page.drawLine({ start: { x: M + 10, y: H - y + 14 }, end: { x: PORTRAIT[0] - M - 10, y: H - y + 14 }, thickness: 0.5, color: GRAY });
  items.forEach((it, i) => {
    if (y > H - 60) {
      page = out.addPage(PORTRAIT);
      y = M + 20;
    }
    t(page, `Q${i + 1}`, M + 10, y, 10, true);
    t(page, it.label, M + 46, y, 10, false);
    if (it.marks) t(page, `[${it.marks}]`, PORTRAIT[0] - M - 34, y, 10, false, GRAY);
    y += 18;
  });
}

async function questions(out, items, o, src, fonts) {
  const flow = new Flow(out, PORTRAIT, src, fonts);
  for (const [n, it] of items.entries()) {
    if (!it.regions.length) continue;
    const cap = o.captions === false ? 0 : CAP_H;
    flow.ensure(cap + (await flow.heightOf(it.regions[0])));
    if (cap) flow.caption(`Q${n + 1}  ·  ${it.label}${marksText(it.marks)}`);
    for (const r of it.regions) {
      flow.ensure(await flow.heightOf(r));
      flow.y += (await flow.stamp(r)) + 4;
    }
    const lines = linesFor(it, o);
    if (lines) flow.writingBox(lines);
    flow.y += 10;
  }
}

async function answerKey(out, items, o, src, fonts) {
  const first = items.flatMap((i) => i.answer).find((r) => !r.cell);
  let size = PORTRAIT;
  if (first) {
    const b = (await src.get(first.file)).getPage(first.page).getCropBox();
    if (b.width > b.height) size = LANDSCAPE;
  }
  const state = { started: false, item: null, hdr: null };
  const flow = new Flow(out, size, src, fonts, (f) => {
    if (!state.started) {
      const h = fit(fonts.bold, `Answer key  ·  ${o.title}`, 14, 10, size[0] - 2 * M);
      f.text(h.s, M, f.y + 14, h.size, true);
      f.y += 30;
      state.started = true;
    }
    state.hdr = null;
    state.pendingHeader = state.item?.answerHeader || null;
  });
  const flushHeader = async () => {
    if (state.pendingHeader) {
      flow.y += (await flow.stamp(state.pendingHeader)) + 4;
      state.hdr = state.pendingHeader.file;
      state.pendingHeader = null;
    }
  };
  let grid = [];
  const flushGrid = async () => {
    if (!grid.length) return;
    const colW = Math.max(...grid.map(([, it]) => (it.answer[0].x1 - it.answer[0].x0) * 1.15)) + 28 + 36;
    const cols = Math.max(1, Math.floor((size[0] - 2 * M) / colW));
    flow.ensure(40);
    for (let k = 0; k < grid.length; k += cols) {
      flow.ensure(24);
      for (const [j, [n, it]] of grid.slice(k, k + cols).entries()) {
        const x = M + j * colW;
        flow.text(`Q${n}`, x, flow.y + 12, 9, true);
        await flow.stamp(it.answer[0], x + 28);
      }
      flow.y += 22;
    }
    grid = [];
  };
  for (const [i, it] of items.entries()) {
    const n = i + 1;
    if (it.answer.length === 1 && it.answer[0].cell) {
      grid.push([n, it]);
      continue;
    }
    await flushGrid();
    state.item = it;
    const head = `Q${n}  ·  ${it.label}${marksText(it.marks)}`;
    if (!it.answer.length) {
      flow.ensure(2 * CAP_H);
      flow.caption(head);
      flow.text("Markscheme not available for this question.", M, flow.y + 9, 9, false, rgb(0.7, 0.2, 0.2));
      flow.y += 24;
      continue;
    }
    const needHdr = it.answerHeader && state.hdr !== it.answerHeader.file;
    flow.ensure(CAP_H + (await flow.heightOf(it.answer[0])) + (needHdr ? await flow.heightOf(it.answerHeader) : 0));
    if (needHdr && !state.pendingHeader && state.hdr !== it.answerHeader.file) state.pendingHeader = it.answerHeader;
    await flushHeader();
    flow.caption(head);
    for (const r of it.answer) {
      flow.ensure(await flow.heightOf(r));
      await flushHeader();
      flow.y += (await flow.stamp(r)) + 4;
    }
    flow.y += 8;
  }
  state.item = null;
  await flushGrid();
}

function footers(out, title, fonts) {
  const pages = out.getPages();
  pages.forEach((p, i) => {
    const { width } = p.getSize();
    const label = `${i + 1} / ${pages.length}`;
    p.drawText(fit(fonts.regular, title, 7.5, 7.5, width - 2 * M - 60).s, { x: M, y: 18, size: 7.5, font: fonts.regular, color: GRAY });
    p.drawText(label, { x: width - M - fonts.regular.widthOfTextAtSize(label, 7.5), y: 18, size: 7.5, font: fonts.regular, color: GRAY });
  });
}

const slug = (s) => s.replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 60) || "paper";

async function newDoc(title) {
  const out = await PDFDocument.create();
  out.setTitle(title);
  out.setCreator("piraibqp");
  const fonts = { regular: await out.embedFont(StandardFonts.Helvetica), bold: await out.embedFont(StandardFonts.HelveticaBold) };
  return { out, fonts };
}

/**
 * items: [{label, marks, regions:[{file,page,y0,y1}], answer:[{file,page,y0,y1,cell?,x0?,x1?}], answerHeader}]
 * o: {title, subtitle, outDir, answerKey: appended|separate|none, space: none|lines, cover, captions, file}
 */
export async function build(items, o) {
  fs.mkdirSync(o.outDir, { recursive: true });
  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:]/g, "").replace("T", "-");
  const name = o.file || `${slug(o.title)}_${stamp}`; // o.file: an exact output name (without .pdf)
  let base = path.join(o.outDir, name);
  for (let k = 2; fs.existsSync(`${base}.pdf`); k++) base = path.join(o.outDir, `${name} ${k}`);
  const src = new Sources();
  const outs = [];
  const { out, fonts } = await newDoc(o.title);
  if (o.cover !== false) cover(out, items, o, fonts);
  await questions(out, items, o, src, fonts);
  if (o.answerKey === "appended") await answerKey(out, items, o, src, fonts);
  footers(out, o.title, fonts);
  fs.writeFileSync(`${base}.pdf`, await out.save());
  outs.push(`${base}.pdf`);
  if (o.answerKey === "separate") {
    const k = await newDoc(`${o.title} (answer key)`);
    await answerKey(k.out, items, o, src, k.fonts);
    footers(k.out, `${o.title} (answer key)`, k.fonts);
    fs.writeFileSync(`${base}_answer_key.pdf`, await k.out.save());
    outs.push(`${base}_answer_key.pdf`);
  }
  return outs;
}
