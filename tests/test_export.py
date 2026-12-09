import json
from datetime import datetime

from researchmind.export import daily_log, export


def test_daily_log_reads_entries_under_log_only():
    body = "# 2026-10-28\n\n## Plan\n- not a log\n\n## Log\n- 09:05 first\n- 14:30 second\n  more\n- untimed\n\n## Notes\n- nope\n"
    assert daily_log(body) == [
        {"time": "09:05", "text": "first"},
        {"time": "14:30", "text": "second\nmore"},
        {"time": None, "text": "untimed"},
    ]


def test_export_snapshot(brain, tmp_path):
    brain.log_to_daily("did a thing", now=datetime(2026, 10, 28, 9, 0))
    out = tmp_path / "out" / "brain.json"
    data = export(brain, out)
    assert json.loads(out.read_text()) == json.loads(json.dumps(data, default=str))

    notes = {n["path"]: n for n in data["notes"]}
    a = notes["A.md"]
    assert a["aliases"] == ["Note A"]
    assert a["headings"] == ["Alpha"]
    assert {"target": "Ghost Idea", "resolved": None} in a["links"]
    assert a["backlinks"] == ["Folder/B.md"]
    assert a["related"][0]["path"] == "Folder/B.md"
    assert notes["Folder/Deep/E.md"]["folder"] == "Folder/Deep"
    assert notes["C.md"]["folder"] == ""

    kinds = {n["kind"] for n in data["graph"]["nodes"]}
    assert kinds == {"note", "ghost", "tag"}
    day = next(d for d in data["timeline"] if d["date"] == "2026-10-28")
    assert day["daily"] == "Daily/2026-10-28.md"
    assert day["log"] == [{"time": "09:00", "text": "did a thing"}]
    assert data["overview"]["orphans"] == ["D.md", "Daily/2026-10-28.md"]  # a daily note with no links is an orphan too
