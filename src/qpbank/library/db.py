"""SQLite bank. One file, local, portable."""
import sqlite3
from pathlib import Path

SCHEMA = """
CREATE TABLE IF NOT EXISTS papers(
  id INTEGER PRIMARY KEY, path TEXT UNIQUE, kind TEXT CHECK(kind IN('paper','markscheme')),
  subject TEXT, level TEXT, session TEXT, paper_no TEXT, tz TEXT, pages INTEGER);
CREATE TABLE IF NOT EXISTS questions(
  id INTEGER PRIMARY KEY, paper_id INTEGER REFERENCES papers(id),
  label TEXT, page_first INTEGER, page_last INTEGER,
  y0 REAL, y1 REAL, marks INTEGER, topic TEXT);
CREATE TABLE IF NOT EXISTS ms_regions(
  id INTEGER PRIMARY KEY, question_id INTEGER REFERENCES questions(id),
  paper_id INTEGER REFERENCES papers(id), page_first INTEGER, page_last INTEGER, y0 REAL, y1 REAL);
CREATE TABLE IF NOT EXISTS tags(question_id INTEGER REFERENCES questions(id), tag TEXT,
  PRIMARY KEY(question_id, tag));
CREATE TABLE IF NOT EXISTS history(id INTEGER PRIMARY KEY, built_at TEXT, out_path TEXT, question_ids TEXT);
"""


def connect(path: str | Path) -> sqlite3.Connection:
    con = sqlite3.connect(path)
    con.row_factory = sqlite3.Row
    con.executescript(SCHEMA)
    return con
