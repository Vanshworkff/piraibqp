# Sources

## Default site: `https://dl.ibdocs.re` (`PIRAIBQP_SITE` to change)
piraibqp (`piraibqp/src/site.js`) reads it with its bundled headless Chrome, identified as `piraibqp/0.1 (personal study tool)`,
one page at a time with a pause:

- `/past-papers-by-subject` and `/past-papers-by-subject/<subject>`: subjects and every paper/markscheme with its
  session. Titles give level, paper, zone, language and markscheme flag; only English documents are used.
- `/subject-guides/...`: the subject guides; the latest English guide with exams already sat supplies the
  topics/subtopics.
- `/documents/<slug>`: the viewer loads `/p/.../<file>.pdf`; that response is saved. Only the sessions you choose are
  fetched, once.

No stealth or fingerprint tricks and no challenge solving: if a site shows a verification page, piraibqp stops.
`robots.txt` on that site disallows `/api/` and `/d/`; piraibqp uses neither.

## Sites that block scripts
`dl.pirateib.sh` and `arrib.cc` answer scripts with a Cloudflare challenge, which piraibqp does not solve.
