"""Deterministic extraction of an SUT study map (HTML page printed to PDF) into curriculum drafts.

Input is the positioned words of the PDF (`pdftotext -bbox-layout` output); no AI model and no
guessing. Each program becomes one draft with page provenance. What the layout does not state is
left empty (for example how many options of an elective group are required) and anything that
cannot be read is reported in `notes`, never invented or dropped silently.

Layout read here: "<name> Program" headings, "Level N" headings, a vertical "Fall"/"Spring"
label per semester block, course boxes in fixed columns (code, title, `CH CNT SWL`, `LEC TUT LAB`,
prerequisite codes), "Internship <code> <title> CH n SWL n CNT n" rows, and "<code>: <title>"
elective group headings followed by indented "<code>: <title>" options.
"""

import html
import re
from dataclasses import dataclass

CODE = re.compile(r"^[A-Z]{2,6}[0-9][0-9A-Z]{0,4}$")
WORD = re.compile(r'<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)</word>')
PAGE = re.compile(r'<page width="([\d.]+)" height="([\d.]+)">')
TERMS = ("Fall", "Spring", "Summer")
COLUMN_WIDTH = 95.9
ROW_TOLERANCE = 2.5
HEADER_LIMIT = 32  # browser print header (date, file name)
FOOTER_MARGIN = 28  # browser print footer (file path and page number)
PAGE_GAP = 12.0
PREREQUISITE_ZONE = 45.0  # prerequisite codes sit in the rows right below LEC/TUT/LAB
HEADING_HEIGHT = 16
TOTALS = {"CH", "SWL", "CNT", "TCH", "TSWL", "TCNT"}


@dataclass(frozen=True)
class Word:
    page: int
    x: float
    y: float  # top, continuous across pages
    x1: float
    y1: float
    text: str


def words_from_bbox(document: str) -> list[Word]:
    """Words of every page on one continuous vertical axis.

    Print headers, footers and blank page margins are removed, so a course box split by a page
    break keeps its parts close together, as on the original HTML page.
    """
    words: list[Word] = []
    offset = 0.0
    for number, chunk in enumerate(document.split("<page ")[1:], start=1):
        size = PAGE.search("<page " + chunk)
        height = float(size.group(2)) if size else 595.0
        found = [
            (float(x0), float(y0), float(x1), float(y1), html.unescape(text))
            for x0, y0, x1, y1, text in WORD.findall(chunk)
            if HEADER_LIMIT <= float(y0) <= height - FOOTER_MARGIN
        ]
        if not found:
            continue
        first = min(f[1] for f in found)
        last = max(f[3] for f in found)
        for x0, y0, x1, y1, text in found:
            words.append(Word(number, x0, offset + y0 - first, x1, offset + y1 - first, text))
        offset += last - first + PAGE_GAP
    return words


def _rows(words: list[Word]) -> list[list[Word]]:
    rows: list[list[Word]] = []
    for word in sorted(words, key=lambda w: (w.y, w.x)):
        if rows and abs(rows[-1][0].y - word.y) <= ROW_TOLERANCE:
            rows[-1].append(word)
        else:
            rows.append([word])
    return [sorted(row, key=lambda w: w.x) for row in rows]


def _text(words) -> str:
    return " ".join(w.text for w in sorted(words, key=lambda w: (round(w.y), w.x))).strip()


def _number(words, x, tolerance=8.0):
    hit = [w for w in words if abs(w.x - x) <= tolerance and w.text.isdigit()]
    return int(hit[0].text) if hit else None


def _stated_total(words, totals, y):
    """The semester's stated total credit hours (TCH), read beside the course block."""
    near = [t for t in totals if abs(t.y - y) < 100]
    if not near:
        return None
    label = min(near, key=lambda t: abs(t.y - y))
    value = [w for w in words if abs(w.y - label.y) <= ROW_TOLERANCE and label.x < w.x and w.text.isdigit()]
    return int(min(value, key=lambda w: w.x).text) if value else None


class _Program:
    def __init__(self, title, page):
        self.title = title
        self.first_page = page
        self.last_page = page
        self.levels: dict[int, dict] = {}
        self.groups: list[dict] = []
        self.notes: list[str] = []

    def level(self, number):
        return self.levels.setdefault(number, {"level": number, "label": f"Level {number}", "terms": [], "courses": []})

    def term(self, level, label, y):
        terms = self.level(level)["terms"]
        for term in terms:
            if term["label"] == label and abs(term["_y"] - y) < 120:
                return term
        terms.append({"label": label, "courses": [], "_y": y})
        return terms[-1]


