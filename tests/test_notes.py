from researchmind.notes import LinkResolver, WikiLink, parse_note

from conftest import NOTES


def test_links_skip_code_attachments_and_keep_heading_and_alias():
    note = parse_note(NOTES["A.md"], "A.md")
    assert [l.target for l in note.links] == ["B", "Ghost Idea", "C"]
    assert note.links[2] == WikiLink("C", heading="Details", alias="see C")


def test_tags_merge_frontmatter_and_inline_lowercased():
    note = parse_note(NOTES["A.md"], "A.md")
    assert note.tags == ["ml", "optim", "muon"]


def test_tag_rules():
    text = "#ok #1984 #y2k ## Heading\nurl http://x.io/#frag [[#Sub]] [x](#anchor) C# #nested/tag"
    assert parse_note(text, "n.md").tags == ["ok", "y2k", "nested/tag"]


def test_frontmatter_aliases_and_headings():
    note = parse_note(NOTES["C.md"], "C.md")
    assert note.aliases == ["Cee", "Sea"]
    assert note.headings == ["Details"]
    assert note.title == "C"
    assert not note.body.startswith("---")


def test_broken_frontmatter_is_ignored_not_fatal():
    note = parse_note("---\ntags: [unclosed\n---\nBody #real\n", "x.md")
    assert note.frontmatter == {}
    assert note.tags == ["real"]


def test_resolver_matches_like_obsidian():
    r = LinkResolver([
        ("A.md", []),
        ("Folder/B.md", []),
        ("Other/B.md", []),
        ("Folder/Deep/B.md", []),
        ("C.md", ["Cee"]),
    ])
    assert r.resolve("a") == "A.md"                       # case-insensitive
    assert r.resolve("B") == "Folder/B.md"                # ambiguous name → nearest the root
    assert r.resolve("Other/B") == "Other/B.md"           # explicit path
    assert r.resolve("Deep/B.md") == "Folder/Deep/B.md"   # end of a path, with .md
    assert r.resolve("Cee") == "C.md"                     # alias
    assert r.resolve("Missing") is None
