"""Typed shapes for `records.data`, mirroring the reference zod schemas with dataclasses.

Sources: reference/tilwa/src/server/catalog.ts (faculty, major, course),
knowledge.ts (concept, edge, graph, release, objective), question-bank.ts (draftItem).
Unknown keys are kept in `extra` and written back, so a read-modify-write never drops
fields the TypeScript engine added.
"""

import dataclasses
import re
import types
import typing
from dataclasses import dataclass, field
from typing import Any, Literal

SEMANTIC_EDGE_TYPES = ("prerequisite", "related", "optional_bridge", "is_a", "part_of", "used_in", "solves")
ITEM_KINDS = ("choice", "critique", "open", "transfer")
DIFFICULTIES = ("easy", "medium", "hard")
OPTION_ID = re.compile(r"[a-z][a-z0-9_-]{0,20}")


class RecordValidationError(ValueError):
    pass


# D23: Django writes `records` only for these content kinds (knowledge_proposal is read-only:
# the engine writes it). Learner-data kinds (attempt, state, delivery, tutor_memory, event,
# review, submission, recommendation, portfolio) are refused.
WRITABLE_KINDS = frozenset(
    {
        "course", "faculty", "major", "objective", "item", "graph_release", "qb_settings", "knowledge_review",
        "curriculum_draft", "curriculum_release", "lab_settings",
    }
)
# D23/D9: keys that identify a person or time a learner, matched exactly and case-insensitively
# at any depth. Content keys (answer, explanation, rubric, feedback, key, ...) are allowed, and
# there is deliberately no key allowlist so engine-written extra fields keep working.
DENIED_KEYS = frozenset(
    key.lower()
    for key in (
        "elapsedMs", "elapsed_ms", "email", "university_email", "learner_id", "learnerId",
        "user_id", "userId", "student_id", "studentId", "password",
    )
)


def check_kind(kind):
    if kind not in WRITABLE_KINDS:
        raise RecordValidationError(f"kind: {kind!r} cannot be written through Django (D23)")


def check_keys(value, path="data"):
    if isinstance(value, dict):
        for key, child in value.items():
            if isinstance(key, str) and key.lower() in DENIED_KEYS:
                raise RecordValidationError(f"{path}.{key}: this key is not allowed in records (D23)")
            check_keys(child, f"{path}.{key}")
    elif isinstance(value, list):
        for index, child in enumerate(value):
            check_keys(child, f"{path}[{index}]")



def _fail(path, message):
    raise RecordValidationError(f"{path or 'data'}: {message}")


def _json_name(f):
    return f.metadata.get("json", f.name)


def _build(tp, raw, path):
    origin = typing.get_origin(tp)
    if origin in (typing.Union, types.UnionType):
        args = [a for a in typing.get_args(tp) if a is not type(None)]
        return None if raw is None else _build(args[0], raw, path)
    if origin is Literal:
        if raw not in typing.get_args(tp):
            _fail(path, f"must be one of {typing.get_args(tp)}")
        return raw
    if origin is list:
        if not isinstance(raw, list):
            _fail(path, "must be a list")
        return [_build(typing.get_args(tp)[0], v, f"{path}[{i}]") for i, v in enumerate(raw)]
    if tp is Any:
        return raw
    if dataclasses.is_dataclass(tp):
        return build(tp, raw, path)
    if tp is bool or tp is str:
        if not isinstance(raw, tp):
            _fail(path, f"must be {tp.__name__}")
    elif tp is int and (isinstance(raw, bool) or not isinstance(raw, int)):
        _fail(path, "must be int")
    return raw


def build(cls, raw, path=""):
    if not isinstance(raw, dict):
        _fail(path, "must be an object")
    hints = typing.get_type_hints(cls)
    values, known = {}, set()
    for f in dataclasses.fields(cls):
        if f.name == "extra":
            continue
        name = _json_name(f)
        known.add(name)
        if name in raw:
            values[f.name] = _build(hints[f.name], raw[name], f"{path}.{name}".lstrip("."))
        elif f.default is dataclasses.MISSING and f.default_factory is dataclasses.MISSING:
            _fail(f"{path}.{name}".lstrip("."), "is required")
    obj = cls(**values)
    if any(f.name == "extra" for f in dataclasses.fields(cls)):
        obj.extra = {k: v for k, v in raw.items() if k not in known}
    return obj


