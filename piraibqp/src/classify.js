// Deterministic topic tagging: TF-IDF over the guide text of each subtopic, cosine similarity
// with the question text. No AI; the same question always gets the same tags.
const STOP = new Set(`the and for are was were that this with from which what when where who why how its their there these those
into onto than then them they your you our can could would should will may might must has have had having been being also
such each other some any all both more most many much one two three four five six seven eight nine ten use used using
between within without about above below after before during including include includes example examples e.g i.e
state outline describe explain discuss evaluate compare contrast suggest determine calculate identify deduce estimate
show draw label sketch annotate justify predict distinguish define list analyse analyze apply construct derive
question questions answer answers mark marks maximum section paper candidate candidates figure diagram graph table data
following given shown value values page continued turn over write box blank students student understanding understand
should nature science guidance application applications skills skill linking guiding topic topics level higher standard
additional only hl sl ahl note notes required requirement students' teachers concept concepts`.split(/\s+/));

export function tokens(text) {
  const out = [];
  for (let w of (text.toLowerCase().match(/[a-z][a-z-]{2,}/g) || [])) {
    w = w.replace(/^-+|-+$/g, "");
    if (w.length < 3 || STOP.has(w)) continue;
    if (w.length > 4 && w.endsWith("ies")) w = w.slice(0, -3) + "y";
    else if (w.length > 4 && w.endsWith("s") && !w.endsWith("ss") && !w.endsWith("us") && !w.endsWith("is")) w = w.slice(0, -1);
    out.push(w);
  }
  return out;
}

const tf = (toks, weight = 1, into = new Map()) => {
  for (const t of toks) into.set(t, (into.get(t) || 0) + weight);
  return into;
};

/** model = {idf: {term: w}, subs: [{code, w: {term: weight}}]} (plain objects: JSON friendly) */
export function buildModel(themes) {
  const subs = themes.flatMap((t) => t.subs);
  const counts = subs.map((s) => tf(tokens(s.name), 4, tf(tokens(s.text))));
  const df = new Map();
  for (const c of counts) for (const t of c.keys()) df.set(t, (df.get(t) || 0) + 1);
  const idf = {};
  for (const [t, n] of df) idf[t] = Math.log((subs.length + 1) / (n + 0.5));
  return {
    idf,
    subs: subs.map((s, i) => {
      const w = {};
      let norm = 0;
      for (const [t, n] of counts[i]) {
        const v = (1 + Math.log(n)) * idf[t];
        if (v > 0) {
          w[t] = v;
          norm += v * v;
        }
      }
      norm = Math.sqrt(norm) || 1;
      for (const t in w) w[t] /= norm;
      return { code: s.code, w };
    }),
  };
}

/** Best-matching subtopic codes for a question: the top one, plus a close runner-up. */
export function classify(model, text, allow = null) {
  const q = tf(tokens(text));
  const v = {};
  let norm = 0;
  for (const [t, n] of q) {
    const idf = model.idf[t];
    if (!idf || idf <= 0) continue;
    v[t] = (1 + Math.log(n)) * idf;
    norm += v[t] * v[t];
  }
  norm = Math.sqrt(norm);
  if (!norm) return [];
  const scored = model.subs
    .filter((s) => !allow || allow.has(s.code))
    .map((s) => {
      let dot = 0;
      for (const t in v) if (s.w[t]) dot += v[t] * s.w[t];
      return { code: s.code, score: dot / norm };
    })
    .sort((a, b) => b.score - a.score);
  const [a, b] = scored;
  if (!a || a.score < 0.04) return [];
  return b && b.score >= a.score * 0.95 ? [a.code, b.code] : [a.code];
}
