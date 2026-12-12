// piraibqp: a step-by-step prompt flow, keyboard only.
// subject → level → topics/subtopics → years → papers → how many → answer key / space → folder → PDF
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as p from "@clack/prompts";
import { build } from "./compose.js";
import { Library, sessionKey, sessionYear } from "./library.js";
import { dataDir, PKG_DIR, readJSON, saveSettings, settings } from "./paths.js";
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

async function flow() {
  const cfg = settings();
  const lib = new Library();
  lib.onBrowserDownload = (f) => current?.message(`Downloading headless Chrome, one time only (${Math.round(f * 100)}%)`);
  console.log();
  p.intro(`${bold(" piraibqp ")} ${dim(`v${VERSION}`)}`);
  p.log.message(`Hello! Let's build a practice paper from real IB past-paper questions.\n${dim("Type to filter · ↑↓ move · space select · enter confirm · ctrl+c quit")}`);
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

    // 4. years: latest syllabus first
    let papers = lib.papers(entries, level);
    if (!papers.length) throw new Error(`No English ${level.join("/")} papers are listed for ${subject.name}.`);
    const firstYear = syllabus?.year || 0;
    const sessions = [...new Set(papers.map((e) => e.session))].sort((a, b) => sessionKey(b) - sessionKey(a));
    const latest = sessions.filter((s) => sessionYear(s) >= firstYear);
    const count = (ss) => papers.filter((e) => ss.includes(e.session)).length;
    const yearChoice = ask(await p.select({
      message: "Which exam sessions?",
      options: [
        ...(firstYear && latest.length
          ? [{ value: "latest", label: `Latest syllabus  ${dim(`(${shortSession(latest.at(-1))} onwards · ${count(latest)} papers)`)}` }]
          : []),
        { value: "all", label: `All years  ${dim(`(${sessions.length} sessions · ${papers.length} papers)`)}` },
        { value: "pick", label: "Let me pick" },
      ],
    }));
    let pickedSessions = yearChoice === "latest" ? latest : sessions;
    if (yearChoice === "pick")
      pickedSessions = ask(await p.multiselect({
        message: "Sessions",
        options: sessions.map((s) => ({ value: s, label: s, hint: `${count([s])} papers${sessionYear(s) < firstYear ? " · older syllabus" : ""}` })),
        initialValues: latest.length ? latest : sessions.slice(0, 2),
        maxItems: 14,
        required: true,
      }));
    papers = papers.filter((e) => pickedSessions.includes(e.session));

    // 5. which papers
    const kinds = [...new Set(papers.map((e) => e.meta.paper || "?"))].sort();
    if (kinds.length > 1) {
      const which = ask(await p.multiselect({
        message: "Papers",
        options: kinds.map((k) => ({ value: k, label: `Paper ${k}`, hint: `${papers.filter((e) => (e.meta.paper || "?") === k).length} papers` })),
        initialValues: kinds,
        required: true,
      }));
      papers = papers.filter((e) => which.includes(e.meta.paper || "?"));
    }

    // 6. download what is missing (first time only), extract, tag
    const missing = papers.flatMap((e) => [e, e.ms].filter(Boolean)).filter((e) => !lib.extracted(e.slug)).length;
    if (missing) {
      const bar = p.progress({ style: "heavy", max: missing, size: 28 });
      current = bar;
      bar.start(`Fetching ${missing} PDFs (first time only)`);
      let last = 0;
      const res = await lib.prepare(papers, (done, total, title) => {
        bar.advance(done - last, title ? `Fetching ${done + 1}/${total}  ${dim(title)}` : "Done");
        last = done;
      });
      bar.stop(`Fetched ${res.fetched} PDFs${res.failed.length ? `, ${res.failed.length} failed` : ""}`);
      for (const f of res.failed.slice(0, 5)) p.log.warn(`${f.title}: ${f.error}`);
    }
    let qs = lib.questions(papers, syllabus);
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
    if (!qs.length) {
      p.outro("No questions matched. Try more topics, more sessions or both levels.");
      return;
    }
    const totalMarks = qs.reduce((n, q) => n + (q.marks || 0), 0);

    // 7. how many
    const size = ask(await p.select({
      message: `Found ${bold(qs.length)} questions ${dim(`(${totalMarks} marks)`)}. How long should the paper be?`,
      options: [
        ...[30, 60, 100].filter((m) => m < totalMarks * 0.9).map((m) => ({ value: m, label: `About ${m} marks` })),
        { value: "all", label: `All ${qs.length} questions` },
        { value: "custom", label: "Custom mark total" },
      ],
    }));
    let picked = qs;
    if (size === "custom") {
      const n = Number(ask(await p.text({ message: "Total marks", placeholder: "e.g. 45", validate: (v) => (/^\d+$/.test(v || "") && Number(v) > 0 ? undefined : "A whole number, please") })));
      picked = pickByMarks(qs, n);
    } else if (size !== "all") picked = pickByMarks(qs, size);
    const order = new Map((syllabus?.themes || []).flatMap((t) => t.subs).map((s, i) => [s.code, i]));
    // multiple choice first (like Paper 1A), then written questions; each in syllabus order
    const isMcq = (q) => q.answer[0]?.cell || (q.marks === 1 && /^1A?$/.test(q.paper.meta.paper || ""));
    picked.sort((a, b) => isMcq(b) - isMcq(a) || (order.get(a.topics[0]) ?? 999) - (order.get(b.topics[0]) ?? 999) || sessionKey(b.paper.session) - sessionKey(a.paper.session));

    // 8. layout
    const answerKey = ask(await p.select({
      message: "Answer key",
      initialValue: cfg.answerKey,
      options: [
        { value: "appended", label: "After the questions", hint: "one PDF" },
        { value: "separate", label: "Separate PDF" },
        { value: "none", label: "No answer key" },
      ],
    }));
    const space = ask(await p.select({
      message: "Extra writing space",
      initialValue: cfg.space,
      options: [
        { value: "none", label: "None", hint: "use the answer lines in the original" },
        { value: "per_mark", label: "Lines per mark" },
        { value: "fixed", label: "A fixed block after each question" },
      ],
    }));
    // whole themes read better than long code lists: "Theme A, B2.1, C1.3"
    const topicParts = [];
    for (const th of syllabus?.themes || []) {
      const subs = th.subs.filter((s) => hlOnlyOk || !s.hl).map((s) => s.code);
      const got = subs.filter((c) => chosen?.has(c));
      if (got.length && got.length === subs.length) topicParts.push(th.key.length === 1 ? `Theme ${th.key}` : th.key);
      else topicParts.push(...got);
    }
    const topicNote = topicParts.length > 6 ? `${topicParts.slice(0, 5).join(", ")} +${topicParts.length - 5}` : topicParts.join(", ");
    const title = ask(await p.text({
      message: "Title",
      initialValue: `${subject.name} ${level.join("+")}${topicNote ? ` · ${topicNote}` : ""}`,
      validate: (v) => (v?.trim() ? undefined : "Give it a title"),
    }));
    const home = os.homedir();
    const tilde = (d) => (d.startsWith(home) ? `~${d.slice(home.length)}` : d);
    const outDir = path.resolve(ask(await p.text({
      message: "Save to folder",
      initialValue: tilde(cfg.outDir),
      validate: (v) => (v?.trim() ? undefined : "Where should the PDF go?"),
    })).trim().replace(/^~(?=$|[\\/])/, home));

    // 9. build
    const items = await step("Building the PDF", async (s) => {
      const list = [];
      for (const [i, q] of picked.entries()) {
        s.message(`Preparing question ${i + 1}/${picked.length}`);
        const file = await lib.pdf(q.paper.slug);
        const msFile = q.answer.length ? await lib.pdf(q.paper.ms.slug) : null;
        list.push({
          label: `${subject.name} ${shortPaper(q.paper)} · ${shortSession(q.paper.session)} · Q${q.label}${q.topics[0] ? ` · ${q.topics[0]}` : ""}`,
          marks: q.marks,
          regions: q.regions.map((r) => ({ ...r, file })),
          answer: q.answer.map((r) => ({ ...r, file: msFile })),
          answerHeader: q.answerHeader ? { ...q.answerHeader, file: msFile } : null,
        });
      }
      s.message("Composing");
      const outs = await build(list, { title: title.trim(), subtitle: chosen ? `Topics: ${topicParts.join(", ")}` : "", outDir, answerKey, space });
      return { list, outs };
    }, ({ list }) => `Built ${list.length} questions · ${list.reduce((n, i) => n + (i.marks || 0), 0)} marks`);
    lib.trimCache();
    saveSettings({ subject: subject.slug, answerKey, space, outDir });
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

  piraibqp              start (subject → level → topics → years → PDF)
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
    for (const f of ["subjects.json", "guides.json"]) fs.rmSync(path.join(dataDir(), "index", f), { force: true });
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
    await flow();
  } catch (e) {
    p.log.error(e instanceof SiteError ? e.message : String(e?.stack || e));
    p.outro("Stopped.");
    process.exitCode = 1;
  }
}
