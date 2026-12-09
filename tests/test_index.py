from researchmind.index import VaultIndex

from conftest import touch_later


def test_refresh_is_incremental(vault):
    ix = VaultIndex(vault, ":memory:")
    first = ix.refresh()
    assert (first.added, first.updated, first.removed) == (5, 0, 0)  # .obsidian skipped

    assert not ix.refresh().changed

    file = vault / "D.md"
    file.write_text("Now links to [[A]].\n")
    touch_later(file)
    (vault / "C.md").unlink()
    r = ix.refresh()
    assert (r.added, r.updated, r.removed) == (0, 1, 1)
    assert "D.md" in ix.backlinks("A.md")


def test_links_resolve_and_re_resolve_when_target_appears(vault):
    ix = VaultIndex(vault, ":memory:")
    ix.refresh()
    assert dict(ix.outgoing("A.md")) == {"B": "Folder/B.md", "Ghost Idea": None, "C": "C.md"}
    assert ix.backlinks("A.md") == ["Folder/B.md"]

    (vault / "Ghost Idea.md").write_text("Now it exists.\n")
    ix.refresh()
    assert dict(ix.outgoing("A.md"))["Ghost Idea"] == "Ghost Idea.md"
    assert ix.backlinks("Ghost Idea.md") == ["A.md", "Folder/Deep/E.md"]


def test_search_ranks_titles_and_aliases_and_survives_odd_input(brain):
    ix = brain.index
    assert ix.search("spectr")[0].path == "C.md"          # prefix match in body
    assert ix.search("sea")[0].path == "C.md"             # alias
    assert ix.search('what is C++ "AND" (eigen*') != []   # FTS syntax can't break it
    assert ix.search("!!!") == []
    # No note has both words → falls back to OR.
    assert {h.path for h in ix.search("eigenvalues spectral")} == {"C.md", "D.md"}


def test_find_accepts_titles_paths_aliases_and_links(brain):
    ix = brain.index
    for name in ("B", "b", "Folder/B", "Folder/B.md", "[[B|x]]", "[[B#Sub]]"):
        assert ix.find(name) == "Folder/B.md"
    assert ix.find("Sea") == "C.md"
    assert ix.find("Bee") is None  # a heading is not a name


def test_tags_hubs_orphans_unwritten(brain):
    ix = brain.index
    assert ix.notes_tagged("ml") == ["A.md", "Folder/B.md"]           # includes ml/optim
    assert ix.notes_tagged("ml", nested=False) == ["A.md"]
    assert ix.notes_tagged("#MUON") == ["A.md", "Folder/Deep/E.md"]
    assert ix.orphans() == ["D.md"]
    assert ix.unwritten() == [("Ghost Idea", 2)]
    assert ix.hubs() == [("A.md", 1), ("C.md", 1), ("Folder/B.md", 1), ("Folder/Deep/E.md", 1)]
    assert ix.recent(folder="Folder", limit=10)[0][0].startswith("Folder/")
