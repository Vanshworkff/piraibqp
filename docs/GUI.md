# GUI brainstorm (local-only, no account)

Same core library; only the shell differs.

| Option | Pros | Cons |
|---|---|---|
| Textual TUI (first) | Zero extra deps, fast to build, fits terminal comfort | No inline PDF preview |
| Tauri/Electron + web UI | Best PDF preview (pdf.js), nice picking UX | Needs Python sidecar; bigger bundle |
| PySide6 (Qt) | One language, native PDF view (QtPdf), PyInstaller-friendly | ~100 MB bundle, Qt learning curve |
| Local web UI (`qpbank serve` on 127.0.0.1, opens browser) | Reuses core, pdf.js preview, tiny dependency | Not a "real" app unless wrapped |

Recommendation: finish the TUI, then add `qpbank serve` (local web UI) — cheapest path to preview-while-picking; wrap in a webview later if you want an app icon.
State: all in `bank.db` + `out/` (bookmarks, history, tags, in-progress paper drafts). Export/import = copy the folder.
