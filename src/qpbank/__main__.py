"""qpbank entry point. `qpbank` opens the TUI; subcommands are scriptable."""
import argparse
import sys

from . import __version__


def main(argv=None) -> int:
    p = argparse.ArgumentParser(prog="qpbank", description=__doc__)
    p.add_argument("--version", action="version", version=__version__)
    sub = p.add_subparsers(dest="cmd")
    ing = sub.add_parser("ingest", help="index paper+markscheme PDFs from a folder")
    ing.add_argument("folder")
    sub.add_parser("tui", help="open the terminal UI (default)")
    args = p.parse_args(argv)

    if args.cmd == "ingest":
        from .library.ingest import ingest_folder
        n_p, n_q = ingest_folder(args.folder)
        print(f"Indexed {n_p} paper(s), {n_q} question(s).")
        return 0
    from .tui.app import run
    run()
    return 0


if __name__ == "__main__":
    sys.exit(main())
