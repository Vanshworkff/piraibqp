// Reads the document site with a real, honestly identified headless Chrome (puppeteer).
// Listing pages are read once and cached; a PDF is fetched only when a build needs it, one at a
// time with a pause. No stealth and no challenge solving: a verification page stops the run.
import fs from "node:fs";
import path from "node:path";
import puppeteer from "puppeteer-core";
import { cachedShell, downloadShell, systemBrowsers } from "./browser.js";
import { PKG_DIR } from "./paths.js";

export const BASE = (process.env.PIRAIBQP_SITE || "https://dl.ibdocs.re").replace(/\/$/, "");
const VERSION = JSON.parse(fs.readFileSync(path.join(PKG_DIR, "package.json"), "utf8")).version;
const UA = `piraibqp/${VERSION} (personal study tool)`;
const PACE_MS = 1200; // at least this long between page visits
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class SiteError extends Error {}

const ROW = /<a class="file-row" href="([^"]+)">([\s\S]*?)<\/a>/g;
const unescape = (s) =>
  s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").trim();

/** Slugs become file names and URL paths: allow only plain characters (no "/", no ".."). */
export const SAFE_SLUG = /^[A-Za-z0-9][A-Za-z0-9._%-]{0,200}$/;
const safe = (slug) => SAFE_SLUG.test(slug) && !slug.includes("..");

/** Every listing row on a page: {href, title, size}. */
export function parseRows(html) {
  const out = [];
  for (const [, href, inner] of html.matchAll(ROW)) {
    const title = inner.match(/<span title="([^"]*)"/)?.[1] ?? inner.match(/<span>([^<]*)<\/span>/)?.[1] ?? "";
    const size = inner.match(/<span class="file-size">([\s\S]*?)<\/span>/)?.[1] ?? "";
    out.push({ href, title: unescape(title), size: unescape(size.replace(/<[^>]+>/g, "")) });
  }
  return out;
}

/** "May 2025", "November 2024", or the "M26"/"N25" shorthand some folders use. */
export function sessionOf(raw) {
  const s = (raw || "").trim();
  if (/^(May|November) \d{4}$/.test(s)) return s;
  const m = s.match(/\b([MN])(\d{2})\b/);
  return m ? `${m[1] === "M" ? "May" : "November"} 20${m[2]}` : null;
}

export class Site {
  deaths = 0;
  /** onDownload(fraction) is called while the one-time headless Chrome download runs. */
  async open({ onDownload } = {}) {
    this.onDownload = onDownload;
    const args = ["--no-first-run", "--no-default-browser-check"];
    const tried = [];
    // after the system browser has died twice, use piraibqp's own headless Chrome instead
    const candidates = (this.shellOnly ? [cachedShell()] : [cachedShell(), ...systemBrowsers()]).filter(Boolean);
    for (const executablePath of candidates) {
      try {
        this.browser = await puppeteer.launch({ executablePath, headless: true, args, pipe: true });
        this.exe = executablePath;
        return this;
      } catch (e) {
        tried.push(`${path.basename(executablePath)}: ${String(e.message).split("\n")[0]}`);
      }
    }
    try {
      const executablePath = await downloadShell(onDownload);
      this.browser = await puppeteer.launch({ executablePath, headless: true, args, pipe: true });
      this.exe = executablePath;
      return this;
    } catch (e) {
      tried.push(`headless Chrome download: ${String(e.message).split("\n")[0]}`);
    }
    throw new SiteError(`Could not start a browser to read the site.\n  ${tried.join("\n  ")}\nCheck your internet connection, or install Google Chrome, then try again.`);
  }

  async close() {
    await this.browser?.close().catch(() => {});
    this.browser = null;
  }

  async page() {
    if (!this.browser?.connected) {
      // the browser went away (crashed, was updated or closed): start a fresh one
      await this.close();
      await this.open({ onDownload: this.onDownload });
    }
    const pg = await this.browser.newPage();
    await pg.setUserAgent(UA);
    return pg;
  }

  /** Run one page visit with pacing and up to three tries (fresh browser if it died). */
  async visit(fn) {
    let last;
    for (let attempt = 0; attempt < 3; attempt++) {
      const wait = (this.lastVisit || 0) + PACE_MS - Date.now();
      if (wait > 0) await sleep(wait);
      this.lastVisit = Date.now();
      try {
        return await fn();
      } catch (e) {
        if (e instanceof SiteError) throw e;
        last = e;
        if (/closed|disconnected|detached|crash|Target/i.test(String(e.message)) || !this.browser?.connected) {
          if (this.exe && this.exe !== cachedShell() && ++this.deaths >= 2) this.shellOnly = true;
          await this.close();
        }
        await sleep(1500 * (attempt + 1));
      }
    }
    throw new Error(`Could not load a page from ${BASE} after 3 tries (${String(last?.message || last).split("\n")[0]}). Check your connection and try again.`);
  }

