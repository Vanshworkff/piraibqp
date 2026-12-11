# Sources

**Status: not implemented for pirateib.sh.** I could not inspect the site (network blocked from the build environment and from the device sandbox), and I chose not to write a scraper aimed at that site's catalogue. The source layer is therefore generic:

1. `sources/local.py`: point at any folder of paper + markscheme PDFs you already have (or downloaded yourself).
2. `sources/base.fetch_with_fallback(rel_path, mirrors, dest)`: tries each base URL from your own config in order and keeps the first valid PDF. You supply mirror base URLs and relative paths; a catalogue/manifest adapter for a specific site can be added as a small module under `sources/` by you, matching its directory naming.

Open questions for whoever writes the adapter: how the site names papers vs markschemes, how sessions/subjects are encoded, and whether a directory listing is available.
