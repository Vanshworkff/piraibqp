// piraibqp: a step-by-step prompt flow, keyboard only.
// subject → level → topics/subtopics → years → papers → how many → answer key / space → folder → PDF
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as p from "@clack/prompts";
import { build } from "./compose.js";
import { findQuestions } from "./extract/paper.js";
import { openPdf, Pages } from "./pdf.js";
import { Library, sessionKey, sessionYear } from "./library.js";
import { dataDir, PKG_DIR, readJSON, saveSettings, settings, sub, writeJSON } from "./paths.js";
import { BASE, SiteError } from "./site.js";

const VERSION = readJSON(path.join(PKG_DIR, "package.json"), {}).version;
const dim = (s) => `\x1b[2m${s}\x1b[22m`;
const bold = (s) => `\x1b[1m${s}\x1b[22m`;
const cyan = (s) => `\x1b[36m${s}\x1b[39m`;

function ask(value) {
  if (p.isCancel(value)) {
    p.cancel("Cancelled.");
    process.exit(0);
  }
  return value;
}

let current = null; // the spinner/progress bar on screen, for browser-download messages

async function step(label, fn, done) {
  const s = p.spinner();
  current = s;
  s.start(label);
  try {
    const r = await fn(s);
    s.stop(typeof done === "function" ? done(r) : done || label);
    return r;
  } catch (e) {
    s.error(label);
    throw e;
  }
}

