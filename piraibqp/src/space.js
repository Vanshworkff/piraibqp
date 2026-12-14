// Where writing space goes in a question: after each part that ends in its marks ("[2]", "(3 marks)"),
// so (a), (b)(i), (b)(ii)... each get their own lines. A cut is never made through a diagram or a
// table: that part's space then moves down to the next cut. Deterministic, works on the PDF's layout.
const TAG = /(?:\[\s*(\d{1,2})\s*\]|[[(](\d{1,2}) ?marks?[\])])\s*$/i;

/** The question already has its own answer lines/boxes (as in recent IB papers): add none. */
export const hasAnswerSpace = (pages, regions) => regions.reduce((n, r) => n + pages.answerLines(r.page, r.y0, r.y1), 0) >= 4;

/** Lines of the page whose middle lies in [y0, y1], top to bottom. */
function linesIn(pages, page, y0, y1) {
  const out = [];
  for (const b of pages.get(page).blocks)
    for (const l of b.lines) {
      const mid = (l.y0 + l.y1) / 2;
      if (mid >= y0 && mid <= y1 && l.text.trim()) out.push(l);
    }
  return out.sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);
}

/** A drawing (diagram, table, graph) crosses y on this page. */
function crossesDrawing(pages, page, y) {
  const info = pages.rectsOf(page);
  return info.rects.some(([x0, y0, x1, y1]) => y0 < y - 2 && y1 > y + 2 && y1 - y0 > 8 && x1 - x0 > 2 && y1 - y0 < 0.7 * info.h);
}

/**
 * The question cut after each of its marked parts: [{regions, marks}] (one entry when it cannot be split).
 * regions: the question's crops [{page, y0, y1, ...}], in reading order.
 */
export function partsOf(pages, regions) {
  const cuts = []; // {ri, y, marks}
  regions.forEach((r, ri) => {
    const lines = linesIn(pages, r.page, r.y0, r.y1);
    lines.forEach((l, li) => {
      const m = l.text.trim().match(TAG);
      if (!m) return;
      const marks = Number(m[1] ?? m[2]);
      // just below the tag and every line beside it, above the next line of the question
      const bottom = Math.max(l.y1, ...lines.filter((o) => o.y0 < l.y1 - 1 && o.y1 > l.y0 + 1).map((o) => o.y1));
      const next = lines.slice(li + 1).find((o) => o.y0 >= bottom - 1);
      const y = next ? Math.min(bottom + 3, (bottom + next.y0) / 2) : bottom + 3;
      cuts.push({ ri, y, marks, last: !next });
    });
  });
  if (cuts.length < 2) return [{ regions, marks: cuts[0]?.marks ?? null }];
  const segments = [];
  let cur = { regions: [], marks: 0 };
  let from = { ri: 0, y: regions[0].y0 };
  const close = (ri, y) => {
    for (let i = from.ri; i <= ri; i++) {
      const r = regions[i];
      const y0 = i === from.ri ? from.y : r.y0;
      const y1 = i === ri ? Math.min(y, r.y1) : r.y1;
      if (y1 - y0 >= 6) cur.regions.push({ ...r, y0, y1 });
    }
  };
  for (const [k, c] of cuts.entries()) {
    cur.marks += c.marks;
    const end = k === cuts.length - 1;
    // the last tag closes the question; a cut through a drawing waits for the next tag
    if (end || crossesDrawing(pages, regions[c.ri].page, c.y)) continue;
    close(c.ri, c.y);
    if (cur.regions.length) {
      segments.push(cur);
      cur = { regions: [], marks: 0 };
      from = { ri: c.ri, y: c.y };
    }
  }
  close(regions.length - 1, Infinity);
  if (cur.regions.length) segments.push(cur);
  else if (segments.length) segments.at(-1).marks += cur.marks;
  return segments.length ? segments : [{ regions, marks: cuts.reduce((n, c) => n + c.marks, 0) }];
}
