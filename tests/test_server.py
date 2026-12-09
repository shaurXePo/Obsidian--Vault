import asyncio

import pytest

from researchmind import server
from mcp.server.mcpserver.exceptions import ToolError


@pytest.fixture
def served(brain, monkeypatch):
    monkeypatch.setattr(server, "_brain", brain)
    return server


def test_all_tools_are_registered():
    names = {t.name for t in asyncio.run(server.mcp.list_tools())}
    assert names == {
        "search_notes", "read_note", "related_notes", "find_connection", "list_notes",
        "vault_overview", "create_note", "append_to_note", "log_to_daily",
    }


def test_tools_return_readable_markdown(served):
    assert "[[C]]" in served.search_notes("spectral")
    page = served.read_note("[[A]]")
    assert "Linked from: [[B]]" in page and "[[Ghost Idea]] (not written yet)" in page
    assert "[[B]] (score" in served.related_notes("A")
    overview = served.vault_overview()
    assert "5 notes" in overview and "[[Ghost Idea]] (2)" in overview and "Orphans" in overview
    assert served.list_notes(tag="muon").count("- [[") == 2


def test_tools_see_edits_made_in_obsidian(served, vault):
    (vault / "Fresh.md").write_text("brand new thought about quasars\n")
    assert "[[Fresh]]" in served.search_notes("quasars")


def test_errors_reach_the_model_with_their_message(served):
    with pytest.raises(ToolError, match="No note matches 'does not exist'"):
        asyncio.run(server.mcp.call_tool("read_note", {"note": "does not exist"}))
    with pytest.raises(ToolError, match="already exists"):
        asyncio.run(server.mcp.call_tool("create_note", {"title": "A", "content": "x"}))


def test_tools_are_marked_read_only_or_non_destructive():
    tools = {t.name: t.annotations for t in asyncio.run(server.mcp.list_tools())}
    assert tools["search_notes"].read_only_hint is True
    assert tools["create_note"].read_only_hint is False
    assert tools["create_note"].destructive_hint is False
