// Finding a browser for the site reader, without a heavy install step:
//   1. Google Chrome, Microsoft Edge or Chromium already on this computer (most people have one), else
//   2. a small headless Chrome downloaded once on first use into the user's cache folder
//      (kept across piraibqp upgrades), pinned to the version puppeteer-core is built for.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  Browser,
  ChromeReleaseChannel,
  computeExecutablePath,
  computeSystemExecutablePath,
  detectBrowserPlatform,
  install,
} from "@puppeteer/browsers";
import { PUPPETEER_REVISIONS } from "puppeteer-core/internal/revisions.js";

const SHELL = Browser.CHROMEHEADLESSSHELL;
const BUILD = PUPPETEER_REVISIONS["chrome-headless-shell"];

export function browserCacheDir() {
  if (process.env.PIRAIBQP_BROWSER_DIR) return process.env.PIRAIBQP_BROWSER_DIR;
  const home = os.homedir();
  if (process.platform === "darwin") return path.join(home, "Library", "Caches", "piraibqp");
  if (process.platform === "win32") return path.join(process.env.LOCALAPPDATA || path.join(home, "AppData", "Local"), "piraibqp", "Cache");
  return path.join(process.env.XDG_CACHE_HOME || path.join(home, ".cache"), "piraibqp");
}

const exists = (p) => {
  try {
    return Boolean(p) && fs.statSync(p).isFile();
  } catch {
    return false;
  }
};

/** Browsers already installed on this computer, best first. */
export function systemBrowsers() {
  const found = [];
  for (const channel of [ChromeReleaseChannel.STABLE, ChromeReleaseChannel.BETA, ChromeReleaseChannel.DEV, ChromeReleaseChannel.CANARY]) {
    try {
      const p = computeSystemExecutablePath({ browser: Browser.CHROME, channel });
      if (exists(p)) found.push(p);
    } catch {}
  }
  const extra = {
    darwin: ["/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge", "/Applications/Chromium.app/Contents/MacOS/Chromium", "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser"],
    win32: [
      `${process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)"}\\Microsoft\\Edge\\Application\\msedge.exe`,
      `${process.env.ProgramFiles || "C:\\Program Files"}\\Microsoft\\Edge\\Application\\msedge.exe`,
    ],
    linux: ["/usr/bin/microsoft-edge", "/usr/bin/chromium", "/usr/bin/chromium-browser", "/snap/bin/chromium"],
  }[process.platform] || [];
  for (const p of extra) if (exists(p)) found.push(p);
  return [...new Set(found)];
}

/** The downloaded headless Chrome, if it is there. */
export function cachedShell() {
  const platform = detectBrowserPlatform();
  if (!platform) return null;
  const p = computeExecutablePath({ browser: SHELL, buildId: BUILD, cacheDir: browserCacheDir(), platform });
  return exists(p) ? p : null;
}

/** Download the headless Chrome (about 90 MB, once). onProgress(fraction). */
export async function downloadShell(onProgress = () => {}) {
  const platform = detectBrowserPlatform();
  if (!platform) throw new Error(`No headless Chrome build for ${process.platform}/${process.arch}.`);
  const res = await install({
    browser: SHELL,
    buildId: BUILD,
    cacheDir: browserCacheDir(),
    platform,
    downloadProgressCallback: (done, total) => total && onProgress(done / total),
  });
  return res.executablePath;
}

export const shellInfo = () => ({ build: BUILD, dir: browserCacheDir() });
