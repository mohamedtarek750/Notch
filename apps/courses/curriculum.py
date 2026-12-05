"""Official curriculum workflow: draft -> validation -> admin correction -> explicit approval and publication.

Storage is insert-only in the existing `records` table (no migration):
  curriculum_draft    one immutable row per revision; the highest revision is the current draft.
  curriculum_release  one immutable row per published version of a major ("curriculum:{major}:{n}").
Publishing never edits course records, enrollment or learner data, so a new version cannot
silently change what an earlier version required. Entries link to platform courses only through
an explicit `courseId` chosen by the admin.

Call inside tenant_context(). Admin authorization is enforced by the views.
"""

import uuid
from typing import Any

from django.db import IntegrityError, transaction
from django.utils import timezone

from apps.reference.records import RecordRepository, RecordValidationError, TypedRecord
from apps.reference.schemas import to_json

from .curriculum_domain import blocking, curriculum_issues, warnings
from .services import CatalogError

CONTENT_FIELDS = ("majorId", "label", "programTitle", "source", "levels", "electiveGroups")


def _content(data) -> dict[str, Any]:
    raw = to_json(data)
    return {key: raw[key] for key in CONTENT_FIELDS if key in raw}


def platform_courses(repo: RecordRepository) -> dict[str, dict[str, Any]]:
    return {
        c.course_id: {"code": c.data.code, "majorId": c.data.majorId}
        for c in repo.list_courses()
        if c.course_id
    }


def latest_drafts(repo: RecordRepository, major_id=None, draft_id=None) -> dict[str, TypedRecord]:
    latest: dict[str, TypedRecord] = {}
    for rec in repo.list_curriculum_drafts(draft_id=draft_id, major_id=major_id):
        current = latest.get(rec.data.draftId)
        if current is None or rec.data.revision > current.data.revision:
            latest[rec.data.draftId] = rec
    return latest


def _draft(repo, draft_id) -> TypedRecord:
    rec = latest_drafts(repo, draft_id=draft_id).get(draft_id)
    if rec is None:
        raise CatalogError(404, "not_found", "Curriculum draft not found.")
    return rec


def _published_from(repo, major_id) -> dict[tuple[str, int], int]:
    return {(r.data.draftId, r.data.draftRevision): r.data.version for r in repo.list_curriculum_releases(major_id)}


def draft_view(repo, rec: TypedRecord) -> dict[str, Any]:
    content = _content(rec.data)
    issues = curriculum_issues(content, platform_courses(repo))
    return {
        "draft_id": rec.data.draftId,
        "revision": rec.data.revision,
        "created_at": rec.created_at.isoformat(),
        "published_version": _published_from(repo, rec.data.majorId).get((rec.data.draftId, rec.data.revision)),
        "curriculum": content,
        "issues": issues,
        "blocking": blocking(issues),
        "warnings": warnings(issues),
    }


def release_summary(rec: TypedRecord) -> dict[str, Any]:
    return {
        "major_id": rec.data.majorId,
        "version": rec.data.version,
        "label": rec.data.label,
        "program_title": rec.data.programTitle,
        "published_at": rec.data.publishedAt,
        "draft_id": rec.data.draftId,
        "draft_revision": rec.data.draftRevision,
    }


def _store_draft(repo, curriculum: Any, draft_id: str, revision: int) -> TypedRecord:
    if not isinstance(curriculum, dict):
        raise CatalogError(400, "validation_error", "curriculum must be an object.", {"curriculum": ["invalid"]})
    raw = {**{k: v for k, v in curriculum.items() if k in CONTENT_FIELDS}, "draftId": draft_id, "revision": revision}
    unknown = sorted(set(curriculum) - set(CONTENT_FIELDS))
    if unknown:
        raise CatalogError(400, "validation_error", "Unknown curriculum fields.", {key: ["unknown_field"] for key in unknown})
    if repo.get_major(str(raw.get("majorId", ""))) is None:
        raise CatalogError(404, "not_found", "Major not found.")
    try:
        return repo.create_curriculum_draft(raw)
    except RecordValidationError as error:
        raise CatalogError(400, "validation_error", str(error), {"curriculum": ["invalid"]}) from None