def extract(document: str) -> list[dict]:
    """One draft body per program: programTitle, levels, electiveGroups, sourcePages, notes."""
    words = words_from_bbox(document)
    rows = _rows(words)
    headings = []  # (y, kind, value, page)
    for row in rows:
        big = [w for w in row if w.y1 - w.y > HEADING_HEIGHT and w.text not in TERMS]
        if row[0].x < 80 and big and big[0] is row[0]:
            headings.append((row[0].y, "program", _text(big), row[0].page))
        elif row[0].x < 100 and re.fullmatch(r"Level (\d{1,2})", _text(row)):
            headings.append((row[0].y, "level", int(_text(row).split()[1]), row[0].page))
    labels = [w for w in words if w.x < 110 and w.text in TERMS]

    def context(y):
        program = level = None
        for hy, kind, value, page in headings:
            if hy > y:
                break
            if kind == "program":
                program, level = (value, page), None
            else:
                level = value
        return program, level

    programs: dict[str, _Program] = {}

    def program_for(y):
        (title, page), level = (lambda c: (c[0] or (None, None), c[1]))(context(y))
        if title is None:
            return None, level
        return programs.setdefault(title, _Program(title, page)), level

    for column in range(6):
        left = 121.77 + column * COLUMN_WIDTH
        inside = [w for w in words if left - 2 <= w.x < left + COLUMN_WIDTH - 4 and w.x < 697]
        digits = [w for w in inside if w.text.isdigit()]

        def at(y, dx, pool=digits):
            return [w for w in pool if abs(w.y - y) <= ROW_TOLERANCE and abs(w.x - (left + dx)) <= 8]

        previous_b = float("-inf")
        for anchor in sorted((w for w in digits if abs(w.x - left) <= 8), key=lambda w: w.y):
            y_a = anchor.y
            second = [w for w in digits if abs(w.x - left) <= 8 and 14 < w.y - y_a < 21]
            if not second or not at(y_a, 60):
                continue  # not a CH/CNT/SWL row (a LEC/TUT/LAB row, or a stray number)
            y_b = second[0].y
            floor = max(y_a - 120, previous_b + PREREQUISITE_ZONE)
            previous_b = y_b
            program, level = program_for(y_a)
            if program is None or level is None:
                continue
            codes = [w for w in inside if floor < w.y < y_a - 1 and CODE.match(w.text)]
            if not codes:
                program.notes.append(f"A course box without a code on page {anchor.page}.")
                continue
            top = min(codes, key=lambda w: w.y)
            title = [w for w in inside if w is not top and top.y - 1 <= w.y < y_a - 1 and not w.text.isdigit()]
            near = [w for w in labels if abs((w.y + w.y1) / 2 - y_a) < 90]
            if not near:
                program.notes.append(f"{top.text}: no semester label next to it on page {top.page}.")
                continue
            label = min(near, key=lambda w: abs((w.y + w.y1) / 2 - y_a)).text
            below = [w for w in inside if y_b + 4 < w.y < y_b + PREREQUISITE_ZONE and CODE.match(w.text)]
            course = {
                "code": top.text,
                "title": _text(title) or top.text,
                "creditHours": _number(at(y_a, 0), left),
                "contactHours": _number(at(y_a, 30), left + 30),
                "workload": _number(at(y_a, 60), left + 60),
                "lecture": _number(at(y_b, 0), left),
                "tutorial": _number(at(y_b, 30), left + 30),
                "lab": _number(at(y_b, 60), left + 60),
                "prerequisites": [w.text for w in sorted(below, key=lambda w: (w.y, w.x))],
                "sourcePage": top.page,
                "_y": y_a,
                "_x": column,
            }
            if not title:
                program.notes.append(f"{top.text}: no title found on page {top.page}.")
            program.term(level, label, y_a)["courses"].append(course)
            program.last_page = max(program.last_page, anchor.page)

    for row in rows:
        texts = [w.text for w in row]
        if texts and texts[0] == "Internship" and len(texts) > 2 and CODE.match(texts[1]):
            program, level = program_for(row[0].y)
            if program is None or level is None:
                continue
            end = next((i for i, w in enumerate(row) if i > 1 and (w.text in TOTALS or w.x > 500)), len(row))
            values = {}
            for key in ("CH", "SWL", "CNT"):
                label = next((w for w in words if w.text == key and abs(w.y - row[0].y) < 40 and 500 < w.x < 697), None)
                value = next((w for w in sorted(words, key=lambda w: w.x)
                              if label and abs(w.y - label.y) <= ROW_TOLERANCE and label.x < w.x < 697 and w.text.isdigit()), None)
                values[key] = int(value.text) if value else None
            program.level(level)["courses"].append({
                "code": texts[1], "title": " ".join(texts[2:end]), "kind": "internship",
                "creditHours": values["CH"], "workload": values["SWL"], "contactHours": values["CNT"],
                "prerequisites": [], "sourcePage": row[0].page,
            })
            continue
        head = row[0]
        if head.text.endswith(":") and CODE.match(head.text[:-1]):
            program, _ = program_for(head.y)
            if program is None:
                continue
            entry = {"code": head.text[:-1], "title": _text(row[1:]), "sourcePage": head.page}
            if head.x < 95:
                program.groups.append({**entry, "options": []})
            elif program.groups:
                program.groups[-1]["options"].append(entry)
            program.last_page = max(program.last_page, head.page)

    totals = [w for w in words if w.text == "TCH" and 690 < w.x < 720]
    drafts = []
    for program in programs.values():
        group_codes = {g["code"] for g in program.groups}
        levels = [program.levels[n] for n in sorted(program.levels)]
        for level in levels:
            for term in level["terms"]:
                stated = _stated_total(words, totals, term["_y"])
                summed = sum(c["creditHours"] or 0 for c in term["courses"])
                if stated is None:
                    program.notes.append(f"Level {level['level']} {term['label']}: no TCH total to check against.")
                elif stated != summed or any(c["creditHours"] is None for c in term["courses"]):
                    program.notes.append(
                        f"Level {level['level']} {term['label']}: credit hours read add up to {summed}, the source states {stated}."
                    )
            level["terms"].sort(key=lambda t: t.pop("_y"))
            for term in level["terms"]:
                term["courses"].sort(key=lambda c: (c.pop("_y"), c.pop("_x")))
                for course in term["courses"]:
                    if course["code"] in group_codes:
                        course["kind"] = "elective"
        drafts.append({
            "programTitle": program.title,
            "levels": levels,
            "electiveGroups": program.groups,
            "sourcePages": [program.first_page, program.last_page],
            "notes": program.notes,
        })
    return drafts