def to_json(obj):
    if dataclasses.is_dataclass(obj):
        out = {}
        for f in dataclasses.fields(obj):
            if f.name == "extra":
                continue
            value = getattr(obj, f.name)
            if value is not None or f.default is dataclasses.MISSING or f.metadata.get("keep_null"):
                out[_json_name(f)] = to_json(value)
        out.update(getattr(obj, "extra", {}))
        return out
    if isinstance(obj, list):
        return [to_json(v) for v in obj]
    return obj


def _text(path, value, maximum, minimum=1):
    if not minimum <= len(value.strip()) <= maximum:
        _fail(path, f"must be {minimum} to {maximum} characters")


def _count(path, values, minimum, maximum):
    if not minimum <= len(values) <= maximum:
        _fail(path, f"must have {minimum} to {maximum} entries")


@dataclass
class Bilingual:
    ar: str
    en: str
    extra: dict = field(default_factory=dict)

    def __post_init__(self):
        _text("ar", self.ar, 1500)
        _text("en", self.en, 1500)


@dataclass
class FacultyData:
    name: Bilingual
    extra: dict = field(default_factory=dict)


@dataclass
class MajorData:
    name: Bilingual
    facultyId: str
    extra: dict = field(default_factory=dict)


@dataclass
class CourseData:
    code: str
    title: Bilingual
    majorId: str | None = None
    openEnrollment: bool = True
    prerequisites: list[str] = field(default_factory=list)
    relatedCourses: list[str] = field(default_factory=list)
    extra: dict = field(default_factory=dict)


@dataclass
class ObjectiveData:
    objectiveId: str
    title: Bilingual
    conceptId: str | None = None
    fixture: bool = False
    extra: dict = field(default_factory=dict)


@dataclass
class ItemOption:
    id: str
    label: Bilingual
    extra: dict = field(default_factory=dict)

    def __post_init__(self):
        if not OPTION_ID.fullmatch(self.id):
            _fail("options.id", "must match [a-z][a-z0-9_-]{0,20}")


@dataclass
class ItemData:
    kind: Literal["choice", "critique", "open", "transfer"]
    difficulty: Literal["easy", "medium", "hard"]
    stem: Bilingual
    options: list[ItemOption]
    key: str
    feedback: Bilingual
    rubric: Bilingual
    evidenceIds: list[str]
    objectiveId: str
    steps: list[Bilingual] | None = None
    hints: list[Bilingual] = field(default_factory=list)
    conceptId: str | None = None
    familyId: str | None = None
    approved: bool = False
    protected: bool = False
    version: int = 1
    status: str | None = None
    bank: Literal["practice", "exam"] | None = None
    extra: dict = field(default_factory=dict)

    def __post_init__(self):
        _count("options", self.options, 0, 6)
        if self.steps is not None:
            _count("steps", self.steps, 2, 8)
        _count("hints", self.hints, 0, 3)
        _count("evidenceIds", self.evidenceIds, 1, 4)
        _text("key", self.key, 100, 0)


def _ids(path, values):
    _count(path, values, 0, 160)
    for value in values:
        _text(path, value, 200)


@dataclass
class GraphConcept:
    id: str
    label: Bilingual
    evidenceIds: list[str]
    aliases: list[str] = field(default_factory=list)
    summary: Bilingual | None = None
    sense: str | None = None
    scope: Literal["course", "foundation"] | None = None
    coverageLevel: Literal["explained", "named_only"] | None = None
    referenceLinks: list[Any] | None = None
    extra: dict = field(default_factory=dict)

    def __post_init__(self):
        _text("concept.id", self.id, 120)
        _count("concept.aliases", self.aliases, 0, 50)
        for alias in self.aliases:
            _text("concept.aliases", alias, 150)
        # Imported background concepts carry no evidence, so there is no minimum here.
        _ids("concept.evidenceIds", self.evidenceIds)
        if self.sense is not None:
            _text("concept.sense", self.sense, 180, 0)
        if self.referenceLinks is not None:
            _count("concept.referenceLinks", self.referenceLinks, 0, 8)


