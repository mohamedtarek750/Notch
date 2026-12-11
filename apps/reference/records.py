"""RecordRepository: the only writer of the generic `records` table (D12, L1).

Typed accessors per kind. Every write validates `data` against apps.reference.schemas
first, so malformed JSON never reaches the table the TypeScript engine also reads.
Call inside `apps.core.middleware.tenant_context()` (the managers refuse otherwise).
"""

import json
import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any, Generic, TypeVar

from django.db import connection
from django.utils import timezone

from .managers import repository_insert, require_tenant_id
from .models import RefRecord
from .schemas import (
    BankSettingsData,
    CourseData,
    CurriculumDraftData,
    CurriculumReleaseData,
    FacultyData,
    GraphReleaseData,
    ItemData,
    LabSettingsData,
    MajorData,
    ObjectiveData,
    ProposalData,
    RecordValidationError,
    ReviewData,
    build,
    check_keys,
    to_json,
    validate_record,
)

__all__ = ["RecordRepository", "RecordValidationError", "TypedRecord"]

T = TypeVar("T")
QB_SETTINGS_ID = "qb-settings"
LAB_SETTINGS_ID = "lab-settings"
# Same text the engine writes when it approves the pages of a new import.
AUTO_APPROVAL_NOTE = "Approved automatically on import (no manual review)."


@dataclass
class TypedRecord(Generic[T]):
    id: str
    course_id: str | None
    data: T
    created_at: datetime


