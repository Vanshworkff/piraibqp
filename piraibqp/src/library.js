// The local index: subjects, document listings, syllabus, extracted questions and a small PDF cache.
// Everything here is plain JSON under dataDir(); PDFs are kept only up to a size cap and fetched
// again when a build needs one that was trimmed.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { buildModel, classify } from "./classify.js";
import { findAnswers } from "./extract/markscheme.js";
import { metaFromTitle, pairKey } from "./extract/meta.js";
import { findQuestions } from "./extract/paper.js";
import { openPdf, Pages } from "./pdf.js";
import { readJSON, settings, sub, writeJSON } from "./paths.js";
import { SAFE_SLUG, Site } from "./site.js";
import { parseGuide } from "./syllabus.js";

const DAY = 864e5;
const TOPIC_DAYS = 30; // a subject's topics/subtopics (from its guide)
const LIST_DAYS = 30; // a subject's list of papers (new sessions appear twice a year; "Clear cache" re-reads)
const EXTRACT_VERSION = 3;
const INDEX_VERSION = 3;
const LANGUAGE_COURSE = / (A Literature|A Language and Literature|A1|A2|B|ab initio)$/i;

const fileId = (slug) => {
  if (!SAFE_SLUG.test(slug) || slug.includes("..")) throw new Error(`Unexpected id: ${slug}`);
  return slug;
};

export const isEnglishSubject = (name) => /^english\b/i.test(name) || !LANGUAGE_COURSE.test(name);

const sessionKey = (s) => {
  const m = (s || "").match(/(May|November) (\d{4})/);
  return m ? Number(m[2]) * 2 + (m[1] === "November" ? 1 : 0) : 0;
};
export const sessionYear = (s) => Number((s || "").match(/\d{4}/)?.[0] || 0);
const fresh = (obj, days) => obj && Date.now() - (obj.synced || 0) < days * DAY;

export class Library {
  constructor() {
    this.site = null;
  }

  async browser() {
    if (!this.site) this.site = new Site();
    return this.site;
  }

  async close() {
    await this.site?.close();
    this.site = null;
  }

  // ---------- subjects
  async subjects({ refresh = false } = {}) {
    const file = sub("index", "subjects.json");
    let idx = readJSON(file, null);
    if (refresh || !fresh(idx, 14)) {
      idx = { synced: Date.now(), list: await (await this.browser()).subjects() };
      writeJSON(file, idx);
    }
    return idx.list.filter((s) => isEnglishSubject(s.name)).sort((a, b) => a.name.localeCompare(b.name));
  }

  // ---------- documents of a subject (English only)
  async listing(subject, { refresh = false } = {}) {
    const file = sub("index", "subjects", `${fileId(subject.slug)}.json`);
    let idx = readJSON(file, null);
    if (refresh || !fresh(idx, LIST_DAYS) || idx.v !== INDEX_VERSION) {
      let entries = idx?.raw && !refresh && fresh(idx, LIST_DAYS) ? idx.raw : null;
      if (!entries) {
        try {
          entries = await (await this.browser()).listing(subject.slug);
        } catch (e) {
          if (!idx?.raw) throw e;
          entries = idx.raw; // offline or site busy: use the last list
        }
      }
      idx = { v: INDEX_VERSION, synced: idx?.raw && !refresh && fresh(idx, LIST_DAYS) ? idx.synced : Date.now(), raw: entries,
        entries: entries.map((e) => ({ ...e, meta: metaFromTitle(e.title) })) };
      writeJSON(file, idx);
    }
    return idx.entries.filter((e) => e.meta.language === "English" && e.session);
  }

  /** Question papers (with their markscheme entry) for the chosen levels. */
  papers(entries, levels) {
    const ms = new Map(entries.filter((e) => e.meta.kind === "markscheme").map((e) => [pairKey(e.meta, e.session), e]));
    return entries
      .filter((e) => e.meta.kind === "paper" && (!e.meta.level || levels.includes(e.meta.level)))
      .map((e) => ({ ...e, ms: ms.get(pairKey(e.meta, e.session)) || null }))
      .sort((a, b) => sessionKey(b.session) - sessionKey(a.session) || (a.meta.paper || "").localeCompare(b.meta.paper || ""));
  }

