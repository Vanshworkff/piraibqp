import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { PDFDocument, StandardFonts } from "pdf-lib";

process.env.PIRAIBQP_HOME = fs.mkdtempSync(path.join(os.tmpdir(), "piraibqp-test-"));
const { metaFromTitle, pairKey } = await import("../src/extract/meta.js");
const { isEnglishSubject } = await import("../src/library.js");
const { findQuestions } = await import("../src/extract/paper.js");
const { findAnswers } = await import("../src/extract/markscheme.js");
const { openPdf, Pages } = await import("../src/pdf.js");
const { buildModel, classify } = await import("../src/classify.js");
const { build } = await import("../src/compose.js");

/** A4 PDF from [[ [x, yFromTop, text], ... ] per page]. */
async function pdf(pages) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const items of pages) {
    const p = doc.addPage([595.28, 841.89]);
    for (const [x, y, t] of items) p.drawText(t, { x, y: 841.89 - y, size: 10, font });
  }
  return doc.save();
}

test("titles: level, paper, zone, language, markscheme", () => {
  assert.deepEqual(
    (({ level, paper, tz, language, kind }) => ({ level, paper, tz, language, kind }))(metaFromTitle("Biology paper 2 TZ1 [German] HL markscheme")),
    { level: "HL", paper: "2", tz: "TZ1", language: "German", kind: "markscheme" },
  );
  const a = metaFromTitle("Biology HL Paper 1A TZA");
  assert.equal(a.level, "HL");
  assert.equal(a.paper, "1A");
  assert.equal(pairKey(metaFromTitle("Physics paper 2 TZ2 SL"), "May 2025"), pairKey(metaFromTitle("Physics paper 2 TZ2 SL markscheme"), "May 2025"));
});

test("only English-language subjects", () => {
  assert.ok(isEnglishSubject("Biology"));
  assert.ok(isEnglishSubject("English A Literature"));
  assert.ok(!isEnglishSubject("French B"));
  assert.ok(!isEnglishSubject("Spanish ab initio"));
});

test("questions are cut at their numbers, furniture excluded", async () => {
  const bytes = await pdf([
    [[300, 40, "- 2 -"], [44, 100, "1."], [70, 100, "Cells divide by mitosis. Outline the stages. [4]"], [44, 300, "2."], [70, 300, "Describe enzyme activity and temperature. [3]"], [500, 800, "Turn over"]],
    [[70, 80, "(Question 2 continued)"], [70, 120, "Explain the role of the active site. [2]"], [44, 400, "3."], [70, 400, "State one function of water. [1]"]],
  ]);
  const qs = findQuestions(new Pages(openPdf(bytes)));
  assert.deepEqual(qs.map((q) => q.label), ["1", "2", "3"]);
  assert.equal(qs[1].regions.length, 2);
  assert.equal(qs[1].marks, 5);
  assert.ok(qs[1].regions[1].y0 > 82, "continuation marker trimmed");
  assert.ok(qs.every((q) => q.regions.every((r) => r.y1 <= 780)));
});

test("multiple-choice key becomes one cell per question", async () => {
  const items = [];
  for (let i = 1; i <= 12; i++) items.push([66 + Math.floor((i - 1) / 6) * 150, 110 + ((i - 1) % 6) * 25, `${i}.`], [90 + Math.floor((i - 1) / 6) * 150, 110 + ((i - 1) % 6) * 25, "ABCD"[i % 4]]);
  const ms = findAnswers(new Pages(openPdf(await pdf([items]))));
  assert.equal(Object.keys(ms.cells).length, 12);
  assert.ok(ms.cells["7"].x1 < 66 + 300);
});

test("classifier picks the subtopic whose guide text matches", () => {
  const model = buildModel([{ key: "A", subs: [
    { code: "A1.1", name: "Water", text: "hydrogen bonds cohesion adhesion solvent polar water molecules" },
    { code: "C1.1", name: "Enzymes and metabolism", text: "enzyme active site substrate denaturation temperature pH" },
  ] }]);
  assert.deepEqual(classify(model, "Explain how temperature affects the active site of an enzyme."), ["C1.1"]);
});

test("composer writes paper + separate key", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "piraibqp-out-"));
  const src = path.join(dir, "src.pdf");
  fs.writeFileSync(src, await pdf([[[44, 100, "1."], [70, 100, "A question. [2]"]]]));
  const outs = await build(
    [{ label: "Test Q1", marks: 2, regions: [{ file: src, page: 0, y0: 90, y1: 120 }], answer: [{ file: src, page: 0, y0: 90, y1: 120 }], answerHeader: null }],
    { title: "T", outDir: dir, answerKey: "separate", space: "lines" },
  );
  assert.equal(outs.length, 2);
  for (const f of outs) assert.ok((await PDFDocument.load(fs.readFileSync(f))).getPageCount() >= 1);
});

test("ids from the site cannot escape the data folder", async () => {
  const { parseRows, SAFE_SLUG } = await import("../src/site.js");
  assert.ok(SAFE_SLUG.test("biology-guide-2025-english-2ac1e458a9b1a34c"));
  assert.ok(!SAFE_SLUG.test("../../etc/passwd"));
  assert.ok(!SAFE_SLUG.test("a/b"));
  const rows = parseRows('<a class="file-row" href="/documents/../x"><span title="Bad">x</span></a>');
  assert.equal(rows.length, 1); // parsed, but listing() drops it: covered by SAFE_SLUG
  const lib = new (await import("../src/library.js")).Library();
  assert.throws(() => lib.pdfPath("../evil"));
});