const shortPaper = (e) => `P${e.meta.paper || "?"}${e.meta.tz ? ` ${e.meta.tz}` : ""} ${e.meta.level || ""}`.trim();
const shortSession = (s) => s.replace("November", "Nov");
const shuffle = (a) => {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

/** Pick questions up to a mark target, spreading over the chosen subtopics. */
function pickByMarks(qs, target) {
  const byTopic = new Map();
  for (const q of shuffle([...qs])) {
    const k = q.topics[0] || "?";
    if (!byTopic.has(k)) byTopic.set(k, []);
    byTopic.get(k).push(q);
  }
  const lanes = [...byTopic.values()];
  const out = [];
  let total = 0;
  while (lanes.some((l) => l.length) && total < target) {
    for (const lane of lanes) {
      const i = lane.findIndex((q) => total + (q.marks || 1) <= target * 1.1);
      if (i < 0) {
        lane.length = 0;
        continue;
      }
      const [q] = lane.splice(i, 1);
      out.push(q);
      total += q.marks || 1;
      if (total >= target) break;
    }
  }
  return out;
}

function openFile(file) {
  // no shell involved: the path is passed as a single argument
  const cmd = process.platform === "darwin" ? "open" : process.platform === "win32" ? "explorer.exe" : "xdg-open";
  const child = spawn(cmd, [file], { detached: true, stdio: "ignore" });
  child.on("error", () => p.log.warn(`Could not open it automatically: ${file}`));
  child.unref();
}

const home = os.homedir();
const tilde = (d) => (d.startsWith(home) ? `~${d.slice(home.length)}` : d);
const untilde = (d) => path.resolve(d.trim().replace(/^~(?=$|[\\/])/, home));

// ---------- questions used in the last 2 hours are not picked again (while there are others)
const RECENT_MS = 2 * 60 * 60 * 1000;
const recentFile = () => sub("index", "recent.json");
function recentIds() {
  const now = Date.now();
  const all = readJSON(recentFile(), {});
  return new Set(Object.entries(all).filter(([, t]) => now - t < RECENT_MS).map(([k]) => k));
}
function rememberUsed(ids) {
  const now = Date.now();
  const all = Object.fromEntries(Object.entries(readJSON(recentFile(), {})).filter(([, t]) => now - t < RECENT_MS));
  for (const id of ids) all[id] = now;
  writeJSON(recentFile(), all);
}
const qid = (q) => `${q.paper.slug}#${q.label}`;

async function main_menu() {
  console.log();
  p.intro(`${bold(" piraibqp ")} ${dim(`v${VERSION}`)}`);
  p.log.message(`Hello! Build a practice paper from real IB past-paper questions, or add writing space to your own PDFs.\n${dim("↑↓ move · enter confirm · ? settings · ctrl+c quit")}`);
  for (;;) {
    // "?" opens the settings from the menu
    const ac = new AbortController();
    const onKey = (ch) => ch === "?" && ac.abort();
    process.stdin.on("keypress", onKey);
    let choice;
    try {
      choice = await p.select({
        message: "What would you like to do?",
        signal: ac.signal,
        options: [
          { value: "build", label: "Build a practice paper", hint: "real past-paper questions + answer key" },
          { value: "space", label: "Add writing space to PDFs", hint: "your own question papers" },
          { value: "settings", label: "Settings", hint: "?" },
        ],
      });
    } finally {
      process.stdin.off("keypress", onKey);
    }
    if (ac.signal.aborted || choice === "settings") {
      await settingsMenu();
      continue;
    }
    ask(choice);
    return choice === "build" ? flow() : spaceFlow();
  }
}

async function settingsMenu() {
  for (;;) {
    const cfg = settings();
    const lib = new Library();
    const c = lib.cacheInfo();
    const key = { appended: "after the questions", separate: "separate PDF", none: "off" };
    const pick = await p.select({
      message: "Settings",
      options: [
        { value: "outDir", label: "Save papers to", hint: tilde(cfg.outDir) },
        { value: "writingSpace", label: "Writing space", hint: cfg.writingSpace ? "on · 2 dotted lines per mark" : "off" },
        { value: "answerKey", label: "Answer key", hint: key[cfg.answerKey] },
        { value: "clear", label: "Clear cache", hint: `${c.files} PDFs, ${c.mb.toFixed(0)} MB, and saved topic lists` },
        { value: "back", label: "Back" },
      ],
    });
    if (p.isCancel(pick) || pick === "back") return;
    if (pick === "outDir") {
      const v = await p.text({ message: "Save papers to", initialValue: tilde(cfg.outDir), validate: (x) => (x?.trim() ? undefined : "Give a folder") });
      if (!p.isCancel(v)) saveSettings({ outDir: untilde(v) });
    } else if (pick === "writingSpace") {
      saveSettings({ writingSpace: !cfg.writingSpace });
    } else if (pick === "answerKey") {
      const v = await p.select({ message: "Answer key", initialValue: cfg.answerKey, options: Object.entries(key).map(([value, label]) => ({ value, label })) });
      if (!p.isCancel(v)) saveSettings({ answerKey: v });
    } else if (pick === "clear") {
      const ok = await p.confirm({ message: "Delete cached PDFs, extracted questions and topic lists? They are downloaded again when needed.", initialValue: false });
      if (ok === true) {
        lib.clearCache();
        for (const d of ["docs", "subjects", "syllabus", "guides"]) fs.rmSync(path.join(dataDir(), "index", d), { recursive: true, force: true });
        fs.rmSync(path.join(dataDir(), "index", "subjects.json"), { force: true });
        fs.rmSync(recentFile(), { force: true });
        p.log.success("Cache cleared.");
      }
    }
  }
}

/** The question already has its own answer lines/boxes (as in recent IB papers): add none. */
const hasAnswerSpace = (pages, regions) => regions.reduce((n, r) => n + pages.answerLines(r.page, r.y0, r.y1), 0) >= 4;

/** Paths typed or dragged into the terminal: quoted, backslash-escaped, several per line. */
function parsePaths(input) {
  const out = [];
  const re = /"([^"]+)"|'([^']+)'|((?:\\.|[^\s])+)/g;
  for (const m of input.matchAll(re)) out.push((m[1] ?? m[2] ?? m[3].replace(/\\(.)/g, "$1")).trim());
  return out.filter(Boolean).map(untilde);
}