  // ---------- syllabus from the latest English subject guide
  /** maxYear: the newest exam session we have papers for (a guide for exams not yet sat is skipped). */
  async syllabus(subject, { refresh = false, maxYear = 9999 } = {}) {
    const file = sub("index", "syllabus", `${fileId(subject.slug)}.json`);
    const old = readJSON(file, null);
    if (old?.synced && !refresh && fresh(old, TOPIC_DAYS)) return old; // topic index: re-read monthly
    let guide, bytes;
    try {
      guide = await this.latestGuide(subject.name, maxYear, refresh || !!old);
      if (!guide) return old;
      bytes = await (await this.browser()).download(guide.slug);
    } catch (e) {
      if (old) return old; // offline or site busy: yesterday's topics are fine
      throw e;
    }
    const parsed = parseGuide(new Pages(openPdf(bytes)));
    if (!parsed) return old;
    const syl = { synced: Date.now(), guide: guide.title, year: guide.year, themes: parsed.themes.map((t) => ({ ...t, subs: t.subs.map(({ text, ...s }) => s) })), model: buildModel(parsed.themes) };
    writeJSON(file, syl);
    return syl;
  }

  async latestGuide(subjectName, maxYear = 9999, refresh = false) {
    const file = sub("index", "guides", `${subjectName.replace(/[^A-Za-z0-9]+/g, "_")}.json`);
    let idx = readJSON(file, null);
    if (refresh || !fresh(idx, TOPIC_DAYS)) {
      idx = { synced: Date.now(), list: await (await this.browser()).guidesFor(subjectName) };
      writeJSON(file, idx);
    }
    const norm = (s) => s.toLowerCase().replace(/[^a-z]+/g, " ").trim();
    const want = norm(subjectName);
    const cands = idx.list
      .filter((g) => /english/i.test(g.title) && /guide/i.test(g.title) && !/teacher support|tsm/i.test(g.title))
      .filter((g) => norm(g.trail.at(-1) || "") === want || norm(g.title).startsWith(`${want} guide`))
      .map((g) => {
        const year = Number(g.title.match(/guide (\d{4})/i)?.[1] || 0);
        const upd = g.title.match(/update (\w{3})(\d{4})/i);
        const updKey = upd ? Number(upd[2]) * 12 + "janfebmaraprmayjunjulaugsepoctnovdec".indexOf(upd[1].toLowerCase()) / 3 : 0;
        return { ...g, year, updKey };
      })
      .sort((a, b) => b.year - a.year || b.updKey - a.updKey);
    return cands.find((g) => g.year <= maxYear) || cands.at(-1) || null;
  }

  // ---------- PDFs: small LRU cache
  pdfPath(slug) {
    return sub("cache", `${slug === "x" ? "x" : fileId(slug)}.pdf`);
  }

  async pdf(slug) {
    const p = this.pdfPath(slug);
    if (fs.existsSync(p)) {
      const now = new Date();
      fs.utimesSync(p, now, now);
      return p;
    }
    fs.writeFileSync(p, await (await this.browser()).download(slug));
    return p;
  }

  trimCache(keep = new Set()) {
    const cap = settings().cacheMB * 1024 * 1024;
    const dir = path.dirname(this.pdfPath("x"));
    const files = fs.readdirSync(dir).filter((f) => f.endsWith(".pdf"))
      .map((f) => ({ f: path.join(dir, f), ...fs.statSync(path.join(dir, f)) }))
      .sort((a, b) => b.mtimeMs - a.mtimeMs);
    let total = 0;
    for (const x of files) {
      total += x.size;
      if (total > cap && !keep.has(x.f)) fs.rmSync(x.f, { force: true });
    }
  }

