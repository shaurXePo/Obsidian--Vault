from datetime import datetime

import pytest

from researchmind.brain import NoteNotFound


def test_related_explains_why(brain):
    related = {r.path: r for r in brain.related("A")}
    assert "links both ways" in related["Folder/B.md"].reasons
    assert any("Ghost Idea" in reason for reason in related["Folder/Deep/E.md"].reasons)
    assert related["Folder/B.md"].score > related["C.md"].score
    assert "A.md" not in related


def test_connection_prefers_links_then_falls_back_to_tags(brain):
    chain = brain.connection("A", "Folder/Deep/E")
    assert [s["node"] for s in chain] in (
        ["A.md", "Folder/B.md", "Folder/Deep/E.md"],
        ["A.md", "ghost:ghost idea", "Folder/Deep/E.md"],
    )
    assert brain.connection("D", "A") is None


def test_create_note_never_overwrites_or_escapes(brain, vault):
    path = brain.create_note("New: idea/plan?", "See [[A]].", tags=["#idea"])
    assert path == "Inbox/New idea plan.md"
    text = (vault / path).read_text()
    assert text.startswith("---\n") and "tags:\n- idea" in text
    assert "Inbox/New idea plan.md" in brain.index.backlinks("A.md")

    with pytest.raises(FileExistsError):
        brain.create_note("A", "duplicate name")
    for folder in ("../outside", "/etc", ".obsidian", "a/../../b"):
        with pytest.raises(ValueError):
            brain.create_note("Escape", "x", folder=folder)
    with pytest.raises(ValueError):
        brain.create_note("///", "x")
    assert not (vault.parent / "outside").exists()


def test_append_keeps_existing_text(brain, vault):
    before = (vault / "D.md").read_text()
    brain.append_to_note("D", "More about [[C]].")
    after = (vault / "D.md").read_text()
    assert after.startswith(before) and after.endswith("More about [[C]].\n")
    assert "D.md" in brain.index.backlinks("C.md")
    with pytest.raises(NoteNotFound):
        brain.append_to_note("Nope", "x")


def test_daily_log_goes_under_log_heading(brain, vault):
    day = vault / "Daily" / "2026-10-28.md"
    day.parent.mkdir()
    day.write_text("# 2026-10-28\n\n## Plan\n- study\n\n## Log\n\n## Notes\nkeep me\n")

    brain.log_to_daily("first", now=datetime(2026, 10, 28, 9, 5))
    brain.log_to_daily("second\nline two", now=datetime(2026, 10, 28, 14, 30))

    assert day.read_text() == (
        "# 2026-10-28\n\n## Plan\n- study\n\n## Log\n"
        "- 09:05 first\n- 14:30 second\n  line two\n\n## Notes\nkeep me\n"
    )


def test_daily_log_creates_note(brain, vault):
    path = brain.log_to_daily("hello", now=datetime(2026, 1, 2, 3, 4))
    assert path == "Daily/2026-01-02.md"
    assert (vault / path).read_text() == "# 2026-01-02\n\n## Log\n- 03:04 hello\n"