test("PDF path comes from the page's contentUrl, on this site only", async () => {
  const { pdfPathOf } = await import("../src/site.js");
  assert.equal(pdfPathOf('{"contentUrl":"https://ibdocs.re/p/IB%20PAST/Bio_paper_1A.pdf","x":1}'), "/p/IB%20PAST/Bio_paper_1A.pdf");
  assert.equal(pdfPathOf('{"contentUrl":"https://evil.example/q/x.pdf"}'), null);
  assert.equal(pdfPathOf("<html>no data</html>"), null);
});

test("update: version compare and archive checks", async () => {
  const { newer, installArchive } = await import("../src/update.js");
  const { execFileSync } = await import("node:child_process");
  const crypto = await import("node:crypto");
  assert.ok(newer("0.10.0", "0.9.9") && newer("1.0.0", "0.9.9") && !newer("0.5.0", "0.5.0") && !newer("0.4.9", "0.5.0"));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pq-upd-"));
  try {
    const make = (name, files) => {
      const root = path.join(dir, `src-${name}`);
      for (const [f, c] of Object.entries(files)) {
        fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
        fs.writeFileSync(path.join(root, f), c);
      }
      const tgz = path.join(dir, `${name}.tgz`);
      execFileSync("tar", ["-czf", tgz, "-C", root, ...Object.keys(files).map((f) => f.split("/")[0]).filter((v, i, a) => a.indexOf(v) === i)]);
      const buf = fs.readFileSync(tgz);
      return [buf, crypto.createHash("sha256").update(buf).digest("hex")];
    };
    const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
    const [good, goodSha] = make("good", { "app/package.json": '{"name":"piraibqp","version":"9.9.9"}', "app/bin/piraibqp.js": "" });
    const bundle = path.join(dir, "bundle");
    fs.mkdirSync(bundle);
    installArchive(good, goodSha, "9.9.9", bundle);
    assert.ok(fs.existsSync(path.join(bundle, "app.new", "bin", "piraibqp.js")));
    assert.throws(() => installArchive(good, sha(Buffer.from("x")), "9.9.9", bundle), /checksum/);
    assert.throws(() => installArchive(good, goodSha, "9.9.8", bundle), /expected version/);
    const [evil, evilSha] = make("evil", { "app/package.json": "{}", "other/x.txt": "x" });
    assert.throws(() => installArchive(evil, evilSha, "9.9.9", bundle), /unexpected files/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("topics: short maths subtopics cover every guide section", async () => {
  const { topicGroups, cleanName } = await import("../src/topics.js");
  const sub = (code, hl = false) => ({ code, name: `Long description of ${code}, with detail`, hl });
  const syl = { themes: [{ key: "Topic 1", name: "Number and algebra", subs: [sub("SL 1.2"), sub("SL 1.3"), sub("SL 1.8"), sub("AHL 1.12", true), sub("AHL 1.99", true)] }] };
  const [hl] = topicGroups("Mathematics Analysis and Approaches", syl, true);
  assert.equal(hl.name, "Number & Algebra");
  assert.deepEqual(hl.subs.map((s) => s.name), ["Sequences & Series", "Complex Numbers", "Long description of AHL 1.99, with detail"]);
  assert.deepEqual(hl.subs[0].codes, ["SL 1.2", "SL 1.3", "SL 1.8"]);
  const [sl] = topicGroups("Mathematics Analysis and Approaches", syl, false);
  assert.deepEqual(sl.subs.map((s) => s.name), ["Sequences & Series"]);
  assert.equal(cleanName("Basic concepts (5 hours)"), "Basic concepts");
  const [bio] = topicGroups("Biology", { themes: [{ key: "A", name: "Unity and diversity", subs: [{ code: "A1.1", name: "Water" }] }] });
  assert.equal(bio.name, "A · Unity and diversity");
  assert.equal(bio.subs[0].label, "A1.1  Water");
});

test("writing space: any numbered document is read (lists, '1)', marks or none)", async () => {
  const { PDFDocument, StandardFonts } = await import("pdf-lib");
  const { Pages, openPdf } = await import("../src/pdf.js");
  const { findQuestions } = await import("../src/extract/paper.js");
  const d = await PDFDocument.create();
  const f = await d.embedFont(StandardFonts.Helvetica);
  const pg = d.addPage([612, 792]);
  const t = (s, x, y) => pg.drawText(s, { x, y: 792 - y, size: 11, font: f });
  t("Homework", 72, 60);
  t("1)", 90, 100); t("Define cost.", 108, 100);
  t("2)", 90, 114); t("Bureaucracy[2]", 108, 114);
  t("3)", 90, 128); t("Discuss growth. (6 marks)", 108, 128);
  const qs = findQuestions(new Pages(openPdf(await d.save())), { loose: true });
  assert.deepEqual(qs.map((q) => [q.label, q.marks]), [["1", null], ["2", 2], ["3", 6]]);
  assert.ok(qs.preface?.length, "text before question 1 is kept");
});