async function spaceFlow() {
  const raw = ask(await p.text({
    message: "PDF file(s) or a folder",
    placeholder: "drag files or a folder here, then press enter",
    validate: (v) => {
      const ps = parsePaths(v || "");
      if (!ps.length) return "Give a PDF or a folder";
      const bad = ps.find((x) => !fs.existsSync(x));
      return bad ? `Not found: ${bad}` : undefined;
    },
  }));
  let files = [];
  for (const x of parsePaths(raw)) {
    if (fs.statSync(x).isDirectory()) {
      const pdfs = fs.readdirSync(x).filter((f) => f.toLowerCase().endsWith(".pdf")).sort();
      if (!pdfs.length) p.log.warn(`No PDFs in ${tilde(x)}`);
      else if (pdfs.length === 1) files.push(path.join(x, pdfs[0]));
      else
        files.push(...ask(await p.multiselect({
          message: `PDFs in ${tilde(x)}`,
          options: pdfs.map((f) => ({ value: path.join(x, f), label: f })),
          initialValues: pdfs.map((f) => path.join(x, f)),
          maxItems: 14,
          required: true,
        })));
    } else if (x.toLowerCase().endsWith(".pdf")) files.push(x);
    else p.log.warn(`Not a PDF, skipped: ${tilde(x)}`);
  }
  if (!files.length) return p.outro("Nothing to do.");
  const made = [];
  const s = p.spinner();
  s.start("Adding writing space");
  for (const [i, file] of files.entries()) {
    s.message(`Adding writing space  ${dim(`${i + 1}/${files.length} · ${path.basename(file)}`)}`);
    try {
      const pages = new Pages(openPdf(fs.readFileSync(file)));
      const qs = findQuestions(pages);
      if (!qs.length) {
        p.log.warn(`${path.basename(file)}: no numbered questions found ("1.", "2." in the margin), skipped.`);
        continue;
      }
      // multiple-choice questions (options A-D, no marks) get no lines
      const items = qs.map((q) => ({
        label: "",
        marks: q.marks,
        mcq: !q.marks && /(^|\n)\s*A\.?\s[\s\S]*\n\s*B\.?\s[\s\S]*\n\s*C\.?\s/.test(q.text),
        lined: hasAnswerSpace(pages, q.regions),
        regions: q.regions.map((r) => ({ ...r, file })),
        answer: [],
      }));
      const name = path.basename(file).replace(/\.pdf$/i, "");
      const [out] = await build(items, { title: name, file: `${name} (writing space)`, outDir: path.dirname(file), answerKey: "none", space: "lines", cover: false, captions: false });
      made.push(out);
    } catch (e) {
      p.log.warn(`${path.basename(file)}: ${String(e.message || e).split("\n")[0]}`);
    }
  }
  s.stop(`Added writing space to ${made.length} of ${files.length} PDF${files.length > 1 ? "s" : ""}`);
  if (!made.length) return p.outro("Nothing was made.");
  p.note(made.map((f) => cyan(f)).join("\n"), "Saved next to the originals");
  if (ask(await p.confirm({ message: made.length > 1 ? "Open the first one now?" : "Open it now?", initialValue: true }))) openFile(made[0]);
  p.outro("Good luck!");
}

