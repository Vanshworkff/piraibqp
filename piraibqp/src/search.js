// Which papers to read next when looking for questions. Every exam session the site has is used, from
// the newest to the oldest, but not all hundreds of papers are downloaded: the search stops as soon as
// there are enough matching questions. To make the few papers it reads count:
//  - papers already on this computer are used first (free);
//  - sessions are visited spread out over the years (newest, oldest, middle, ...), so a paper mixes years;
//  - each round takes a different kind of paper (paper 1, paper 2, ...) from each session, so all kinds are seen
//    early; a kind that has held no matching questions at all (e.g. an options paper) is put to the back.

/** Indices 0..n-1 in spread order: 0, n-1, then always the one farthest from those already taken. */
export function spreadOrder(n) {
  if (n <= 0) return [];
  const out = [0];
  const taken = new Set(out);
  if (n > 1) out.push(n - 1), taken.add(n - 1);
  while (out.length < n) {
    let best = -1;
    let gap = -1;
    for (let i = 0; i < n; i++) {
      if (taken.has(i)) continue;
      let d = Infinity;
      for (const j of taken) d = Math.min(d, Math.abs(i - j));
      if (d > gap) [best, gap] = [i, d];
    }
    out.push(best);
    taken.add(best);
  }
  return out;
}

const kindOf = (p) => [p.meta.paper || "?", p.meta.level || "?", p.role || p.meta.part || ""].join("|");

export class PaperQueue {
  /** papers: newest session first (sessionKey order); sessionKey(e) sorts sessions. */
  constructor(papers, sessionKey) {
    const bySession = new Map();
    for (const p of papers) {
      const k = p.session;
      if (!bySession.has(k)) bySession.set(k, []);
      bySession.get(k).push(p);
    }
    const sessions = [...bySession.keys()].sort((a, b) => sessionKey(b) - sessionKey(a));
    for (const list of bySession.values()) list.sort((a, b) => kindOf(a).localeCompare(kindOf(b)) || (a.meta.tz || "").localeCompare(b.meta.tz || ""));
    // round r takes one paper of every session (in spread order), rotating through the kinds of paper:
    // all years before more of one year, and paper 1s, 2s, 3s mixed from the start
    const order = spreadOrder(sessions.length).map((i) => bySession.get(sessions[i]));
    this.queue = [];
    for (let r = 0; order.some((l) => l.length > r); r++)
      order.forEach((l, i) => {
        if (l.length > r) this.queue.push(l[(r + i) % l.length]);
      });
    this.yieldOf = new Map(); // kind -> {n: papers read, marks: matching marks found}
  }

  get size() {
    return this.queue.length;
  }

  /** Take papers out of the queue without reading them (already on this computer). */
  take(pred) {
    const out = this.queue.filter(pred);
    this.queue = this.queue.filter((p) => !pred(p));
    return out;
  }

  /**
   * The next k papers in line, skipping over kinds that have held nothing matching in 2+ papers. prefer(p): papers
   * to take first wherever they are in the queue (a paper type not looked at yet).
   */
  next(k, prefer = () => false) {
    const window = this.queue.slice(0, Math.max(k * 6, 12));
    for (const p of this.queue) if (prefer(p) && !window.includes(p)) window.push(p);
    const score = (p) => {
      const y = this.yieldOf.get(kindOf(p));
      return (prefer(p) ? 2 : 0) + (y && y.n >= 2 && y.marks === 0 ? 0 : 1);
    };
    const pick = window.map((p, i) => ({ p, i, s: score(p) })).sort((a, b) => b.s - a.s || a.i - b.i).slice(0, k).map((x) => x.p);
    this.queue = this.queue.filter((p) => !pick.includes(p));
    return pick;
  }

  /** How many matching marks a paper that was read held. */
  record(paper, marks) {
    const k = kindOf(paper);
    const y = this.yieldOf.get(k) || { n: 0, marks: 0 };
    y.n++;
    y.marks += marks;
    this.yieldOf.set(k, y);
  }
}