class RecordRepository:
    def publish_material_version(self, course, material):
        """D36 exception: publish only status and the two rights flags."""
        with connection.cursor() as cursor:
            cursor.execute(
                "UPDATE material_versions SET status = 'published', "
                "rights = jsonb_set(jsonb_set(rights, '{sendToModel}', 'true'::jsonb), "
                "'{displayExcerpt}', 'true'::jsonb) "
                "WHERE tenant_id = %s AND course_id = %s AND id = %s "
                "AND EXISTS (SELECT 1 FROM evidence_chunks c "
                "WHERE c.tenant_id = material_versions.tenant_id "
                "AND c.course_id = material_versions.course_id "
                "AND c.version_id = material_versions.id "
                "AND c.status = 'approved')",
                [require_tenant_id(), course, material],
            )
            return cursor.rowcount

    def auto_approve_material_version(self, course, material):
        """No manual review: approve the version's pending pages, then publish it.
        Quarantined (unreadable) pages stay out. Idempotent; returns the pages approved now."""
        with connection.cursor() as cursor:
            cursor.execute(
                "UPDATE evidence_chunks SET status = 'approved', review_note = %s, reviewed_at = now() "
                "WHERE tenant_id = %s AND course_id = %s AND version_id = %s AND status = 'pending'",
                [AUTO_APPROVAL_NOTE, require_tenant_id(), course, material],
            )
            approved = cursor.rowcount
        self.publish_material_version(course, material)
        return approved

    def review_evidence_page(self, course, material, page, status, note):
        """D35 exception: only review status/note, under all four scope keys."""
        if status not in {"approved", "quarantined", "rejected"}:
            raise ValueError("Invalid evidence review status.")
        if note is not None and (not isinstance(note, str) or len(note) > 1000):
            raise ValueError("Invalid evidence review note.")
        with connection.cursor() as cursor:
            cursor.execute(
                "UPDATE evidence_chunks SET status = %s, review_note = %s "
                "WHERE tenant_id = %s AND course_id = %s AND version_id = %s AND id = %s",
                [status, note, require_tenant_id(), course, material, page],
            )
            return cursor.rowcount

    def _wrap(self, row: RefRecord, cls) -> TypedRecord:
        return TypedRecord(row.id, row.course_id, build(cls, row.data), row.created_at)

    def _rows(self, kind: str, course_id: str | None):
        rows = RefRecord.objects.filter(kind=kind)
        return rows.filter(course_id=course_id) if course_id else rows.filter(course_id__isnull=True)

    def _list(self, kind, course_id, cls, **data_filters):
        rows = self._rows(kind, course_id) if course_id is not False else RefRecord.objects.filter(kind=kind)
        return [
            self._wrap(r, cls)
            for r in rows.filter(**data_filters).order_by("created_at", "id")
        ]

    def _get(self, kind, course_id, record_id, cls) -> TypedRecord | None:
        row = self._rows(kind, course_id).filter(id=record_id).first()
        return self._wrap(row, cls) if row else None

    def _insert(self, kind, course_id, record_id, cls, raw: Any, created_at=None, owner_id=None) -> TypedRecord:
        data = validate_record(kind, raw)
        row = RefRecord(
            tenant_id=require_tenant_id(),
            id=record_id,
            kind=kind,
            course_id=course_id,
            owner_id=owner_id,
            data=to_json(data),
            created_at=created_at or timezone.now(),
        )
        with repository_insert("records"):
            row.save(force_insert=True)
        return self._wrap(row, cls)

    # faculty / major / course (workspace-level, except the course record itself)
    def create_faculty(self, record_id, raw):
        return self._insert("faculty", None, record_id, FacultyData, raw)

    def get_faculty(self, record_id):
        return self._get("faculty", None, record_id, FacultyData)

    def list_faculties(self):
        return self._list("faculty", None, FacultyData)

    def create_major(self, record_id, raw):
        return self._insert("major", None, record_id, MajorData, raw)

    def get_major(self, record_id):
        return self._get("major", None, record_id, MajorData)

    def list_majors(self, faculty_id=None):
        filters = {"data__facultyId": faculty_id} if faculty_id is not None else {}
        return self._list("major", None, MajorData, **filters)

    def create_course(self, course_id, raw):
        return self._insert("course", course_id, f"course:{course_id}", CourseData, raw)

    def get_course(self, course_id):
        return self._get("course", course_id, f"course:{course_id}", CourseData)

    def update_course(self, course_id, raw):
        data = validate_record("course", raw)
        with connection.cursor() as cursor:
            cursor.execute(
                "UPDATE records SET data = %s::jsonb, updated_at = now() "
                "WHERE tenant_id = %s AND course_id = %s AND id = %s AND kind = 'course'",
                [json.dumps(to_json(data)), require_tenant_id(), course_id, f"course:{course_id}"],
            )
            updated = cursor.rowcount
        return self.get_course(course_id) if updated else None

    def update_catalog_entry(self, kind, record_id, raw):
        """Admin Portal edits of a faculty or major (name, faculty link, archive flag); same rules as update_course."""
        if kind not in {"faculty", "major"}:
            raise ValueError("Only faculty and major entries are edited here.")
        data = validate_record(kind, raw)
        with connection.cursor() as cursor:
            cursor.execute(
                "UPDATE records SET data = %s::jsonb, updated_at = now() "
                "WHERE tenant_id = %s AND course_id IS NULL AND id = %s AND kind = %s",
                [json.dumps(to_json(data)), require_tenant_id(), record_id, kind],
            )
            updated = cursor.rowcount
        if not updated:
            return None
        return self.get_faculty(record_id) if kind == "faculty" else self.get_major(record_id)

    def get_tree_layout(self, record_id):
        row = self._rows("tree_layout", None).filter(id=record_id).first()
        return row.data if row else None

    def lock_catalog(self):
        tenant_id = require_tenant_id()
        with connection.cursor() as cursor:
            cursor.execute("SELECT pg_advisory_xact_lock(hashtext(%s || ':academic-catalog'))", [tenant_id])

    def list_courses(self, major_id=None):
        filters = {"data__majorId": major_id} if major_id else {}
        return self._list("course", False, CourseData, **filters)

    # objective / item (course scoped, ids may repeat across courses)
    def create_objective(self, course_id, record_id, raw):
        return self._insert("objective", course_id, record_id, ObjectiveData, raw)

    def list_objectives(self, course_id):
        return self._list("objective", course_id, ObjectiveData)

    def create_item(self, course_id, record_id, raw):
        return self._insert("item", course_id, record_id, ItemData, raw)

    def get_item(self, course_id, record_id):
        return self._get("item", course_id, record_id, ItemData)

    def list_items(self, course_id):
        return self._list("item", course_id, ItemData)

    # graph_release: inserting fires the km_release trigger, which indexes km_* and
    # rejects prerequisite cycles (constraint km_prerequisite_acyclic).
    def create_graph_release(self, course_id, record_id, raw):
        data = validate_record("graph_release", raw)
        tenant_id = require_tenant_id()
        with connection.cursor() as cursor:
            # Same lock the trigger takes: serialises publications of one tenant.
            cursor.execute("SELECT pg_advisory_xact_lock(hashtext(%s))", [f"{tenant_id}:km-publication"])
        prior = self._rows("graph_release", course_id).order_by("-created_at", "-id").first()
        created_at = timezone.now()
        if prior and created_at <= prior.created_at:
            # A release is strictly later than the one before it, so "latest" is never a tie.
            created_at = prior.created_at + timedelta(milliseconds=1)
        return self._insert("graph_release", course_id, record_id, GraphReleaseData, to_json(data), created_at)

    def latest_graph_release(self, course_id) -> TypedRecord | None:
        row = self._rows("graph_release", course_id).order_by("-created_at", "-id").first()
        return self._wrap(row, GraphReleaseData) if row else None

    # qb_settings: one row per course, id "qb-settings". Django writes it.
    def get_qb_settings(self, course_id):
        return self._get("qb_settings", course_id, QB_SETTINGS_ID, BankSettingsData)

    def save_qb_settings(self, course_id, raw):
        settings = validate_record("qb_settings", raw)
        with connection.cursor() as cursor:
            # Exact key (tenant, scope, id) through SQL: the ORM queryset cannot update records.
            cursor.execute(
                "UPDATE records SET data = %s::jsonb, updated_at = now() "
                "WHERE tenant_id = %s AND scope = %s AND id = %s AND kind = 'qb_settings'",
                [json.dumps(to_json(settings)), require_tenant_id(), course_id, QB_SETTINGS_ID],
            )
            updated = cursor.rowcount
        if not updated:
            self._insert("qb_settings", course_id, QB_SETTINGS_ID, BankSettingsData, raw)
        return self.get_qb_settings(course_id)

    # lab_settings: append-only per course (D-LS4). Each save inserts a new version and the latest one applies,
    # so lab approvals keep their history and need no raw SQL update.
    def get_lab_settings(self, course_id):
        row = self._rows("lab_settings", course_id).order_by("-created_at", "-id").first()
        return self._wrap(row, LabSettingsData) if row else None

    def save_lab_settings(self, course_id, raw):
        prior = self.get_lab_settings(course_id)
        created_at = timezone.now()
        if prior and prior.created_at >= created_at:
            created_at = prior.created_at + timedelta(milliseconds=1)
        return self._insert("lab_settings", course_id, f"{LAB_SETTINGS_ID}:{uuid.uuid4().hex}", LabSettingsData, raw,
                            created_at)

    # knowledge_proposal: the engine writes it, so there is deliberately no create method.
    def get_knowledge_proposal(self, course_id, record_id):
        return self._get("knowledge_proposal", course_id, record_id, ProposalData)

    def approve_question_draft(self, course_id, record_id, *, bank="practice"):
        """D37: materialise a checked engine proposal as an approved bank item.

        The caller re-runs question_draft_result before calling, inside a transaction.
        Lock the proposal so concurrent reviews cannot create the item twice.
        """
        self.lock_catalog()  # Also serialises the first objective created for a concept.
        row = self._rows("knowledge_proposal", course_id).select_for_update().filter(id=record_id).first()
        if row is None or row.data.get("kind") != "question-bank" or row.data.get("status") != "pending":
            return None
        raw = {**(row.data.get("item") or {}), "approved": True}
        raw.pop("bank", None)
        if bank == "exam":
            raw["bank"] = "exam"
        item_id = f"item-{record_id}"  # Same deterministic id as reference publication.
        existing = self.get_item(course_id, item_id)
        if existing is not None:
            return existing
        validate_record("item", raw)  # D18 and D23 apply before either insert.
        objective_id = raw["objectiveId"]
        # An exam-only item must not create a next step in the existing Practice path.
        if bank != "exam" and not any(o.data.objectiveId == objective_id for o in self.list_objectives(course_id)):
            release = self.latest_graph_release(course_id)
            concept = next((c for c in release.data.graph.concepts if c.id == raw.get("conceptId")), None) if release else None
            title = raw.get("conceptLabel") or (to_json(concept.label) if concept else None)
            self.create_objective(course_id, f"objective:{objective_id}", {
                "objectiveId": objective_id, "conceptId": raw.get("conceptId"), "title": title,
            })
        return self.create_item(course_id, item_id, raw)

    def remove_question_draft(self, course_id, record_id) -> bool:
        """D34: drop an engine-written question draft that failed Django's checkItem re-run.
        Only a pending, unapproved question-bank proposal can be removed; returns whether it was."""
        with connection.cursor() as cursor:
            # Exact key through SQL: the ORM queryset cannot delete records.
            cursor.execute(
                "DELETE FROM records WHERE tenant_id = %s AND scope = %s AND id = %s AND kind = 'knowledge_proposal' "
                "AND data->>'kind' = 'question-bank' AND data->>'status' = 'pending' "
                "AND COALESCE(data->'item'->>'approved', 'false') = 'false'",
                [require_tenant_id(), course_id, record_id],
            )
            return cursor.rowcount == 1

    def update_prerequisite_proposal(self, course_id, record_id, raw) -> bool:
        """T-08d: write the instructor's edge review (status approved, reviewed graph) or the
        publication mark onto an engine-written prerequisite-extraction proposal. D23 keys and
        the graph schema are checked first; a published proposal is never rewritten."""
        check_keys(raw)
        data = build(ProposalData, raw)
        if data.kind != "prerequisite-extraction" or data.status not in ("approved", "rejected", "published"):
            raise RecordValidationError("only a reviewed prerequisite-extraction proposal can be written")
        with connection.cursor() as cursor:
            # Exact key through SQL: the ORM queryset cannot update records.
            cursor.execute(
                "UPDATE records SET data = %s::jsonb, updated_at = now() WHERE tenant_id = %s AND scope = %s "
                "AND id = %s AND kind = 'knowledge_proposal' AND data->>'kind' = 'prerequisite-extraction' "
                "AND data->>'status' <> 'published'",
                [json.dumps(to_json(data)), require_tenant_id(), course_id, record_id],
            )
            return cursor.rowcount == 1

    def list_knowledge_proposals(self, course_id, status=None):
        filters = {"data__status": status} if status else {}
        return self._list("knowledge_proposal", course_id, ProposalData, **filters)

    # knowledge_review: audit row written by the review flow (owner = reviewer).
    def create_knowledge_review(self, course_id, record_id, owner_id, raw):
        return self._insert("knowledge_review", course_id, record_id, ReviewData, raw, owner_id=owner_id)

    def list_knowledge_reviews(self, course_id, proposal_id=None):
        filters = {"data__proposalId": proposal_id} if proposal_id else {}
        return self._list("knowledge_review", course_id, ReviewData, **filters)

    # Official curriculum: insert-only. A draft correction is a new revision row and a
    # publication is a new release row, so neither needs an UPDATE path.
    def create_curriculum_draft(self, raw):
        data = validate_record("curriculum_draft", raw)
        record_id = f"curriculum-draft:{data.draftId}:{data.revision}"
        return self._insert("curriculum_draft", None, record_id, CurriculumDraftData, raw)

    def list_curriculum_drafts(self, draft_id=None, major_id=None):
        filters = {}
        if draft_id is not None:
            filters["data__draftId"] = draft_id
        if major_id is not None:
            filters["data__majorId"] = major_id
        return self._list("curriculum_draft", None, CurriculumDraftData, **filters)

    def create_curriculum_release(self, raw):
        data = validate_record("curriculum_release", raw)
        record_id = f"curriculum:{data.majorId}:{data.version}"
        return self._insert("curriculum_release", None, record_id, CurriculumReleaseData, raw)

    def list_curriculum_releases(self, major_id=None):
        filters = {"data__majorId": major_id} if major_id is not None else {}
        return self._list("curriculum_release", None, CurriculumReleaseData, **filters)