async function flow() {
  const cfg = settings();
  const lib = new Library();
  lib.onBrowserDownload = (f) => current?.message(`Downloading headless Chrome, one time only (${Math.round(f * 100)}%)`);
  try {
    // 1. subject
    const subjects = await step("Loading subjects", () => lib.subjects(), (l) => `${l.length} subjects`);
    const subject = ask(await p.autocomplete({
      message: "Subject",
      placeholder: "start typing, e.g. bio",
      maxItems: 10,
      options: subjects.map((s) => ({ value: s, label: s.name })),
      initialValue: subjects.find((s) => s.slug === cfg.subject),
    }));

    // 2. level
    const level = ask(await p.select({
      message: "Level",
      options: [
        { value: ["HL"], label: "HL" },
        { value: ["SL"], label: "SL" },
        { value: ["HL", "SL"], label: "SL + HL" },
      ],
      initialValue: undefined,
    }));
    const hlOnlyOk = level.includes("HL");

    // 3. topics / subtopics from the latest guide
    const [entries, syllabus] = await step(`Indexing ${subject.name}`, async (s) => {
      const e = await lib.listing(subject);
      s.message(`Reading the latest ${subject.name} guide`);
      let syl = null;
      try {
        syl = await lib.syllabus(subject, { maxYear: Math.max(0, ...e.map((x) => sessionYear(x.session))) });
      } catch (err) {
        if (err instanceof SiteError) throw err;
      }
      return [e, syl];
    }, ([e, syl]) => `${subject.name}: ${e.length} English documents${syl ? ` · syllabus from ${syl.guide.replace(/\.pdf$/i, "")}` : ""}`);

    let chosen = null;
    if (syllabus?.themes?.length) {
      const groups = {};
      for (const th of syllabus.themes) {
        const subs = th.subs.filter((s) => hlOnlyOk || !s.hl);
        if (!subs.length) continue;
        groups[`${th.key}${th.name ? `  ${th.name}` : ""}`] = subs.map((s) => ({
          value: s.code,
          label: `${s.code}  ${s.name}`,
          hint: s.hl && level.length > 1 ? "HL only" : undefined,
        }));
      }
      chosen = new Set(ask(await p.groupMultiselect({
        message: "Topics / subtopics  " + dim("(select a topic to take all of its subtopics)"),
        options: groups,
        maxItems: 16,
        required: true,
      })));
    } else {
      p.log.warn(`No topic list could be read from the ${subject.name} guide, so questions are not filtered by topic.`);
    }

    // 4. how many marks, how long
    const marks = Number(ask(await p.text({
      message: "How many marks?",
      placeholder: "e.g. 40",
      initialValue: String(cfg.marks || 40),
      validate: (v) => (/^\d+$/.test(v?.trim() || "") && Number(v) > 0 && Number(v) <= 400 ? undefined : "A whole number from 1 to 400"),
    })).trim());
    const minutes = Number(ask(await p.text({
      message: `Duration in minutes  ${dim("(2 min per mark; type to change)")}`,
      initialValue: String(marks * 2),
      validate: (v) => (/^\d+$/.test(v?.trim() || "") && Number(v) > 0 ? undefined : "A whole number of minutes"),
    })).trim());
    const outDir = untilde(ask(await p.text({
      message: "Save to folder",
      initialValue: tilde(cfg.outDir),
      validate: (v) => (v?.trim() ? undefined : "Where should the PDF go?"),
    })));

    // 5. find questions: newest sessions of the current syllabus first, fetching only until there are enough
    let papers = lib.papers(entries, level);
    if (!papers.length) throw new Error(`No English ${level.join("/")} papers are listed for ${subject.name}.`);
    const firstYear = syllabus?.year || 0;
    const thisSyllabus = papers.filter((e) => sessionYear(e.session) >= firstYear);
    if (thisSyllabus.length) papers = thisSyllabus;
    const sessions = [...new Set(papers.map((e) => e.session))].sort((a, b) => sessionKey(b) - sessionKey(a));
    const match = (list) => {
      let qs = lib.questions(list, syllabus);
      if (chosen) qs = qs.filter((q) => q.topics.some((t) => chosen.has(t)));
      if (level.length > 1) {
        const seen = new Set();
        qs = qs.filter((q) => {
          const k = q.text.replace(/\s+/g, " ").slice(0, 400);
          if (seen.has(k)) return false;
          seen.add(k);
          return true;
        });
      }
      return qs;
    };
    const want = Math.max(marks * 2, marks + 20); // enough to choose from and spread over topics
    let used = [];
    let qs = [];
    const failed = [];
    const bar = p.spinner();
    current = bar;
    bar.start("Finding questions");
    for (const [i, ses] of sessions.entries()) {
      const batch = papers.filter((e) => e.session === ses);
      used = used.concat(batch);
      const res = await lib.prepare(batch, (done, total, t) => {
        if (t) bar.message(`Finding questions  ${dim(`${ses} · paper ${done + 1}/${total} · session ${i + 1}/${sessions.length}`)}`);
      });
      failed.push(...res.failed);
      qs = match(used);
      if (qs.reduce((n, q) => n + (q.marks || 1), 0) >= want) break;
    }
    const found = qs.reduce((n, q) => n + (q.marks || 1), 0);
    bar.stop(`Found ${qs.length} matching questions (${found} marks)`);
    if (failed.length) p.log.warn(`${failed.length} PDF${failed.length > 1 ? "s" : ""} could not be read and were skipped (${failed[0].title}: ${failed[0].error})`);
    if (!qs.length) {
      p.outro("No questions matched. Try more topics or both levels.");
      return;
    }
    if (found < marks) p.log.warn(`Only ${found} marks of questions match these topics, so the paper is shorter than ${marks}.`);
    // questions from the last 2 hours' papers only if there are not enough others
    const recent = recentIds();
    const fresh = qs.filter((q) => !recent.has(qid(q)));
    const freshMarks = fresh.reduce((n, q) => n + (q.marks || 1), 0);
    const picked = freshMarks >= marks ? pickByMarks(fresh, marks) : [...fresh, ...pickByMarks(qs.filter((q) => recent.has(qid(q))), marks - freshMarks)];
    const order = new Map((syllabus?.themes || []).flatMap((t) => t.subs).map((s, i) => [s.code, i]));
    // multiple choice first (like Paper 1A), then written questions; each in syllabus order
    const isMcq = (q) => !!(q.answer[0]?.cell || (q.marks === 1 && /^1A?$/.test(q.paper.meta.paper || "")));
    picked.sort((a, b) => isMcq(b) - isMcq(a) || (order.get(a.topics[0]) ?? 999) - (order.get(b.topics[0]) ?? 999) || sessionKey(b.paper.session) - sessionKey(a.paper.session));

    // whole themes read better than long code lists: "Theme A, B2.1, C1.3"
    const topicParts = [];
    for (const th of syllabus?.themes || []) {
      const subs = th.subs.filter((s) => hlOnlyOk || !s.hl).map((s) => s.code);
      const got = subs.filter((c) => chosen?.has(c));
      if (got.length && got.length === subs.length) topicParts.push(th.key.length === 1 ? `Theme ${th.key}` : th.key);
      else topicParts.push(...got);
    }
    const topicNote = topicParts.length > 6 ? `${topicParts.slice(0, 5).join(", ")} +${topicParts.length - 5}` : topicParts.join(", ");
    const title = `${subject.name} ${level.join("+")}${topicNote ? ` · ${topicNote}` : ""}`;
    const answerKey = cfg.answerKey;
    const space = cfg.writingSpace ? "lines" : "none";

    // 9. build
    const items = await step("Building the PDF", async (s) => {
      const list = [];
      const opened = new Map();
      for (const [i, q] of picked.entries()) {
        s.message(`Preparing question ${i + 1}/${picked.length}`);
        const file = await lib.pdf(q.paper.slug);
        if (space !== "none" && !opened.has(file)) opened.set(file, new Pages(openPdf(fs.readFileSync(file))));
        const msFile = q.answer.length ? await lib.pdf(q.paper.ms.slug) : null;
        list.push({
          label: `${subject.name} ${shortPaper(q.paper)} · ${shortSession(q.paper.session)} · Q${q.label}${q.topics[0] ? ` · ${q.topics[0]}` : ""}`,
          marks: q.marks,
          mcq: isMcq(q),
          lined: space !== "none" && hasAnswerSpace(opened.get(file), q.regions),
          regions: q.regions.map((r) => ({ ...r, file })),
          answer: q.answer.map((r) => ({ ...r, file: msFile })),
          answerHeader: q.answerHeader ? { ...q.answerHeader, file: msFile } : null,
        });
      }
      s.message("Composing");
      const total = list.reduce((n, i) => n + (i.marks || 0), 0);
      const outs = await build(list, { title, subtitle: `${chosen ? `Topics: ${topicParts.join(", ")}  ·  ` : ""}${total} marks  ·  ${minutes} minutes`, outDir, answerKey, space });
      return { list, outs };
    }, ({ list }) => `Built ${list.length} questions · ${list.reduce((n, i) => n + (i.marks || 0), 0)} marks`);
    lib.trimCache();
    rememberUsed(picked.map(qid));
    saveSettings({ subject: subject.slug, marks, outDir });
    p.note(items.outs.map((f) => cyan(f)).join("\n"), "Saved");
    const open = ask(await p.confirm({ message: "Open it now?", initialValue: true }));
    if (open) openFile(items.outs[0]);
    p.outro("Good luck!");
  } finally {
    await lib.close();
  }
}

