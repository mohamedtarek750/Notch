"""Lectures of a course, ported from reference `lectureConcepts` (src/server/learning.ts:202-237).

A concept belongs to the lecture whose current instructor material page it cites first;
`foundation` concepts are skipped. Lectures are ordered by title, numbers compared as numbers.

Each instructor material has a session type (lecture, tutorial or lab) stored in its metadata
by the import; material without one, including everything imported before, is a lecture. The
type is not the display label: the label stays the material's own title.
"""

import re

from apps.reference.models import RefEvidenceChunk, RefMaterialVersion

SESSION_TYPES = ("lecture", "tutorial", "lab")
DEFAULT_SESSION_TYPE = "lecture"


def session_type(metadata):
    """The validated session type in material metadata; anything else is a lecture."""
    value = (metadata or {}).get("session_type")
    return value if value in SESSION_TYPES else DEFAULT_SESSION_TYPE


def lecture_pages(course_id):
    """Evidence chunk id -> (source_key, title, session_type) of current instructor material. Needs tenant_context()."""
    versions = {
        version_id: (source_key, title, session_type(metadata))
        for version_id, source_key, title, metadata in RefMaterialVersion.objects.filter(
            course_id=course_id, role="instructor", current_version=True,
        ).values_list("id", "source_key", "title", "metadata")
    }
    chunks = RefEvidenceChunk.objects.filter(course_id=course_id, version_id__in=list(versions)).values_list("id", "version_id")
    return {chunk_id: versions[version_id] for chunk_id, version_id in chunks}


def _title_key(title):
    return [(0, int(part), "") if part.isdigit() else (1, 0, part) for part in re.split(r"(\d+)", title.casefold())]


def lecture_concepts(concepts, pages):
    """[{key, title, session_type, concept_ids}] for graph concepts (in graph order), given lecture_pages()."""
    lectures = {}
    for concept in concepts:
        if concept.scope == "foundation":
            continue
        page = next((pages[evidence] for evidence in concept.evidenceIds if evidence in pages), None)
        if page is None:
            continue
        key, title, kind = page
        lectures.setdefault(key, {"key": key, "title": title, "session_type": kind, "concept_ids": []})["concept_ids"].append(concept.id)
    return sorted(lectures.values(), key=lambda lecture: _title_key(lecture["title"]))


def lecture_upload(course_id, key):
    """The stored upload id of a lecture's current instructor file (its source key), or None. Needs tenant_context()."""
    metadata = RefMaterialVersion.objects.filter(
        course_id=course_id, role="instructor", current_version=True, source_key=key,
    ).values_list("metadata", flat=True).first()
    upload_id = (metadata or {}).get("upload_id")
    return upload_id if isinstance(upload_id, str) else None


def academic_order(course_id, lectures):
    """Use the instructor's D46 positions; unnumbered sessions retain stable order."""
    from apps.staff.models import MaterialOrder
    numbers = dict(MaterialOrder.objects.filter(course_id=course_id).values_list("source_key", "lecture_number"))
    return sorted(({**lecture, "academic_order": numbers.get(lecture["key"])} for lecture in lectures),
                  key=lambda lecture: (lecture["academic_order"] is None, lecture["academic_order"] or 0,
                                       _title_key(lecture["title"]), lecture["key"]))