@dataclass
class GraphEdge:
    from_: str = field(metadata={"json": "from"})
    to: str
    type: Literal["prerequisite", "related", "optional_bridge", "is_a", "part_of", "used_in", "solves"]
    reason: Bilingual
    evidenceIds: list[str] = field(default_factory=list)
    origin: str | None = None
    extra: dict = field(default_factory=dict)

    def __post_init__(self):
        _text("edge.from", self.from_, 120)
        _text("edge.to", self.to, 120)
        _ids("edge.evidenceIds", self.evidenceIds)


@dataclass
class Graph:
    concepts: list[GraphConcept]
    edges: list[GraphEdge]
    extra: dict = field(default_factory=dict)

    def __post_init__(self):
        _count("graph.concepts", self.concepts, 1, 500)
        _count("graph.edges", self.edges, 0, 1500)
        ids = [c.id for c in self.concepts]
        if len(set(ids)) != len(ids):
            _fail("graph.concepts", "concept ids must be unique")
        known = set(ids)
        seen = set()
        for edge in self.edges:
            if edge.from_ == edge.to:
                _fail("graph.edges", "an edge cannot point at itself")
            if edge.from_ not in known or edge.to not in known:
                _fail("graph.edges", f"edge {edge.from_}->{edge.to} references an unknown concept")
            key = (edge.from_, edge.to, edge.type)
            if key in seen:
                _fail("graph.edges", f"duplicate edge {edge.from_}->{edge.to} ({edge.type})")
            seen.add(key)


@dataclass
class GraphReleaseData:
    graph: Graph
    publishedBy: str | None = None
    publishedAt: str | None = None
    proposalIds: list[str] = field(default_factory=list)
    fixture: bool = False
    extra: dict = field(default_factory=dict)


def _weight(path, value):
    if not 0 <= value <= 10:
        _fail(path, "must be between 0 and 10")


@dataclass
class KindWeights:
    choice: int
    critique: int
    open: int
    transfer: int
    extra: dict = field(default_factory=dict)

    def __post_init__(self):
        for name in ("choice", "critique", "open", "transfer"):
            _weight(f"kinds.{name}", getattr(self, name))
        if not any((self.choice, self.critique, self.open, self.transfer)):
            _fail("kinds", "at least one weight must be above zero")


@dataclass
class DifficultyWeights:
    easy: int
    medium: int
    hard: int
    extra: dict = field(default_factory=dict)

    def __post_init__(self):
        for name in ("easy", "medium", "hard"):
            _weight(f"difficulty.{name}", getattr(self, name))
        if not any((self.easy, self.medium, self.hard)):
            _fail("difficulty", "at least one weight must be above zero")


@dataclass
class ExamStyleData:
    styleNotes: str = ""
    exemplars: list[str] = field(default_factory=list)

    def __post_init__(self):
        if len(self.styleNotes.strip()) > 2000:
            _fail("styleNotes", "is too long")
        if len(self.exemplars) > 5 or any(not 10 <= len(e.strip()) <= 1500 for e in self.exemplars):
            _fail("exemplars", "at most 5 entries of 10 to 1500 characters")


# D-LS4: the developer-built labs an instructor may enable per concept (Notch-Demo/shared/labs).
LAB_IDS = ("function-derivative", "activation-gradient")
MAX_LAB_APPROVALS = 400


@dataclass
class LabApproval:
    conceptId: str
    labId: Literal["function-derivative", "activation-gradient"]

    def __post_init__(self):
        if not 1 <= len(self.conceptId) <= 160:
            _fail("conceptId", "must be 1-160 characters")