function help() {
  console.log(`piraibqp ${VERSION}: build IB practice papers from real past-paper questions

  piraibqp              start: build a practice paper, or add writing space to PDFs (? for settings)
  piraibqp refresh      re-read the subject list and guides from the site
  piraibqp cache        show the PDF cache;  piraibqp cache clear  empties it
  piraibqp where        show where piraibqp keeps its index and cache
  piraibqp setup        check for a browser; download the small headless Chrome if none (--force to redo)
  piraibqp --version

Site: ${BASE}   (set PIRAIBQP_SITE to change)    Data: PIRAIBQP_HOME or the package's data folder`);
}

export async function main(argv) {
  const [cmd, arg] = argv;
  if (cmd === "--version" || cmd === "-v") return console.log(VERSION);
  if (cmd === "--help" || cmd === "-h" || cmd === "help") return help();
  if (cmd === "where") return console.log(dataDir());
  if (cmd === "setup") {
    const { cachedShell, downloadShell, shellInfo, systemBrowsers } = await import("./browser.js");
    const sys = systemBrowsers();
    const have = cachedShell();
    if (arg !== "--force") {
      if (have) return console.log(`Headless Chrome ready: ${have}`);
      if (sys.length) return console.log(`Nothing to download: piraibqp will use ${sys[0]}`);
    }
    process.stdout.write(`Downloading headless Chrome ${shellInfo().build} into ${shellInfo().dir} ... `);
    let shown = -1;
    const exe = await downloadShell((f) => {
      const pct = Math.floor(f * 10) * 10;
      if (pct !== shown) process.stdout.write(`${(shown = pct)}% `);
    });
    return console.log(`\nReady: ${exe}`);
  }
  if (cmd === "cache") {
    const lib = new Library();
    if (arg === "clear") lib.clearCache();
    const c = lib.cacheInfo();
    return console.log(`${c.files} cached PDFs, ${c.mb.toFixed(1)} MB (cap ${settings().cacheMB} MB) in ${dataDir()}`);
  }
  if (cmd === "refresh") {
    fs.rmSync(path.join(dataDir(), "index", "subjects.json"), { force: true });
    fs.rmSync(path.join(dataDir(), "index", "guides"), { recursive: true, force: true });
    fs.rmSync(path.join(dataDir(), "index", "subjects"), { recursive: true, force: true });
    fs.rmSync(path.join(dataDir(), "index", "syllabus"), { recursive: true, force: true });
    return console.log("Index cleared; it is rebuilt from the site on the next run.");
  }
  if (cmd) {
    help();
    process.exitCode = 1;
    return;
  }
  if (!process.stdin.isTTY) {
    console.error("piraibqp is interactive: run it in a terminal.");
    process.exitCode = 1;
    return;
  }
  try {
    await main_menu();
  } catch (e) {
    p.log.error(e instanceof SiteError || !process.env.DEBUG ? String(e?.message || e) : String(e?.stack || e));
    if (!(e instanceof SiteError)) p.log.message(dim("Run with DEBUG=1 for details, or report it at https://github.com/hxous11/piraibqp/issues"));
    p.outro("Stopped.");
    process.exitCode = 1;
  }
}
