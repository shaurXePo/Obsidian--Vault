"""Command line: `researchmind index|search|related|path|overview|log|serve`."""

from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="researchmind", description="A knowledge-graph brain for your Obsidian vault.")
    parser.add_argument("--vault", type=Path, help="vault folder (default: $RESEARCHMIND_VAULT, else ./vault)")
    sub = parser.add_subparsers(dest="command", required=True)

    sub.add_parser("index", help="update the index and show what changed")
    p = sub.add_parser("search", help="full-text search")
    p.add_argument("query", nargs="+")
    p.add_argument("-n", "--limit", type=int, default=10)
    p = sub.add_parser("read", help="show a note with its links and backlinks")
    p.add_argument("note", nargs="+")
    p = sub.add_parser("related", help="notes connected to a note, and why")
    p.add_argument("note", nargs="+")
    p = sub.add_parser("path", help="how two notes are connected")
    p.add_argument("from_note")
    p.add_argument("to_note")
    sub.add_parser("overview", help="hubs, tags, wanted notes, orphans")
    p = sub.add_parser("log", help="add a line to today's daily note")
    p.add_argument("text", nargs="+")
    sub.add_parser("serve", help="run the MCP server on stdio (for Claude)")
    p = sub.add_parser("export", help="write a JSON snapshot of the brain for the web app")
    p.add_argument("out", type=Path, nargs="?", default=None, help="default: web/data/brain.json")

    args = parser.parse_args(argv)
    if args.vault:
        os.environ["RESEARCHMIND_VAULT"] = str(args.vault.expanduser().resolve())

    # Imported after RESEARCHMIND_VAULT is set, so the server's brain uses it.
    from . import server

    if args.command == "serve":
        server.main()
        return 0

    try:
        if args.command == "index":
            from .brain import Brain

            b = Brain()
            r = b.refresh()
            c = b.index.counts()
            print(f"+{r.added} new, ~{r.updated} changed, -{r.removed} removed · "
                  f"{c['notes']} notes, {c['links']} links, {c['tags']} tags")
        elif args.command == "search":
            print(server.search_notes(" ".join(args.query), args.limit))
        elif args.command == "read":
            print(server.read_note(" ".join(args.note)))
        elif args.command == "related":
            print(server.related_notes(" ".join(args.note)))
        elif args.command == "path":
            print(server.find_connection(args.from_note, args.to_note))
        elif args.command == "overview":
            print(server.vault_overview())
        elif args.command == "log":
            print(server.log_to_daily(" ".join(args.text)))
        elif args.command == "export":
            from .brain import Brain
            from .config import PROJECT_ROOT
            from .export import export

            out = args.out or PROJECT_ROOT / "web" / "data" / "brain.json"
            data = export(Brain(), out)
            print(f"Exported {len(data['notes'])} notes, {len(data['graph']['edges'])} graph edges → {out}")
    except (ValueError, FileNotFoundError, FileExistsError, server.ToolError) as e:
        print(f"error: {e}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
