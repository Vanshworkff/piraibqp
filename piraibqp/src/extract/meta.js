// Level / paper / zone / language / kind from a site title or file name, token by token
// ("Biology paper 2 TZ1 HL markscheme", "Biology HL Paper 1A TZA", "Bio Paper 2 SL TZA", "... [German] ...").
const LANGS = /\b(German|Spanish|French|Chinese|Japanese|Korean|Italian|Arabic|Russian|Portuguese|Español|Deutsch|Français)\b/i;
const NORMAL = { español: "Spanish", deutsch: "German", français: "French" };

export function metaFromTitle(raw) {
  const title = raw.replace(/\.pdf$/i, "").replace(/_/g, " ").replace(/\s+/g, " ").trim();
  // "paper 1A", "Paper 2", or the short "P1" some folders use
  const paper = title.match(/\b(?:paper\s*|P)(\d[A-C]?)\b/i)?.[1]?.toUpperCase() || null;
  // "HL", "SL", or glued to a course code: "AAHL", "AISL"
  const level = title.match(/\b(?:AA|AI)?(HL|SL)\b/i)?.[1]?.toUpperCase() || (/higher level/i.test(title) ? "HL" : /standard level/i.test(title) ? "SL" : null);
  const tz = title.match(/\b(TZ\w{1,2})\b/i)?.[1]?.toUpperCase() || title.match(/\bZone ([A-C])\b/i)?.[1]?.replace(/^/, "TZ") || null;
  const lang = title.match(LANGS)?.[1];
  const subject = title.split(/\s+paper\b/i)[0].replace(/\b(HL|SL)\b/g, "").trim() || null;
  return {
    title,
    kind: /mark\s?scheme|\bMS\b/i.test(title) ? "markscheme" : "paper",
    subject,
    level,
    paper,
    tz,
    // language acquisition booklets: the texts of a reading paper, a listening paper (needs audio), a reading paper
    // other subjects: a separate booklet the questions are about (case study, sources, resources, maps)
    part: /text booklet|livret de textes|cuadernillo de textos/i.test(title) ? "texts"
      : /case study|pre-?released? statement|resources? booklet|source booklet/i.test(title) ? "booklet"
      : /listening|compréhension orale|comprensión auditiva/i.test(title) ? "listening"
      : /question booklet|reading comprehension/i.test(title) ? "reading" : null,
    language: lang ? NORMAL[lang.toLowerCase()] || lang[0].toUpperCase() + lang.slice(1).toLowerCase() : "English",
  };
}

/** Same paper, matching markscheme (within one subject's listing): level, paper, zone, language, session. */
export const pairKey = (m, session) => [m.level || "?", m.paper || "?", m.tz || "-", m.language, session || "?"].join("|").toLowerCase();
