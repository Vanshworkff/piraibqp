// Update check: on every start, ask GitHub for the latest release of piraibqp. If it is newer, the app offers
// to update itself:
//   - npm install           -> runs `npm install -g piraibqp@<version>`
//   - standalone installer  -> downloads the release's app archive, checks its SHA-256 against the
//                              release's SHA256SUMS.txt, unpacks it next to app/ as app.new/; the launcher
//                              swaps it in on the next start (the runtime/ folder is kept)
//   - otherwise (npx, folder not writable) -> shows how to update.
// Only github.com / its release download hosts are contacted; nothing runs from the download until the
// checksum matches and the archive's file list has been checked.
import { execFileSync, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { BUNDLE_DIR, PKG_DIR, readJSON, sub, writeJSON } from "./paths.js";

export const REPO = "hxous11/piraibqp";
const API = `https://api.github.com/repos/${REPO}/releases/latest`;
const DAY = 864e5;
const ALLOWED_HOSTS = new Set(["api.github.com", "github.com", "objects.githubusercontent.com", "release-assets.githubusercontent.com"]);

/** "0.10.1" > "0.9.3". Pre-release tags are ignored. */
export function newer(a, b) {
  const pa = String(a).replace(/^v/, "").split(/[.-]/).map(Number);
  const pb = String(b).replace(/^v/, "").split(/[.-]/).map(Number);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0);
  }
  return false;
}

async function get(url, { json = false, max = 80 * 1024 * 1024, timeout = 4000, etag = null, meta = {} } = {}) {
  const u = new URL(url);
  if (u.protocol !== "https:" || !ALLOWED_HOSTS.has(u.host)) throw new Error(`refusing to download from ${u.host}`);
  const headers = { "User-Agent": "piraibqp-updater", Accept: json ? "application/vnd.github+json" : "application/octet-stream" };
  if (etag) headers["If-None-Match"] = etag;
  const r = await fetch(url, { headers, redirect: "follow", signal: AbortSignal.timeout(timeout) });
  if (!ALLOWED_HOSTS.has(new URL(r.url).host)) throw new Error(`download redirected to ${new URL(r.url).host}`);
  meta.etag = r.headers.get("etag");
  if (r.status === 304) return null; // unchanged since the last check
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length > max) throw new Error("download too large");
  return json ? JSON.parse(buf.toString("utf8")) : buf;
}

/**
 * The latest release if it is newer than `current`: {version, notes, assets, url} | null.
 * GitHub is asked on every start (a quick conditional request: "anything new since this ETag?"), so a release
 * is offered as soon as it is out. If you said "not now" to a version, it is not offered again for a day
 * (force: always).
 */
export async function checkForUpdate(current, { force = false } = {}) {
  if (process.env.PIRAIBQP_NO_UPDATE_CHECK) return null;
  const file = sub("index", "update.json");
  let info = readJSON(file, null);
  try {
    const meta = {};
    const rel = await get(API, { json: true, max: 2 * 1024 * 1024, timeout: 3000, etag: info?.etag, meta });
    if (rel && !rel.draft && !rel.prerelease) {
      info = {
        checked: Date.now(),
        etag: meta.etag || null,
        version: String(rel.tag_name || "").replace(/^v/, ""),
        notes: String(rel.body || "").split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 6).join("\n"),
        url: String(rel.html_url || `https://github.com/${REPO}/releases/latest`),
        assets: (rel.assets || []).map((a) => ({ name: String(a.name), url: String(a.browser_download_url), size: a.size })),
        declined: info?.declined || null,
      };
      writeJSON(file, info);
    }
  } catch {
    // offline or GitHub busy: use what the last check found
  }
  if (!info?.version || !/^\d+\.\d+\.\d+$/.test(info.version) || !newer(info.version, current)) return null;
  if (!force && info.declined?.version === info.version && Date.now() - info.declined.at < DAY) return null;
  return info;
}

/** The user said "not now" to this version: ask again tomorrow. */
export function snooze(version) {
  const file = sub("index", "update.json");
  const info = readJSON(file, null);
  if (info) writeJSON(file, { ...info, declined: { version, at: Date.now() } });
}

/** How this copy was installed: "bundle" | "npm-global" | "npm-local" | "npx" | "other" */
export function installKind() {
  if (BUNDLE_DIR) return "bundle";
  if (/[\\/]_npx[\\/]/.test(PKG_DIR)) return "npx";
  if (/[\\/](lib[\\/]node_modules|npm[\\/]node_modules)[\\/]piraibqp$/.test(PKG_DIR)) return "npm-global";
  if (/[\\/]node_modules[\\/]piraibqp$/.test(PKG_DIR)) return "npm-local";
  return "other";
}

