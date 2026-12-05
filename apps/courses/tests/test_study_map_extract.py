"""Deterministic SUT study-map extraction from positioned PDF words (pdftotext -bbox-layout)."""

from io import StringIO

import pytest
from django.core.management import CommandError, call_command

from apps.courses.study_map_extract import extract

COL = (121.77, 217.65)


def word(x, y, text, height=13.0, width=30.0):
    return f'<word xMin="{x}" yMin="{y}" xMax="{x + width}" yMax="{y + height}">{text}</word>'


def page(*words):
    header = word(24, 15.3, "27/08/2026,") + word(432, 15.3, "sut_study_map.html")
    footer = word(24, 580, "file:///C:/somewhere/sut_study_map.html")
    return '<page width="841.92" height="594.96">' + header + "".join(words) + footer + "</page>"


def box(column, code_y, code, title, row_a, row_b, prerequisites=(), y_a=None):
    x = COL[column]
    y_a = y_a if y_a is not None else code_y + 61.5
    out = [word(x, code_y, code)]
    out += [word(x, code_y + 17.6 + 13.2 * i, part) for i, part in enumerate(title)]
    out += [word(x + 30 * i, y_a, v) for i, v in enumerate(row_a) if v is not None]
    out += [word(x + 30 * i, y_a + 17.6, v) for i, v in enumerate(row_b) if v is not None]
    out += [word(x, y_a + 35.1 + 13 * i, p) for i, p in enumerate(prerequisites)]
    return out


def document(tch_fall="7", tch_spring="3"):
    first = page(
        word(77.86, 104, "Test", 19.5), word(130, 104, "Program", 19.5),
        word(77.86, 139.3, "Level", 15.2), word(113.2, 139.3, "1", 15.2),
        word(90.8, 220.7, "Fall", 18.2),
        *box(0, 174.7, "CET111", ["Introduction"], ("4", "6", "180"), ("3", "0", "3")),
        *box(1, 174.7, "CET112", ["Object", "Oriented"], ("3", "4", "120"), ("2", "0", "2"), ["CET111", "GEN011"]),
        word(697.1, 174.7, "TCH"), word(741.8, 174.7, tch_fall),
        # A semester block cut by the page break: code and label here, the rest on the next page.
        word(90.8, 520, "Spring", 32),
        word(121.77, 540, "CET211"),
        word(697.1, 540, "TCH"), word(741.8, 540, tch_spring),
    )
    second = page(
        word(121.77, 94.2, "Data"), word(160, 94.2, "Structures"),
        word(121.77, 127.9, "3"), word(151.78, 127.9, "4"), word(181.79, 127.9, "120"),
        word(121.77, 145.4, "2"), word(151.78, 145.4, "0"), word(181.79, 145.4, "2"),
        word(560, 183, "CH"), word(600, 183, "3"),
        word(77.86, 200, "Internship"), word(150, 200, "CET191"), word(200, 200, "CET"),
        word(230, 200, "Internship"), word(290, 200, "I"), word(560, 200, "SWL"), word(600, 200, "180"),
        word(560, 217, "CNT"), word(600, 217, "6"), word(700, 200, "TSWL"), word(745, 200, "930"),
        word(77.86, 300, "HUMUE1:"), word(140, 300, "University"), word(200, 300, "Elective"), word(250, 300, "I"),
        word(107.13, 315, "HUM141:"), word(160, 315, "Principles"), word(220, 315, "of"), word(240, 315, "Economics"),
        word(107.13, 330, "HUM151:"), word(160, 330, "History"),
    )
    return first + second


def test_programs_levels_semesters_courses_and_provenance_are_read():
    [program] = extract(document())
    assert program["programTitle"] == "Test Program" and program["sourcePages"] == [1, 2]
    assert program["notes"] == []
    [level] = program["levels"]
    fall, spring = level["terms"]
    assert fall["label"] == "Fall" and [c["code"] for c in fall["courses"]] == ["CET111", "CET112"]
    oop = fall["courses"][1]
    assert oop == {
        "code": "CET112", "title": "Object Oriented", "creditHours": 3, "contactHours": 4, "workload": 120,
        "lecture": 2, "tutorial": 0, "lab": 2, "prerequisites": ["CET111", "GEN011"], "sourcePage": 1,
    }
    [split] = spring["courses"]
    assert (split["code"], split["title"], split["creditHours"], split["sourcePage"]) == ("CET211", "Data Structures", 3, 1)


def test_internships_and_elective_groups_keep_what_the_source_states():
    [program] = extract(document())
    [internship] = program["levels"][0]["courses"]
    assert internship == {
        "code": "CET191", "title": "CET Internship I", "kind": "internship", "creditHours": 3,
        "workload": 180, "contactHours": 6, "prerequisites": [], "sourcePage": 2,
    }
    [group] = program["electiveGroups"]
    assert group["code"] == "HUMUE1" and group["title"] == "University Elective I"
    assert [o["code"] for o in group["options"]] == ["HUM141", "HUM151"]
    assert "select" not in group  # the source does not say how many options are required


def test_a_credit_total_that_does_not_match_the_source_is_reported():
    [program] = extract(document(tch_fall="8"))
    assert program["notes"] == ["Level 1 Fall: credit hours read add up to 7, the source states 8."]


def test_command_lists_programs_and_never_stores_without_a_major(tmp_path):
    source = tmp_path / "map.html"
    source.write_text(document(), encoding="utf-8")
    out = StringIO()
    call_command("import_study_map", "--bbox", str(source), "--list", stdout=out)
    assert out.getvalue().startswith("Test Program | pages 1-2 | 3 courses | 0 notes")
    with pytest.raises(CommandError):
        call_command("import_study_map", "--bbox", str(source), "--program", "Test Program")
    out = StringIO()
    call_command("import_study_map", "--bbox", str(source), "--program", "Test Program", "--major", "M1",
                 "--label", "2026", "--dry-run", stdout=out)
    assert '"extractor": "sut-study-map-v1"' in out.getvalue() and '"majorId": "M1"' in out.getvalue()
