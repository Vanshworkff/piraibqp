# piraibqp

Build IB practice papers from **real past-paper questions**: pick a subject, level, topics and how many marks you
want, and get a printable PDF of the original questions (copied unchanged) with the matching markscheme as an answer
key. It can also add exam-style writing space to PDFs you already have.

The app lives in [`piraibqp/`](piraibqp/). See [piraibqp/README.md](piraibqp/README.md) for how to use it and how it
works.

## Download

Get the file for your computer from the [Releases page](https://github.com/hxous11/piraibqp/releases) (open
**Assets** under the newest release that lists installers). You don't need Node.js or anything else.

| Your computer | Download |
| --- | --- |
| Mac (Apple silicon or Intel, macOS 11+) | `piraibqp-<version>-macos.pkg` |
| Windows 10/11 | `piraibqp-<version>-windows-x64-setup.exe` |
| Ubuntu / Debian | `piraibqp_<version>_amd64.deb` (most PCs) or `_arm64.deb` (ARM) |
| Other Linux | `piraibqp-<version>-linux-x64.tar.gz` or `-linux-arm64.tar.gz` |

Once installed, piraibqp checks for new versions by itself and offers to update, so you only download it once.

Have Node.js 20+? You can use npm instead: `npm install -g piraibqp`, then run `piraibqp`.

## If your computer blocks it

piraibqp is free and made by one person, so the installers are not signed with a paid Apple or Microsoft
certificate. Your computer may warn you the first time. This is expected; here is how to continue.

### macOS: "Apple could not verify…" / "cannot be opened"
1. Double-click the `.pkg` once and close the warning (click **Done** or **OK**, not *Move to Trash*).
2. Open **System Settings → Privacy & Security**, scroll down to **Security**.
3. Next to *"piraibqp-….pkg" was blocked*, click **Open Anyway**, enter your password, then **Open**.
4. The installer starts. Then open **Terminal** and type `piraibqp`.

Or, in Terminal, install it directly (this skips the warning):
```bash
sudo installer -pkg ~/Downloads/piraibqp-*-macos.pkg -target /
```

(Right-click → Open no longer works for this on recent macOS; use *Open Anyway*.)

### Windows: "Windows protected your PC"
- **While downloading**, Edge or Chrome may say the file *isn't commonly downloaded*: click **…** (or the arrow) →
  **Keep** → **Show more** → **Keep anyway**.
- **When you run it**, SmartScreen shows *Windows protected your PC*: click **More info** → **Run anyway**.
- Then start **piraibqp** from the Start menu.
- If Windows 11 says *Smart App Control blocked*, there is no Run-anyway button. Use the npm way instead
  (install [Node.js](https://nodejs.org), then `npm install -g piraibqp` in PowerShell).

### Linux
Linux doesn't block it, but:
- Install a `.deb` with the `./` in front of the file name, from the folder it is in:
  ```bash
  sudo apt install ./piraibqp_<version>_amd64.deb
  ```
  A note like *"Download is performed unsandboxed as root"* is harmless.
- For the `.tar.gz`: unpack it, then run `./piraibqp` in the `piraibqp` folder. If you get *Permission denied*,
  run `chmod +x piraibqp runtime/node` there once.

### Check the download (optional)
Each release has a `SHA256SUMS.txt`. Compare it with `shasum -a 256 <file>` (macOS/Linux) or
`Get-FileHash <file>` (Windows PowerShell).

## Uninstall
Run `piraibqp uninstall` (or **Settings → Uninstall piraibqp** in the app). Your practice papers are kept.

---

[docs/SOURCES.md](docs/SOURCES.md) lists the document sites. `src/qpbank/sources/solver.py`,
`src/qpbank/sources/ibdocs.py` and `tests/test_sources.py` are the owner's own fetcher files, kept as they are;
piraibqp does not use them.
