// Thin layer over MuPDF (WASM): page geometry, text blocks/lines and drawing extents,
// all in top-left-origin points like PyMuPDF.
import * as mupdf from "mupdf";

mupdf.setLog?.({ warning() {}, error() {} }); // font/ActualText chatter from real-world PDFs

export function openPdf(bytes) {
  return mupdf.Document.openDocument(bytes, "application/pdf");
}

export class Pages {
  constructor(doc) {
    this.doc = doc;
    this.n = doc.countPages();
    this._cache = new Map();
  }

  /** {w, h, blocks:[{x0,y0,x1,y1,text,img,lines:[{x0,y0,x1,y1,text,size,bold}]}]} */
  get(i) {
    if (this._cache.has(i)) return this._cache.get(i);
    const page = this.doc.loadPage(i);
    const [bx0, by0, bx1, by1] = page.getBounds();
    const st = JSON.parse(page.toStructuredText("preserve-images").asJSON());
    const blocks = [];
    for (const b of st.blocks) {
      const box = { x0: b.bbox.x, y0: b.bbox.y, x1: b.bbox.x + b.bbox.w, y1: b.bbox.y + b.bbox.h };
      if (b.type === "image") {
        blocks.push({ ...box, text: "", img: true, lines: [] });
        continue;
      }
      const lines = (b.lines || []).map((l) => ({
        x0: l.bbox.x, y0: l.bbox.y, x1: l.bbox.x + l.bbox.w, y1: l.bbox.y + l.bbox.h,
        text: l.text || "", size: l.font?.size || 0, bold: l.font?.weight === "bold" || /bold/i.test(l.font?.name || ""),
      }));
      blocks.push({ ...box, text: lines.map((l) => l.text.trim()).join("\n").trim(), img: false, lines });
    }
    const info = { w: bx1 - bx0, h: by1 - by0, blocks, page };
    this._cache.set(i, info);
    return info;
  }

  /** Lowest y of vector drawings / images between top and limit (diagrams with no text under them). */
  drawingBottom(i, top, limit) {
    const info = this.get(i);
    if (!info.rects) {
      const rects = [];
      const add = (b) => b && rects.push(b);
      const dev = new mupdf.Device({
        fillPath: (p, _e, ctm) => add(p.getBounds(null, ctm)),
        strokePath: (p, s, ctm) => add(p.getBounds(s, ctm)),
        fillImage: (_img, m) => {
          const xs = [m[4], m[0] + m[4], m[2] + m[4], m[0] + m[2] + m[4]];
          const ys = [m[5], m[1] + m[5], m[3] + m[5], m[1] + m[3] + m[5]];
          add([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]);
        },
      });
      try {
        info.page.run(dev, mupdf.Matrix.identity);
      } catch {}
      dev.close();
      info.rects = rects;
    }
    let best = 0;
    for (const [x0, y0, x1, y1] of info.rects)
      if (y0 >= top - 1 && y1 <= limit && y1 - y0 < 0.7 * info.h && x1 - x0 > 2) best = Math.max(best, y1);
    return best;
  }

  /** Text of the lines whose middle lies in [y0, y1]. */
  textIn(i, y0, y1) {
    const out = [];
    for (const b of this.get(i).blocks)
      for (const l of b.lines) {
        const mid = (l.y0 + l.y1) / 2;
        if (mid >= y0 && mid <= y1) out.push(l.text);
      }
    return out.join("\n");
  }
}