def create_draft(curriculum: Any, *, audit) -> dict[str, Any]:
    repo = RecordRepository()
    with transaction.atomic():
        rec = _store_draft(repo, curriculum, uuid.uuid4().hex, 1)
        audit("curriculum.draft_created", rec.data.majorId)
        return draft_view(repo, rec)


def get_draft(draft_id: str) -> dict[str, Any]:
    repo = RecordRepository()
    return draft_view(repo, _draft(repo, draft_id))


def revise_draft(draft_id: str, base_revision: int, curriculum: Any, *, audit) -> dict[str, Any]:
    """A correction is a new revision; it is refused if someone else revised the draft meanwhile."""
    repo = RecordRepository()
    try:
        with transaction.atomic():
            repo.lock_catalog()
            current = _draft(repo, draft_id)
            if current.data.revision != base_revision:
                raise CatalogError(409, "conflict", "The draft was changed since you opened it.", {"revision": ["stale"]})
            if isinstance(curriculum, dict) and curriculum.get("majorId") != current.data.majorId:
                raise CatalogError(400, "validation_error", "A draft cannot move to another major.", {"majorId": ["immutable"]})
            rec = _store_draft(repo, curriculum, draft_id, base_revision + 1)
            audit("curriculum.draft_revised", rec.data.majorId)
            return draft_view(repo, rec)
    except IntegrityError:
        raise CatalogError(409, "conflict", "The draft was changed since you opened it.", {"revision": ["stale"]}) from None


def publish_draft(draft_id: str, revision: int, acknowledge_warnings: bool, *, audit) -> dict[str, Any]:
    """Explicit admin approval: publish exactly the reviewed revision as the next version."""
    repo = RecordRepository()
    try:
        with transaction.atomic():
            repo.lock_catalog()
            current = _draft(repo, draft_id)
            if current.data.revision != revision:
                raise CatalogError(409, "conflict", "The draft was changed since you reviewed it.", {"revision": ["stale"]})
            major_id = current.data.majorId
            if (draft_id, revision) in _published_from(repo, major_id):
                raise CatalogError(409, "conflict", "This revision is already published.", {"revision": ["already_published"]})
            content = _content(current.data)
            issues = curriculum_issues(content, platform_courses(repo))
            if blocking(issues):
                raise CatalogError(400, "validation_error", "Resolve the blocking issues before publishing.",
                                   {"issues": blocking(issues)})
            if warnings(issues) and not acknowledge_warnings:
                raise CatalogError(409, "conflict", "Acknowledge the warnings before publishing.",
                                   {"warnings": warnings(issues)})
            version = 1 + max((r.data.version for r in repo.list_curriculum_releases(major_id)), default=0)
            rec = repo.create_curriculum_release({
                **content,
                "version": version,
                "draftId": draft_id,
                "draftRevision": revision,
                "publishedAt": timezone.now().isoformat(),
            })
            audit("curriculum.published", major_id)
            return {**release_summary(rec), "curriculum": _content(rec.data)}
    except IntegrityError:
        raise CatalogError(409, "conflict", "Another version was published at the same time.", {"version": ["conflict"]}) from None


def list_curricula(major_id: str | None) -> dict[str, Any]:
    repo = RecordRepository()
    published = _published_from(repo, major_id)
    drafts = [
        {
            "draft_id": rec.data.draftId,
            "revision": rec.data.revision,
            "major_id": rec.data.majorId,
            "label": rec.data.label,
            "created_at": rec.created_at.isoformat(),
            "published_version": published.get((rec.data.draftId, rec.data.revision)),
        }
        for rec in sorted(latest_drafts(repo, major_id=major_id).values(), key=lambda r: (r.created_at, r.id))
    ]
    releases = [release_summary(r) for r in repo.list_curriculum_releases(major_id)]
    releases.sort(key=lambda r: (r["major_id"], r["version"]))
    return {"drafts": drafts, "releases": releases}


def published_release(major_id: str, version: int) -> TypedRecord | None:
    return next(
        (r for r in RecordRepository().list_curriculum_releases(major_id) if r.data.version == version),
        None,
    )


def get_release(major_id: str, version: int) -> dict[str, Any]:
    rec = published_release(major_id, version)
    if rec is None:
        raise CatalogError(404, "not_found", "Curriculum version not found.")
    return {**release_summary(rec), "curriculum": _content(rec.data)}
