// Topics and subtopics read from the subject guide PDF itself (the latest English guide on the site).
// Works on the current guide layouts for the sciences and maths:
//   Biology  "A1.1 Water"            theme "A: Unity and diversity"
//   Physics  "A.1 Kinematics"        theme "A. Space, time and motion"
//   Chemistry "Structure 1.1—..."    theme "Structure 1. Models of the particulate nature of matter"
//   Maths    "SL 1.1" / "AHL 1.12"   theme "Topic 1—Number and algebra"
// Each subtopic keeps the guide text under its heading, which the classifier uses as vocabulary.
const CODE = /^((?:Structure|Reactivity) \d+\.\d+|[A-E]\d\.\d+|[A-E]\.\d+|(?:SL|AHL) ?\d+\.\d+)(?=[\s—–-]|$)/;

const NOISE = /^(TOK|International-mindedness|Links to other subjects|Other contexts|Download connections|Linking questions|Guiding questions)\b/i;

const themeOf = (code) => {
  let m;
  if ((m = code.match(/^(Structure|Reactivity) (\d+)/))) return `${m[1]} ${m[2]}`;
  if ((m = code.match(/^(?:SL|AHL) ?(\d+)/))) return `Topic ${m[1]}`;
  return code[0];
};

const sortKey = (code) =>
  code.replace(/^(SL|AHL) ?/, "").replace(/^Structure/, "1").replace(/^Reactivity/, "2")
    .split(/[ .]/).map((p) => (/^\d+$/.test(p) ? p.padStart(3, "0") : p)).join(".");

export function parseGuide(pages) {
  // 1. candidate heading lines, grouped by style
  const styles = new Map();
  for (let p = 0; p < pages.n; p++)
    for (const b of pages.get(p).blocks)
      for (const l of b.lines) {
        const t = l.text.trim();
        const m = t.match(CODE);
        if (!m || t.length > 110) continue;
        const key = `${Math.round(l.size * 2) / 2}|${l.bold}`;
        if (!styles.has(key)) styles.set(key, []);
        styles.get(key).push({ p, l, code: m[1].replace(/^(SL|AHL)(\d)/, "$1 $2"), name: t.slice(m[1].length).replace(/^[\s—–-]+/, "").trim() });
      }
  // 2. the heading style: biggest font with enough distinct codes, appearing in page order
  const ranked = [...styles.entries()]
    .map(([k, v]) => ({ size: Number(k.split("|")[0]), bold: k.endsWith("true"), v, distinct: new Set(v.map((x) => x.code)).size }))
    .filter((s) => s.distinct >= 5 && s.distinct >= s.v.length * 0.6)
    .sort((a, b) => b.size - a.size || b.distinct - a.distinct);
  if (!ranked.length) return null;
  const heads = ranked[0].v;
  // keep the last occurrence of each code (guides show a "A1.1 Topic name" template first)
  const byCode = new Map();
  for (const h of heads) if (!/topic name/i.test(h.name)) byCode.set(h.code, h);
  const ordered = [...byCode.values()].sort((a, b) => a.p - b.p || a.l.y0 - b.l.y0);
  // 3. names for code-only headings (maths): the first content statement under the heading
  for (const h of ordered) {
    const extra = h.name.match(/\s*\((Additional )?higher level\)\s*$/i);
    if (extra) {
      h.hl = true;
      h.name = h.name.slice(0, extra.index);
    }
    if (h.name) continue;
    const { w, blocks } = pages.get(h.p);
    const first = blocks
      .filter((b) => !b.img && b.y0 > h.l.y1 && b.x0 < w / 2 - 40 && b.lines[0] && !b.lines[0].bold && b.text.length > 3)
      .sort((a, b) => a.y0 - b.y0)[0];
    h.name = first ? first.text.replace(/\s+/g, " ").split(/(?<=[a-z)])\.\s|;\s/)[0].replace(/[.,;:]$/, "").trim() : "";
    if (h.name.length > 64) h.name = h.name.slice(0, 62).replace(/\s+\S*$/, "") + "…";
  }
  // 4. guide text under each heading (until the next heading)
  for (let i = 0; i < ordered.length; i++) {
    const h = ordered[i];
    const nxt = ordered[i + 1];
    const parts = [];
    const lastPage = nxt ? nxt.p : Math.min(pages.n - 1, h.p + 3);
    for (let p = h.p; p <= lastPage; p++)
      for (const b of pages.get(p).blocks)
        for (const l of b.lines) {
          if (NOISE.test(b.text)) break;
          if (p === h.p && l.y0 < h.l.y0) continue;
          if (nxt && p === nxt.p && l.y0 >= nxt.l.y0) continue;
          if (l.y0 < 50 || l.y0 > pages.get(p).h - 50) continue;
          parts.push(l.text);
        }
    h.text = parts.join(" ");
  }
  // 5. HL-only flags and theme names from the outline / roadmap pages
  const early = [];
  for (let p = 0; p < Math.min(pages.n, ordered[0].p + 1); p++) for (const b of pages.get(p).blocks) early.push(b.text);
  const hlOnly = (code) =>
    code.startsWith("AHL") ||
    early.some((t) => t.startsWith(code) && /HL only|•••|\[HL/.test(t.slice(0, 120).replace(/\n/g, " ")));
  const themeNames = {};
  const allText = early.join("\n").split("\n").map((s) => s.trim());
  for (const key of new Set(ordered.map((h) => themeOf(h.code)))) {
    const esc = key.replace(/ /g, "\\s*");
    const re = new RegExp(`^${esc}\\s*[:.—–-]\\s*(.{3,80})$`);
    const hit = allText.find((t) => re.test(t));
    if (hit) themeNames[key] = hit.match(re)[1].trim();
  }
  const themes = [];
  for (const h of ordered.sort((a, b) => sortKey(a.code).localeCompare(sortKey(b.code)))) {
    const key = themeOf(h.code);
    let th = themes.find((t) => t.key === key);
    if (!th) themes.push((th = { key, name: themeNames[key] || "", subs: [] }));
    th.subs.push({ code: h.code, name: h.name.slice(0, 70), hl: h.hl || hlOnly(h.code), text: h.text });
  }
  return { themes };
}
