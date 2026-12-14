// Language acquisition papers (Language B, ab initio). They are not cut into single questions:
//  - reading: the question booklet and the text booklet are cut into the same sections ("Texte A",
//    "Text B", "Texto C"...), and a section of questions always travels with its text;
//  - writing: the whole task page ("complete one task") is one item, and the markscheme's
//    assessment criteria are its answer key.
// Language-neutral: a section heading is any short word + letter in the left margin ("Texte A",
// "Testo B", "文章 C") that runs A, B, C... in page order. Deterministic, verbatim crops only.
import { FOOTER_Y, HEADER_Y, isBlankPage } from "./paper.js";

const REFS = /^(Disclaimer|References|Haftungsausschluss|Descargo de responsabilidad|Exclusion de responsabilité|Avertissement|Advertencia)\b/i;
const COPYRIGHT = /All rights reserved|Tous droits réservés|Todos los derechos reservados/i;
const COVER = /Instructions to candidates|Instructions destinées aux candidats|Instrucciones para los alumnos|(SIMPLIFIED|TRADITIONAL) VERSION|\d+ pages\/páginas/i;
const HEADING = /^([^\s\d.()[\]]{2,14}?)\s*([A-H])(?=$|\s*[—–:\-]|\s+\S)/u;
const CJK_HEADING = /^《?\s*(文章|篇章|課文|课文|テキスト|텍스트|본문)\s*([一二三四五六七八1-8A-H])\s*》?/u;
const CJK_KEY = { 一: "A", 二: "B", 三: "C", 四: "D", 五: "E", 六: "F", 七: "G", 八: "H" };
const WORDS = /\p{L}{2,}/u;

const footerY = (pg) => (pg.h > 700 ? FOOTER_Y : pg.h - 40);
const bodyLines = (pg) =>
  pg.blocks.flatMap((b) => b.lines).filter((l) => l.y0 >= HEADER_Y && l.y0 < footerY(pg) && l.text.trim());

/** The first page that starts the references / disclaimer (nothing after it is paper content). */
function refsAt(pages) {
  for (let p = 0; p < pages.n; p++) {
    const l = bodyLines(pages.get(p)).find((x) => REFS.test(x.text.trim()));
    if (l) return { p, y: l.y0 };
  }
  return { p: pages.n, y: 0 };
}

/** Crop of everything between top and limit on a page (trimmed to its content), or null if empty. */
function cropOf(pages, p, top, limit) {
  const pg = pages.get(p);
  const inside = pg.blocks.filter((b) => b.y0 >= top - 1 && b.y1 <= limit + 1 && (b.img || b.text.trim()));
  if (!inside.length || !inside.some((b) => b.img || WORDS.test(b.text))) return null;
  const y0 = Math.max(top, Math.min(...inside.map((b) => b.y0)) - 3);
  const y1 = Math.min(limit, Math.max(...inside.map((b) => b.y1), pages.drawingBottom(p, top, limit)) + 4);
  return y1 - y0 >= 10 ? { page: p, y0, y1 } : null;
}

/**
 * Sections of a booklet or markscheme: [{key: "A", title, regions: [{page, y0, y1}], text}], or [] when the
 * document has no lettered sections.
 */
export function findSections(pages, { fromPage = 0 } = {}) {
  const stop = refsAt(pages);
  const cands = [];
  for (let p = fromPage; p <= Math.min(stop.p, pages.n - 1); p++) {
    const pg = pages.get(p);
    for (const l of bodyLines(pg)) {
      if (p === stop.p && l.y0 >= stop.y) continue;
      const t = l.text.trim();
      if (t.length > 90 || l.x0 >= 90) continue;
      const m = t.match(HEADING);
      const c = !m && t.match(CJK_HEADING);
      if (m) cands.push({ word: m[1].toLowerCase(), key: m[2], p, y: l.y0, title: t });
      else if (c) cands.push({ word: c[1], key: CJK_KEY[c[2]] || (/\d/.test(c[2]) ? String.fromCharCode(64 + Number(c[2])) : c[2]), p, y: l.y0, title: t });
    }
  }
  // the heading word whose letters run A, B, C... in page order
  // (a booklet printed twice, e.g. simplified and traditional Chinese, starts again at A: the run ends there)
  let best = [];
  let after = null;
  for (const word of new Set(cands.map((c) => c.word))) {
    const run = [];
    let end = null;
    for (const c of cands.filter((x) => x.word === word)) {
      if (c.key === String.fromCharCode(65 + run.length)) run.push(c);
      else if (c.key === "A" && run.length >= 2) {
        end = c;
        break;
      }
    }
    if (run.length >= 2 && run.length > best.length) [best, after] = [run, end];
  }
  return best.map((h, i) => {
    const next = best[i + 1] || after || { p: stop.p, y: stop.p < pages.n ? stop.y : Infinity };
    const regions = [];
    const texts = [];
    for (let p = h.p; p <= Math.min(next.p, pages.n - 1); p++) {
      const pg = pages.get(p);
      if (p !== h.p && isBlankPage(pg.blocks)) continue;
      if (p !== h.p && COVER.test(bodyLines(pg).map((l) => l.text).join(" "))) break; // a second copy of the booklet starts
      const top = p === h.p ? h.y - 3 : HEADER_Y;
      const limit = p === next.p ? Math.min(next.y - 3, footerY(pg)) : footerY(pg);
      if (limit - top < 12) continue;
      const r = cropOf(pages, p, top, limit);
      if (r) {
        regions.push(r);
        texts.push(pages.textIn(p, r.y0, r.y1));
      }
    }
    return { key: h.key, title: h.title.replace(/\s+/g, " "), regions, text: texts.join("\n") };
  }).filter((s) => s.regions.length);
}

/** Every content page from `fromPage`, cut to its content (no cover, copyright, blank or reference pages). */
export function contentRegions(pages, { fromPage = 0 } = {}) {
  const stop = refsAt(pages);
  const out = [];
  for (let p = fromPage; p <= Math.min(stop.p, pages.n - 1); p++) {
    const pg = pages.get(p);
    if (isBlankPage(pg.blocks)) continue;
    const text = bodyLines(pg).map((l) => l.text).join(" ");
    if (COPYRIGHT.test(text) || COVER.test(text) || !WORDS.test(text)) continue;
    const limit = p === stop.p ? stop.y - 3 : footerY(pg);
    const r = cropOf(pages, p, HEADER_Y, limit);
    if (r) out.push(r);
  }
  return out;
}

/**
 * Lines of writing space for a writing paper, from its word limits ("between 450 and 600 words", "70–150
 * palabras"): about 10 handwritten words (or 22 characters) per line, summed over its sections.
 */
export function linesForWords(text, level) {
  const t = (text || "").replace(/\s+/g, " ");
  const limits = [...t.matchAll(/(\d{2,3})\s*(?:-|–|—|and|et|y|und|e|en|og|och|ja|à|a|bis|to|al|～|~|至|到)\s*(\d{2,4})\s*(\p{L}+)/giu)]
    .map((m) => ({ hi: Number(m[2]), chars: /^(字|자|文字|characters?|caract)/i.test(m[3]) }))
    .filter((m) => m.hi >= 40 && m.hi <= 1500);
  if (!limits.length) return level === "HL" ? 60 : 45;
  const lines = limits.reduce((n, m) => n + (m.chars ? m.hi / 22 : m.hi / 10), 0);
  return Math.max(20, Math.min(100, Math.round(lines)));
}
