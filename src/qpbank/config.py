"""Local-only storage. Everything lives in one folder; no cloud, no account."""
import os
import sys
from pathlib import Path


def data_dir() -> Path:
    override = os.getenv("QPBANK_HOME")
    if override:
        base = Path(override)
    elif sys.platform == "darwin":
        base = Path.home() / "Library" / "Application Support" / "qpbank"
    elif os.name == "nt":
        base = Path(os.getenv("APPDATA", Path.home())) / "qpbank"
    else:
        base = Path(os.getenv("XDG_DATA_HOME", Path.home() / ".local" / "share")) / "qpbank"
    for sub in ("papers", "out"):
        (base / sub).mkdir(parents=True, exist_ok=True)
    return base
