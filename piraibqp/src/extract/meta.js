// Level / paper / zone / language / kind from a site title or file name, token by token
// ("Biology paper 2 TZ1 HL markscheme", "Biology HL Paper 1A TZA", "Bio Paper 2 SL TZA", "... [German] ...").
const LANGS = /\b(German|Spanish|French|Chinese|Japanese|Korean|Italian|Arabic|Russian|Portuguese|Español|Deutsch|Français)\b/i;
const NORMAL = { español: "Spanish", deutsch: "German", français: "French" };

export function metaFromTitle(raw) {
  const title = raw.replace(/\.pdf$/i, "").replace(/_/g, " ").replace(/\s+/g, " ").trim();
  const paper = title.match(/\bpaper\s*(\d[A-Za-z]?)\b/i)?.[1]?.toUpperCase() || null;
  const level = title.match(/\b(HL|SL)\b/)?.[1] || (/higher level/i.test(title) ? "HL" : /standard level/i.test(title) ? "SL" : null);
  const tz = title.match(/\b(TZ\w{1,2})\b/i)?.[1]?.toUpperCase() || null;
  const lang = title.match(LANGS)?.[1];
  const subject = title.split(/\s+paper\b/i)[0].replace(/\b(HL|SL)\b/g, "").trim() || null;
  return {
    title,
    kind: /mark\s?scheme|\bMS\b/i.test(title) ? "markscheme" : "paper",
    subject,
    level,
    paper,
    tz,
    language: lang ? NORMAL[lang.toLowerCase()] || lang[0].toUpperCase() + lang.slice(1).toLowerCase() : "English",
  };
}

/** Same paper, matching markscheme (within one subject's listing): level, paper, zone, language, session. */
export const pairKey = (m, session) => [m.level || "?", m.paper || "?", m.tz || "-", m.language, session || "?"].join("|").toLowerCase();