function writable(dir) {
  try {
    fs.accessSync(dir, fs.constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

/** Can this copy update itself in place? */
export function canSelfUpdate() {
  const kind = installKind();
  if (kind === "bundle") return writable(BUNDLE_DIR);
  if (kind === "npm-global") return writable(path.dirname(PKG_DIR));
  return false;
}

/** What the user should do by hand when the app cannot update itself. */
export function manualHint(info) {
  const kind = installKind();
  if (kind === "npx") return "npx fetches the newest version: run  npx piraibqp@latest";
  if (kind === "npm-global") return `Run:  npm install -g piraibqp@${info.version}`;
  if (kind === "npm-local") return `Run in that folder:  npm install piraibqp@${info.version}`;
  return `Download the installer for your system from ${info.url}`;
}

/** npm install: run npm with fixed arguments (no user input reaches the shell). */
function updateNpm(version) {
  const r = spawnSync(process.platform === "win32" ? "npm.cmd" : "npm", ["install", "-g", `piraibqp@${version}`], {
    stdio: "inherit",
    shell: process.platform === "win32", // .cmd files need a shell on Windows; the arguments are fixed
  });
  if (r.status !== 0) throw new Error("npm install failed");
}

/** Standalone install: fetch piraibqp-<v>-app.tar.gz, verify, unpack to <bundle>/app.new. */
async function updateBundle(info, onProgress = () => {}) {
  const name = `piraibqp-${info.version}-app.tar.gz`;
  const asset = info.assets.find((a) => a.name === name);
  const sums = info.assets.find((a) => a.name === "SHA256SUMS.txt");
  if (!asset || !sums) throw new Error(`the release has no ${name} / SHA256SUMS.txt`);
  onProgress(0.1);
  const expected = (await get(sums.url, { max: 1024 * 1024, timeout: 20000 })).toString("utf8").split("\n")
    .map((l) => l.trim().split(/\s+/)).find((x) => x[1] === name)?.[0];
  if (!/^[0-9a-f]{64}$/.test(expected || "")) throw new Error("no checksum for the update");
  onProgress(0.2);
  const tgz = await get(asset.url, { timeout: 180000 });
  onProgress(0.8);
  installArchive(tgz, expected, info.version, BUNDLE_DIR);
  onProgress(1);
}

/** Check an app archive (checksum, file list, version) and unpack it to <bundleDir>/app.new. */
export function installArchive(tgz, expected, version, bundleDir) {
  if (crypto.createHash("sha256").update(tgz).digest("hex") !== expected) throw new Error("the download does not match its checksum");
  const name = "app.tar.gz";
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "piraibqp-update-"));
  try {
    const file = path.join(tmp, name);
    fs.writeFileSync(file, tgz);
    // every entry must sit inside app/ : no absolute paths, no "..", no links
    const list = execFileSync("tar", ["-tvzf", file], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).split("\n").filter(Boolean);
    const names = execFileSync("tar", ["-tzf", file], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).split("\n").filter(Boolean);
    if (!names.length || names.some((n) => !/^(\.\/)?app(\/|$)/.test(n) || n.split(/[\\/]/).includes("..") || path.isAbsolute(n)))
      throw new Error("unexpected files in the update");
    if (list.some((l) => /^[lh]/.test(l))) throw new Error("links in the update");
    const out = path.join(tmp, "x");
    fs.mkdirSync(out);
    execFileSync("tar", ["-xzf", file, "-C", out]);
    const app = path.join(out, "app");
    const pkg = readJSON(path.join(app, "package.json"), {});
    if (pkg.name !== "piraibqp" || pkg.version !== version || !fs.existsSync(path.join(app, "bin", "piraibqp.js")))
      throw new Error("the update is not the expected version");
    const dest = path.join(bundleDir, "app.new");
    fs.rmSync(dest, { recursive: true, force: true });
    fs.cpSync(app, dest, { recursive: true });
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/** Update this copy to info.version. Returns a message for the user. */
export async function applyUpdate(info, onProgress) {
  const kind = installKind();
  if (kind === "npm-global") {
    updateNpm(info.version);
    return `Updated to ${info.version}. Start piraibqp again to use it.`;
  }
  if (kind === "bundle") {
    await updateBundle(info, onProgress);
    return `Version ${info.version} is ready: it is used from the next start of piraibqp.`;
  }
  throw new Error(manualHint(info));
}