@dataclass
class LabSettingsData:
    """lab_settings: one row per course. Each approval enables one lab for one concept (never course-wide)."""

    approvals: list[LabApproval] = field(default_factory=list)
    extra: dict = field(default_factory=dict)

    def __post_init__(self):
        if len(self.approvals) > MAX_LAB_APPROVALS:
            _fail("approvals", f"at most {MAX_LAB_APPROVALS}")
        pairs = [(approval.conceptId, approval.labId) for approval in self.approvals]
        if len(pairs) != len(set(pairs)):
            _fail("approvals", "must not repeat a concept and lab")


@dataclass
class BankSettingsData:
    kinds: KindWeights
    difficulty: DifficultyWeights
    perConcept: int
    styleNotes: str = ""
    exemplars: list[str] = field(default_factory=list)
    examStyle: ExamStyleData | None = None
    extra: dict = field(default_factory=dict)

    def __post_init__(self):
        if not 1 <= self.perConcept <= 5:
            _fail("perConcept", "must be between 1 and 5")
        ExamStyleData(self.styleNotes, self.exemplars)


@dataclass
class ProposalData:
    """knowledge_proposal. Written by the engine (and the review flow); Django only reads it."""

    status: str
    graph: Graph | None = None
    kind: str | None = None
    item: Any = None
    evidenceIds: list[str] = field(default_factory=list)
    modelId: str | None = None
    policyVersion: str | None = None
    extra: dict = field(default_factory=dict)


@dataclass
class ReviewData:
    proposalId: str
    status: str
    previous: Any
    edited: bool
    extra: dict = field(default_factory=dict)


BUILD_LOCALES = ("en", "ar")


@dataclass
class BuildDocument:
    versionId: str
    sourceKey: str
    title: str
    role: Literal["instructor", "umbrella"]
    status: str = "queued"
    completedSteps: int = 0
    error: str | None = field(default=None, metadata={"keep_null": True})
    proposalId: str | None = field(default=None, metadata={"keep_null": True})
    cacheKey: str | None = None
    recheckPublished: bool | None = None
    extra: dict = field(default_factory=dict)


# Official academic curriculum (study map). Shape checks only; academic consistency (duplicate
# codes, unresolved prerequisites, cycles, elective rules) is reported by apps.courses.curriculum
# as reviewable issues, so an imperfect extraction can still be stored as a draft and corrected.
CURRICULUM_COURSE_KINDS = ("course", "elective", "internship", "project")


def _hours(path, value):
    if value is not None and not 0 <= value <= 2000:
        _fail(path, "must be between 0 and 2000")


@dataclass
class CurriculumCourse:
    code: str
    title: str
    kind: Literal["course", "elective", "internship", "project"] = "course"
    creditHours: int | None = None
    contactHours: int | None = None
    workload: int | None = None
    lecture: int | None = None
    tutorial: int | None = None
    lab: int | None = None
    prerequisites: list[str] = field(default_factory=list)
    courseId: str | None = None
    description: str | None = None
    sourcePage: int | None = None
    extra: dict = field(default_factory=dict)

    def __post_init__(self):
        _text("course.code", self.code, 20)
        _text("course.title", self.title, 160)
        for name in ("creditHours", "contactHours", "workload", "lecture", "tutorial", "lab", "sourcePage"):
            _hours(f"course.{name}", getattr(self, name))
        _count("course.prerequisites", self.prerequisites, 0, 20)
        for code in self.prerequisites:
            _text("course.prerequisites", code, 20)
        if self.courseId is not None:
            _text("course.courseId", self.courseId, 160)
        if self.description is not None:
            _text("course.description", self.description, 4000)


@dataclass
class CurriculumTerm:
    label: str
    courses: list[CurriculumCourse] = field(default_factory=list)
    extra: dict = field(default_factory=dict)

    def __post_init__(self):
        _text("term.label", self.label, 60)
        _count("term.courses", self.courses, 0, 40)


