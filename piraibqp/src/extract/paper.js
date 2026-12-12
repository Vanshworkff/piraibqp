// Cut a question paper into verbatim question regions: [{page, y0, y1}] per question.
// Page furniture (header, footer code, "Turn over", continuation markers, blank pages) is
// excluded by trimming the crop rectangles, never by editing content. Deterministic.
export const HEADER_Y = 58;
export const FOOTER_Y = 780;
export const START = /^\s*(\d{1,3})\s*\.(?:\s|$)/;
export const SECTION = /^\s*(Section|Abschnitt|Sección|Partie)\s+[A-Z]\b/i;
const MARKER = /^(\(.*(continu|fortsetz|suite|continú)[\s\S]*\)|Question \d+ continued\.?)\s*$/i;
const BLANK = /(do not write|ne rien écrire|ne pas écrire|nicht beschriften|no escriba)/i;
const MARKS = /\[(\d{1,2})\]/g;
const MAXMARKS = /\[\s*Maximum marks?:\s*(\d{1,3})\s*\]/i;
const PART = /^\s*\(([a-z])\)(?:\s|$)/gm;
const REFS = /^(Disclaimer|Haftungsausschluss|Descargo de responsabilidad|Exclusion de responsabilité|Avertissement)\b/i;
const WORDS = /[A-Za-zÀ-ÿ]{3,}/;

export function isBlankPage(blocks) {
  const body = blocks.filter((b) => b.y0 >= HEADER_Y && b.y0 < FOOTER_Y && (b.text || b.img));
  return body.length > 0 && body.length <= 3 && BLANK.test(body.map((b) => b.text).join(" "));
}

const hasText = (blocks) => blocks.some((b) => b.img || WORDS.test(b.text.replace(/[\x00-\x1f�]/g, " ")));
const isMarker = (b) => !b.img && MARKER.test(b.text) && b.text.length <= 90;

/** fromPage: skip front matter (markschemes start with numbered examiner instructions). */
export function findQuestions(pages, { fromPage = 0 } = {}) {
  const starts = []; // [page, y, label]
  const stops = []; // section headers / end of paper
  let expected = 1;
  for (let p = fromPage; p < pages.n; p++) {
    const { blocks } = pages.get(p);
    if (isBlankPage(blocks)) continue;
    for (const b of [...blocks].sort((a, c) => a.y0 - c.y0)) {
      if (b.img || b.y0 < HEADER_Y || b.y0 >= FOOTER_Y) continue;
      const m = b.text.match(START);
      // the next number in sequence; allow one gap (a scanned copy can lose a number to OCR)
      const n = m ? Number(m[1]) : 0;
      if (m && b.x0 < 62 && (n === expected || (n === expected + 1 && starts.length))) {
        starts.push([p, b.y0, String(n)]);
        expected = n + 1;
      } else if (SECTION.test(b.text) && b.text.length < 60 && starts.length) stops.push([p, b.y0]);
    }
  }
  if (starts.length)
    for (let p = 0; p < pages.n; p++) {
      const ref = pages.get(p).blocks.find((b) => !b.img && REFS.test(b.text) && b.y0 > 60);
      if (ref) {
        stops.push([p, ref.y0]);
        break;
      }
    }
  const bounds = [...starts.map(([p, y]) => [p, y, "q"]), ...stops.map(([p, y]) => [p, y, "s"])].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const questions = [];
  for (const [p0, y0, label] of starts) {
    const idx = bounds.findIndex((b) => b[0] === p0 && b[1] === y0 && b[2] === "q");
    const end = bounds[idx + 1];
    const q = { label, regions: [], marks: null, parts: [], text: "" };
    const last = end ? end[0] : pages.n - 1;
    for (let p = p0; p <= last; p++) {
      const { blocks } = pages.get(p);
      if (p !== p0 && isBlankPage(blocks)) continue;
      let top = p === p0 ? y0 - 3 : HEADER_Y;
      let limit = FOOTER_Y;
      if (end && p === end[0]) limit = end[1] - 3;
      for (const b of blocks) {
        if (b.img || !MARKER.test(b.text) || b.text.length > 90) continue;
        if (b.y0 < 120 && p !== p0) top = Math.max(top, b.y1 + 2);
        else if (b.y0 >= 120) limit = Math.min(limit, b.y0 - 1);
      }
      if (limit - top < 14) continue;
      const inside = blocks.filter((b) => b.y0 >= top - 1 && b.y1 <= limit + 1 && (b.text || b.img) && !isMarker(b));
      if (!inside.length || !hasText(inside)) continue;
      let bottom = Math.max(...inside.map((b) => b.y1), pages.drawingBottom(p, top, limit));
      bottom = Math.min(limit, bottom + 4);
      if (bottom - top < 10) continue;
      q.regions.push({ page: p, y0: top, y1: bottom });
    }
    describe(pages, q);
    if (q.regions.length) questions.push(q);
  }
  return questions;
}

function describe(pages, q) {
  const texts = [];
  let total = 0;
  let max = null;
  for (const r of q.regions) {
    const t = pages.textIn(r.page, r.y0, r.y1);
    texts.push(t);
    for (const m of t.matchAll(MARKS)) total += Number(m[1]);
    const mm = t.match(MAXMARKS);
    if (mm) max = Number(mm[1]);
    for (const m of t.matchAll(PART)) if (m[1] === String.fromCharCode(97 + q.parts.length)) q.parts.push(m[1]);
  }
  q.text = texts.join("\n").replace(/[ \t]*[\x00-\x08\x0b-\x1f�]+[ \t]*/g, " ").trim();
  q.marks = max ?? (total || null);
}