  cacheInfo() {
    const dir = path.dirname(this.pdfPath("x"));
    const files = fs.readdirSync(dir).filter((f) => f.endsWith(".pdf"));
    return { files: files.length, mb: files.reduce((n, f) => n + fs.statSync(path.join(dir, f)).size, 0) / 1048576 };
  }

  clearCache() {
    fs.rmSync(path.dirname(this.pdfPath("x")), { recursive: true, force: true });
  }

  // ---------- extraction (cached per document as JSON)
  extracted(slug) {
    const x = readJSON(sub("index", "docs", `${fileId(slug)}.json`), null);
    return x && x.v === EXTRACT_VERSION ? x : null;
  }

  async extract(entry) {
    const have = this.extracted(entry.slug);
    if (have) return have;
    const bytes = fs.readFileSync(await this.pdf(entry.slug));
    const pages = new Pages(openPdf(bytes));
    const out = { v: EXTRACT_VERSION, slug: entry.slug, sha: crypto.createHash("sha256").update(bytes).digest("hex").slice(0, 16) };
    out.sizes = Array.from({ length: pages.n }, (_, i) => [pages.get(i).w, pages.get(i).h]);
    if (entry.meta.kind === "markscheme") out.ms = findAnswers(pages);
    else out.questions = findQuestions(pages);
    writeJSON(sub("index", "docs", `${fileId(entry.slug)}.json`), out);
    return out;
  }

  /**
   * Make sure these documents are extracted (downloading the ones not cached), two at a time.
   * entries: papers or markscheme entries. progress(done, total).
   */
  async prepare(entries, progress = () => {}) {
    const todo = [...new Map(entries.filter(Boolean).filter((e) => !this.extracted(e.slug)).map((e) => [e.slug, e])).values()];
    let done = 0;
    const failed = [];
    let stop = null;
    const worker = async () => {
      while (todo.length && !stop) {
        const e = todo.shift();
        try {
          await this.extract(e);
        } catch (err) {
          if (err?.constructor?.name === "SiteError") stop = err;
          else failed.push({ title: e.title, error: String(err.message || err).split("\n")[0] });
        }
        progress(++done, done + todo.length);
      }
    };
    const total = todo.length;
    await Promise.all([worker(), worker()]);
    if (stop) throw stop;
    this.trimCache();
    return { fetched: total - failed.length, failed };
  }

  /** All questions of the given papers, tagged with syllabus subtopics. */
  /** topicsOf: optional Map(question id -> subtopics) reused between calls (classifying is the slow part). */
  questions(papers, syllabus, topicsOf = new Map()) {
    const out = [];
    // SL papers can only be about SL content: never tag them with HL-only subtopics
    const slCodes = syllabus ? new Set(syllabus.themes.flatMap((t) => t.subs).filter((s) => !s.hl).map((s) => s.code)) : null;
    for (const p of papers) {
      const x = this.extracted(p.slug);
      if (!x) continue;
      const ms = p.ms ? this.extracted(p.ms.slug)?.ms : null;
      const mcq = /^1A?$/.test(p.meta.paper || "") && x.questions.length >= 20 && x.questions.every((q) => !q.marks);
      for (const q of x.questions) {
        const answer = ms ? (ms.cells?.[q.label] ? [{ ...ms.cells[q.label], cell: true }] : ms.rows?.[q.label] || []) : [];
        out.push({
          id: `${p.slug}#${q.label}`,
          mcq: mcq || !!answer[0]?.cell,
          paper: p,
          label: q.label,
          marks: q.marks ?? (mcq ? 1 : null),
          regions: q.regions,
          text: q.text,
          answer,
          answerHeader: ms?.header && answer.length && !answer[0].cell ? ms.header : null,
          topics: topicsOf.get(`${p.slug}#${q.label}`) ?? topicsOf.set(`${p.slug}#${q.label}`, syllabus ? classify(syllabus.model, q.text, p.meta.level === "SL" ? slCodes : null) : []).get(`${p.slug}#${q.label}`),
        });
      }
    }
    return out;
  }
}

export { sessionKey };
