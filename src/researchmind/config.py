"""Where things live. Override the vault location with RESEARCHMIND_VAULT."""

import os
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[2]

DAILY_FOLDER = "Daily"
INBOX_FOLDER = "Inbox"


def vault_path() -> Path:
    raw = os.environ.get("RESEARCHMIND_VAULT") or PROJECT_ROOT / "vault"
    return Path(raw).expanduser().resolve()


def db_path(vault: Path) -> Path:
    # A dot-folder, so Obsidian ignores it.
    return vault / ".researchmind" / "index.db"