@dataclass
class CurriculumLevel:
    level: int
    label: str
    terms: list[CurriculumTerm] = field(default_factory=list)
    courses: list[CurriculumCourse] = field(default_factory=list)  # outside a semester, e.g. internships
    extra: dict = field(default_factory=dict)

    def __post_init__(self):
        if not 1 <= self.level <= 12:
            _fail("level.level", "must be between 1 and 12")
        _text("level.label", self.label, 60)
        _count("level.terms", self.terms, 0, 6)
        _count("level.courses", self.courses, 0, 20)


@dataclass
class ElectiveOption:
    code: str
    title: str
    courseId: str | None = None
    sourcePage: int | None = None
    extra: dict = field(default_factory=dict)

    def __post_init__(self):
        _text("option.code", self.code, 20)
        _text("option.title", self.title, 160)
        if self.courseId is not None:
            _text("option.courseId", self.courseId, 160)
        _hours("option.sourcePage", self.sourcePage)


@dataclass
class ElectiveGroup:
    code: str
    title: str
    options: list[ElectiveOption] = field(default_factory=list)
    select: int | None = None  # None: the source does not state how many options are required
    sourcePage: int | None = None
    extra: dict = field(default_factory=dict)

    def __post_init__(self):
        _text("group.code", self.code, 20)
        _text("group.title", self.title, 160)
        _count("group.options", self.options, 0, 100)
        _hours("group.sourcePage", self.sourcePage)


@dataclass
class CurriculumSource:
    fileName: str | None = None
    sha256: str | None = None
    mediaType: str | None = None
    pages: int | None = None
    extra: dict = field(default_factory=dict)


@dataclass
class CurriculumContent:
    majorId: str
    label: str
    levels: list[CurriculumLevel]
    electiveGroups: list[ElectiveGroup] = field(default_factory=list)
    programTitle: str | None = None
    source: CurriculumSource | None = None
    extra: dict = field(default_factory=dict)

    def __post_init__(self):
        _text("majorId", self.majorId, 160)
        _text("label", self.label, 60)
        _count("levels", self.levels, 1, 12)
        _count("electiveGroups", self.electiveGroups, 0, 100)
        if self.programTitle is not None:
            _text("programTitle", self.programTitle, 160)


@dataclass
class CurriculumDraftData(CurriculumContent):
    """One immutable revision of an admin-editable draft; a correction inserts the next revision."""

    draftId: str = ""
    revision: int = 0

    def __post_init__(self):
        super().__post_init__()
        _text("draftId", self.draftId, 80)
        if self.revision < 1:
            _fail("revision", "must be at least 1")


@dataclass
class CurriculumReleaseData(CurriculumContent):
    """An approved, published and immutable curriculum version of one major."""

    version: int = 0
    draftId: str = ""
    draftRevision: int = 0
    publishedAt: str = ""

    def __post_init__(self):
        super().__post_init__()
        if self.version < 1 or self.draftRevision < 1:
            _fail("version", "version and draftRevision must be at least 1")
        _text("draftId", self.draftId, 80)
        _text("publishedAt", self.publishedAt, 40)


KIND_SCHEMAS = {
    "curriculum_draft": CurriculumDraftData,
    "curriculum_release": CurriculumReleaseData,
    "course": CourseData,
    "faculty": FacultyData,
    "major": MajorData,
    "objective": ObjectiveData,
    "item": ItemData,
    "graph_release": GraphReleaseData,
    "qb_settings": BankSettingsData,
    "lab_settings": LabSettingsData,
    "knowledge_review": ReviewData,
}


def validate_record(kind, data):
    """The one write validator for `records.data`: kind allowlist, key denylist, content schema, D18.

    Used by RecordRepository and by the guarded queryset _insert, so no insert path skips it.
    Returns the typed object; callers store `to_json(result)`.
    """
    check_kind(kind)
    check_keys(data)
    typed = build(KIND_SCHEMAS[kind], data)
    if kind == "item" and typed.kind == "open":
        raise RecordValidationError("kind: open items are not allowed in v1 (D18)")
    if kind == "qb_settings" and typed.kinds.open:
        raise RecordValidationError("kinds.open: must be 0 in v1 (D18)")
    return typed