  async html(path) {
    return this.visit(async () => {
      const pg = await this.page();
      try {
        await pg.goto(BASE + path, { waitUntil: "domcontentloaded", timeout: 60000 });
        if ((await pg.title()).includes("Just a moment"))
          throw new SiteError(`${BASE} is showing a verification page; piraibqp does not solve those. Set PIRAIBQP_SITE to a site that serves plain pages.`);
        return await pg.content();
      } finally {
        await pg.close().catch(() => {});
      }
    });
  }

  /** Past-paper subjects: [{slug, name, count}] */
  async subjects() {
    const rows = parseRows(await this.html("/past-papers-by-subject"))
      .filter((r) => r.href.startsWith("/past-papers-by-subject/"))
      .map((r) => ({ slug: r.href.split("/").pop(), name: r.title, count: Number(r.size) || 0 }))
      .filter((r) => safe(r.slug));
    if (!rows.length) throw new SiteError("Could not read the subject list (the site layout may have changed).");
    return rows;
  }

  /** Every document of one subject: [{slug, title, session}] */
  async listing(subjectSlug) {
    if (!safe(subjectSlug)) throw new SiteError(`Unexpected subject id: ${subjectSlug}`);
    return parseRows(await this.html(`/past-papers-by-subject/${subjectSlug}`))
      .filter((r) => r.href.startsWith("/documents/"))
      .map((r) => ({ slug: r.href.slice("/documents/".length), title: r.title, session: sessionOf(r.size) }))
      .filter((r) => safe(r.slug));
  }

  /**
   * Guides for one subject: read the group pages under /subject-guides, then only the folder named
   * like the subject. [{trail, slug, title}]
   */
  async guidesFor(subjectName) {
    const norm = (x) => x.toLowerCase().replace(/[^a-z]+/g, " ").trim();
    const want = norm(subjectName);
    const out = [];
    const docs = (rows, trail) => {
      for (const r of rows)
        if (r.href.startsWith("/documents/") && safe(r.href.slice(11))) out.push({ trail, slug: r.href.slice(11), title: r.title });
    };
    const groups = parseRows(await this.html("/subject-guides")).filter((r) => r.href.startsWith("/subject-guides/") && !/donated|exam pack/i.test(r.title));
    for (const g of groups) {
      const rows = await this.html(g.href);
      const parsed = parseRows(rows);
      docs(parsed.filter((r) => norm(r.title).startsWith(`${want} guide`)), [g.title]);
      const folder = parsed.find((r) => r.href.startsWith("/subject-guides/") && norm(r.title) === want);
      if (folder) {
        docs(parseRows(await this.html(folder.href)), [g.title, folder.title]);
        break;
      }
    }
    return out;
  }

  /** Open /documents/<slug>; its viewer requests the PDF; return that response's bytes. One retry. */
  async download(slug) {
    if (!safe(slug)) throw new SiteError(`Unexpected document id: ${slug}`);
    return this.visit(() => this.#downloadOnce(slug));
  }

  /**
   * The document page names its PDF (schema.org "contentUrl"); fetch that file from the same site, inside the
   * page. Older pages without it: take the PDF the viewer loads.
   */
  async #downloadOnce(slug) {
    const pg = await this.page();
    const hits = [];
    pg.on("response", (r) => {
      const u = r.url().split("?")[0];
      if (u.startsWith(BASE + "/p/") && u.toLowerCase().endsWith(".pdf")) hits.push(r);
    });
    try {
      await pg.goto(`${BASE}/documents/${slug}`, { waitUntil: "domcontentloaded", timeout: 60000 });
      if ((await pg.title()).includes("Just a moment")) throw new SiteError("The site is showing a verification page; stopping.");
      const named = pdfPathOf(await pg.content());
      let body;
      if (named) {
        const b64 = await pg.evaluate(async (url) => {
          const r = await fetch(url, { credentials: "same-origin" });
          if (!r.ok) return `!${r.status}`;
          const bytes = new Uint8Array(await r.arrayBuffer());
          let bin = "";
          for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
          return btoa(bin);
        }, BASE + named);
        if (b64.startsWith("!")) throw new Error(`${slug}: the PDF request failed (HTTP ${b64.slice(1)})`);
        body = Buffer.from(b64, "base64");
      } else {
        await pg.waitForNetworkIdle({ idleTime: 1000, timeout: 30000 }).catch(() => {});
        if (!hits.length) throw new Error(`No PDF was found for ${slug}`);
        body = Buffer.from(await hits.at(-1).buffer());
      }
      if (body.subarray(0, 4).toString() !== "%PDF") throw new Error(`${slug}: response was not a PDF`);
      return body;
    } finally {
      await pg.close().catch(() => {});
    }
  }
}

/** "/p/....pdf" from the page's JSON-LD contentUrl (any host: the file lives on this site too). */
export function pdfPathOf(html) {
  const m = html.match(/"contentUrl"\s*:\s*"(https?:\/\/[^"]+?\.pdf)"/i);
  if (!m) return null;
  try {
    const u = new URL(m[1]);
    return u.pathname.startsWith("/p/") && !u.pathname.includes("..") ? u.pathname : null;
  } catch {
    return null;
  }
}
