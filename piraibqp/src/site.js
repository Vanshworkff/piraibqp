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
const DELAY_MS = 1200;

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
  /** onDownload(fraction) is called while the one-time headless Chrome download runs. */
  async open({ onDownload } = {}) {
    const args = ["--no-first-run", "--no-default-browser-check"];
    const tried = [];
    const candidates = [cachedShell(), ...systemBrowsers()].filter(Boolean);
    for (const executablePath of candidates) {
      try {
        this.browser = await puppeteer.launch({ executablePath, headless: true, args });
        return this;
      } catch (e) {
        tried.push(`${path.basename(executablePath)}: ${String(e.message).split("\n")[0]}`);
      }
    }
    try {
      const executablePath = await downloadShell(onDownload);
      this.browser = await puppeteer.launch({ executablePath, headless: true, args });
      return this;
    } catch (e) {
      tried.push(`headless Chrome download: ${String(e.message).split("\n")[0]}`);
    }
    throw new SiteError(`Could not start a browser to read the site.\n  ${tried.join("\n  ")}\nCheck your internet connection, or install Google Chrome, then try again.`);
  }

  async close() {
    await this.browser?.close().catch(() => {});
  }

  async page() {
    const pg = await this.browser.newPage();
    await pg.setUserAgent(UA);
    return pg;
  }

  async html(path) {
    const pg = await this.page();
    try {
      await pg.goto(BASE + path, { waitUntil: "domcontentloaded", timeout: 60000 });
      if ((await pg.title()).includes("Just a moment"))
        throw new SiteError(`${BASE} is showing a verification page; piraibqp does not solve those. Set PIRAIBQP_SITE to a site that serves plain pages.`);
      return await pg.content();
    } finally {
      await pg.close().catch(() => {});
    }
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

  /** Subject guides: walk /subject-guides two folder levels deep. [{group, subject, slug, title}] */
  async guides() {
    const out = [];
    const walk = async (path, trail, depth) => {
      for (const r of parseRows(await this.html(path))) {
        if (r.href.startsWith("/documents/")) safe(r.href.slice(11)) && out.push({ trail, slug: r.href.slice(11), title: r.title });
        else if (r.href.startsWith("/subject-guides/") && depth < 2 && !/donated|exam pack/i.test(r.title))
          await walk(r.href, [...trail, r.title], depth + 1);
      }
    };
    await walk("/subject-guides", [], 0);
    return out;
  }

  /** Open /documents/<slug>; its viewer requests the PDF; return that response's bytes. One retry. */
  async download(slug) {
    if (!safe(slug)) throw new SiteError(`Unexpected document id: ${slug}`);
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.#downloadOnce(slug);
      } catch (e) {
        if (e instanceof SiteError || attempt >= 1) throw e;
      }
    }
  }

  async #downloadOnce(slug) {
    const pg = await this.page();
    const hits = [];
    pg.on("response", (r) => {
      const u = r.url().split("?")[0];
      if (u.startsWith(BASE + "/p/") && u.toLowerCase().endsWith(".pdf")) hits.push(r);
    });
    try {
      await pg.goto(`${BASE}/documents/${slug}`, { waitUntil: "networkidle2", timeout: 90000 });
      if ((await pg.title()).includes("Just a moment")) throw new SiteError("The site is showing a verification page; stopping.");
      if (!hits.length) throw new Error(`No PDF was loaded for ${slug}`);
      const body = Buffer.from(await hits.at(-1).buffer());
      if (body.subarray(0, 4).toString() !== "%PDF") throw new Error(`${slug}: response was not a PDF`);
      await new Promise((r) => setTimeout(r, DELAY_MS));
      return body;
    } finally {
      await pg.close().catch(() => {});
    }
  }
}
