// Where piraibqp keeps its index, cached PDFs and settings.
// PIRAIBQP_HOME wins; otherwise <package>/data when writable (what a normal npm install gives), or for
// the standalone installers <install folder>/data (outside app/, so updates that replace app/ keep it);
// falling back to the per-user data folder of the OS.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const PKG_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
/** Installed from a standalone installer: <folder>/runtime + <folder>/app (this package). */
export const BUNDLE_DIR = fs.existsSync(path.join(PKG_DIR, "..", "runtime")) && path.basename(PKG_DIR) === "app" ? path.dirname(PKG_DIR) : null;

function writable(dir) {
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.accessSync(dir, fs.constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

export function osDataDir() {
  const home = os.homedir();
  if (process.platform === "darwin") return path.join(home, "Library", "Application Support", "piraibqp");
  if (process.platform === "win32") return path.join(process.env.APPDATA || path.join(home, "AppData", "Roaming"), "piraibqp");
  return path.join(process.env.XDG_DATA_HOME || path.join(home, ".local", "share"), "piraibqp");
}

let cached;
export function dataDir() {
  if (cached) return cached;
  const local = BUNDLE_DIR ? path.join(BUNDLE_DIR, "data") : path.join(PKG_DIR, "data");
  const candidates = [process.env.PIRAIBQP_HOME, local, osDataDir()].filter(Boolean);
  cached = candidates.find(writable) || osDataDir();
  return cached;
}

export const sub = (...parts) => {
  const p = path.join(dataDir(), ...parts);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  return p;
};

export function readJSON(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
}

export function writeJSON(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value));
  fs.renameSync(tmp, file);
}

const DEFAULT_SETTINGS = {
  outDir: path.join(os.homedir(), "Documents", "IB practice papers"),
  answerKey: "appended",
  writingSpace: true, // boxed dotted lines after each written question, 2 per mark
  checkUpdates: true, // look for a newer GitHub release once a day
  cacheMB: 200,
};

export function settings() {
  return { ...DEFAULT_SETTINGS, ...readJSON(sub("settings.json"), {}) };
}

export function saveSettings(patch) {
  writeJSON(sub("settings.json"), { ...settings(), ...patch });
}
