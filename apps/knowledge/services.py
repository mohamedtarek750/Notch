"""Knowledge builds, edge review and graph publication (T-08d; D24, D38).

Builds go through the engine (`build_request`); Django never computes request keys. Edge review
and publication port the reference rules (prerequisites.ts `reviewPrerequisiteEdges`,
knowledge.ts `reviewProposal` / `publishKnowledge`) for prerequisite-extraction proposals only.
"""

import uuid
from datetime import UTC, datetime

from django.db import DatabaseError, transaction
from django.http import Http404
from rest_framework.exceptions import APIException, ErrorDetail, ValidationError

from apps.accounts.services import audit
from apps.jobs import service as jobs
from apps.jobs.models import IN_FLIGHT, EngineJob
from apps.reference.build_jobs import BuildJobRepository, BuildJobStateError
from apps.reference.models import (
    RefBuildJob,
    RefEvidenceChunk,
    RefMaterialVersion,
    RefRecord,
)
from apps.reference.records import RecordRepository, RecordValidationError
from apps.reference.schemas import to_json
from apps.staff.services import audit_id, require_course

from .ids import catalog_objective_ids, edge_id, is_catalog_objective

PREREQUISITE_KIND = "prerequisite-extraction"


class KnowledgeConflict(APIException):
    status_code = 409
    default_code = "conflict"
    default_detail = "The knowledge graph cannot be changed in its current state."


def invalid(detail, code="invalid"):
    return ValidationError({"detail": [ErrorDetail(detail, code=code)]})


def now_iso():
    return datetime.now(UTC).isoformat().replace("+00:00", "Z")


# Builds -------------------------------------------------------------------------------------

def job_view(job):
    try:
        result = jobs.job_result(job)
    except jobs.ResultInvalid:
        result = None
    return {
        "id": str(job.pk), "kind": job.kind, "status": job.status, "result": result,
        "error_code": job.error_code, "created_at": job.created_at, "completed_at": job.completed_at,
    }


@transaction.atomic
def request_build(account, course_id, data, idempotency_key):
    """POST /knowledge/builds: (job, created). An in-flight job with the same key is returned."""
    require_course(account, course_id, review=True)
    if idempotency_key:
        existing = EngineJob.objects.filter(
            course_id=course_id, idempotency_key=idempotency_key, status__in=IN_FLIGHT
        ).first()
        if existing:
            if existing.kind != "build_request" or existing.requested_by != account.ref_user_id:
                raise KnowledgeConflict("Idempotency key is already in use.")
            return job_view(existing), False
    if "document_ids" in data:
        payload = {"action": "create", "document_ids": list(dict.fromkeys(data["document_ids"]))}
    else:
        payload = {"action": "recheck-lecture", "lecture_id": data["recheck_lecture_id"]}
    payload["locale"] = data["locale"]
    job = jobs.enqueue("build_request", course_id, account.ref_user_id, payload, idempotency_key)
    audit(account, "knowledge.build_requested", "engine_job", audit_id(job.pk))
    return job_view(job), True


def build_history(account, course_id):
    require_course(account, course_id, review=True)
    from .auto import finalize_course  # auto imports this module

    finalize_course(course_id)
    rows = list(RefBuildJob.objects.filter(course_id=course_id).order_by("-created_at", "-id")[:30])
    proposal_ids = {
        document["proposalId"]
        for row in rows for document in row.documents or []
        if document.get("status") == "completed" and document.get("proposalId")
    }
    proposals = dict(RefRecord.objects.filter(
        course_id=course_id, kind="knowledge_proposal", id__in=proposal_ids,
    ).values_list("id", "data"))
    request = (EngineJob.objects.filter(course_id=course_id, kind="build_request", requested_by=account.ref_user_id)
               .only("id", "kind", "status", "result", "error_code", "created_at", "completed_at")
               .order_by("-created_at", "-id").first())
    return {"request": job_view(request) if request else None, "items": [
        {
            "id": row.id, "status": row.status, "locale": row.locale,
            "created_at": row.created_at, "updated_at": row.updated_at,
            "documents": [
                {
                    "version_id": d.get("versionId"), "source_key": d.get("sourceKey"), "title": d.get("title"),
                    "role": d.get("role"), "status": d.get("status"), "proposal_id": d.get("proposalId"),
                    "completedSteps": d.get("completedSteps"),
                    "error_code": d.get("error"),
                }
                for d in row.documents or []
            ],
            **build_discoveries(row.status, row.documents or [], proposals),
        }
        for row in rows
    ]}


def build_discoveries(status, documents, proposals):
    """Count unique discoveries across this build's completed lecture proposals, including cache hits."""
    concepts, links, stats = set(), set(), []
    for doc in documents:
        if doc.get("role") != "instructor" or doc.get("status") != "completed":
            continue
        proposal = proposals.get(doc.get("proposalId"))
        graph = (proposal.get("extracted") or proposal.get("graph")) if proposal else None
        if not graph or "concepts" not in graph or "edges" not in graph:
            return {"concepts_found": None, "links_found": None, "no_links_reason": None}
        concepts.update(c["id"] for c in graph["concepts"])
        links.update((e["from"], e["to"], e["type"]) for e in graph["edges"])
        stats.append(proposal.get("stats") or {})

    reason = None
    if status == "completed" and not links:
        if not concepts:
            reason = "no_concepts"
        elif any(s.get("partial") for s in stats):
            reason = "partial_link_extraction"
        elif stats and all(
            0 < (s.get("lectureConcepts") or 0) <= (s.get("conceptsWithoutUmbrellaPassage") or 0)
            for s in stats
        ):
            reason = "no_matching_reference"
        else:
            reason = "no_supported_links"
    return {"concepts_found": len(concepts), "links_found": len(links), "no_links_reason": reason}


@transaction.atomic
def build_action(account, course_id, job_id, action):
    """POST /knowledge/builds/{jobId}: cancel writes status only; retry enqueues build_request."""
    require_course(account, course_id, review=True)
    try:
        uuid.UUID(job_id)
    except ValueError:
        raise Http404 from None
    row = RefBuildJob.objects.filter(course_id=course_id, id=job_id).first()
    if row is None:
        raise Http404
    if action == "cancel":
        try:
            view = BuildJobRepository().cancel(course_id, job_id)
        except BuildJobStateError:
            raise KnowledgeConflict("Only a queued or processing build can be cancelled.") from None
        audit(account, "knowledge.build_cancelled", "course", audit_id(f"course:{course_id}:build:{job_id}"))
        return {"id": view.id, "kind": "knowledge_build", "status": view.status, "result": None,
                "error_code": None, "created_at": view.created_at, "completed_at": None}
    if row.status not in ("failed", "cancelled"):
        raise KnowledgeConflict("Only a failed or cancelled build can be retried.")
    job = jobs.enqueue("build_request", course_id, account.ref_user_id,
                       {"action": "retry", "job_id": job_id, "locale": row.locale}, f"build-retry:{job_id}")
    audit(account, "knowledge.build_retried", "engine_job", audit_id(job.pk))
    return job_view(job)


# Edge review --------------------------------------------------------------------------------

def latest_proposal(account, course_id):
    """Read the latest graph extraction, retaining dropped edges for the review screen.
    `publish_error` says why the automatic publication could not publish it (None when it did)."""
    require_course(account, course_id, review=True)
    from .auto import finalize_course  # auto imports this module

    publish_error = finalize_course(course_id)
    row = (RefRecord.objects.filter(kind="knowledge_proposal", course_id=course_id,
                                    data__kind=PREREQUISITE_KIND)
           .order_by("-created_at", "-id").first())
    if row is None:
        return {"proposal_id": None, "build_job_id": None, "concepts": [], "edges": [], "publish_error": publish_error}
    stored = row.data
    source = stored.get("extracted") or stored.get("graph") or {}
    reviewed = stored.get("status") in ("approved", "published", "rejected")
    kept = (stored.get("graph") or {}).get("edges", []) if stored.get("status") != "rejected" else []
    edges = []
    for edge in source.get("edges", []):
        identity = edge_id(edge["from"], edge["to"])
        retained = next((e for e in kept if e.get("proposalEdgeId") == identity or
                         (e["from"], e["to"]) == (edge["from"], edge["to"])), None)
        edges.append({
            "id": identity, "from_concept": edge["from"], "to_concept": edge["to"],
            "kind": retained["type"] if reviewed and retained is not None else edge["type"],
            "status": ("kept" if retained is not None else "dropped") if reviewed else "proposed",
            "evidence_ids": edge.get("evidenceIds", []),
        })
    build = (RefBuildJob.objects.filter(course_id=course_id, documents__contains=[{"proposalId": row.id}])
             .order_by("-created_at", "-id").first())
    return {
        "proposal_id": row.id, "build_job_id": build.id if build is not None else None,
        "concepts": [{"id": c["id"], "label": c["label"], "evidence_ids": c.get("evidenceIds", [])}
                     for c in source.get("concepts", [])],
        "edges": edges,
        "publish_error": publish_error if stored.get("status") != "published" else None,
    }


def relation_cycle(edges, kind):
    """True when the `kind` edges form a directed cycle. Each relation is checked on its own:
    a sub-concept may also be a prerequisite of its parent, but neither relation may loop."""
    graph = {}
    for e in edges:
        if e["type"] == kind:
            graph.setdefault(e["from"], set()).add(e["to"])
    state = {}

    def visit(node):
        state[node] = 1
        for nxt in graph.get(node, ()):
            if state.get(nxt) == 1 or (nxt not in state and visit(nxt)):
                return True
        state[node] = 2
        return False

    return any(node not in state and visit(node) for node in list(graph))


def prerequisite_cycle(edges):
    return relation_cycle(edges, "prerequisite")


def hierarchy_cycle(edges):
    """`part_of` must stay acyclic: a sub-concept may have several parents (a DAG), never itself as an ancestor."""
    return relation_cycle(edges, "part_of")


@transaction.atomic
def review_edges(account, course_id, data):
    """POST /knowledge/edges/review: keep, drop or retype extracted relationships. Evidence and
    reasons always come from the stored extraction (reference reviewPrerequisiteEdges)."""
    require_course(account, course_id, review=True)
    from .confidence import lock_course
    from .models import ConceptEvaluation

    lock_course(course_id)
    row = (RefRecord.objects.select_for_update()
           .filter(kind="knowledge_proposal", course_id=course_id, id=data["proposal_id"]).first())
    if row is None:
        raise Http404
    if ((data.get("reject_concepts") or data.get("resolutions"))
            and ConceptEvaluation.objects.filter(course_id=course_id, proposal_id=row.id).exists()):
        raise KnowledgeConflict("Concepts are decided through confidence review.")
    result = review_proposal(course_id, row, data, account.ref_user_id)
    audit(account, "knowledge.edges_reviewed", "course", audit_id(f"course:{course_id}:proposal:{row.id}"))
    return result


def review_proposal(course_id, row, data, reviewer_id):
    """Write a reviewed graph onto a locked prerequisite proposal; reviewer_id is None when automatic."""
    stored = row.data
    if stored.get("status") == "published":
        raise KnowledgeConflict("This proposal is already published.")
    source = stored.get("extracted")
    if stored.get("kind") != PREREQUISITE_KIND or not source:
        raise invalid("Only prerequisite extractions can be reviewed here.")
    rejected = set(data.get("reject_concepts", []))
    resolutions = data.get("resolutions", {})
    lecture_ids = set(stored.get("lectureConceptIds") or [])
    edges = []
    for decision in data["accept"]:
        edge = next((e for e in source["edges"]
                     if ("id" not in decision or edge_id(e["from"], e["to"]) == decision["id"])
                     and ("from" not in decision or
                          (e["from"], e["to"]) == (decision["from"], decision["to"]))), None)
        if edge is None:
            raise invalid("An accepted relationship is not in the extraction.")
        if edge["from"] in rejected or edge["to"] in rejected:
            continue
        if any(e["from"] == edge["from"] and e["to"] == edge["to"] for e in edges):
            raise invalid("A relationship is listed twice.")
        edges.append({**edge, "type": decision.get("type") or edge["type"],
                      "proposalEdgeId": edge_id(edge["from"], edge["to"])})
    used = {end for e in edges for end in (e["from"], e["to"])}
    concepts = [c for c in source["concepts"] if c["id"] not in rejected and (c["id"] in lecture_ids or c["id"] in used)]
    if not concepts:
        raise invalid("The review keeps no concept.")
    imported = {c["id"]: c.get("importedFrom") for c in (stored.get("graph") or {}).get("concepts", [])}
    grouped = {}
    for concept in concepts:
        target = resolutions.get(concept["id"], concept["id"])
        candidates = concept.get("identityCandidates") or []
        if target != concept["id"] and not any(k.get("id") == target for k in candidates):
            raise invalid("A resolution names an unknown identity.")
        clean = {k: v for k, v in concept.items() if k != "identityCandidates"}
        label = next((k["label"] for k in candidates if k.get("id") == target), clean["label"])
        prior = grouped.get(target, {})
        merged = {**clean, "id": target, "label": label,
                  "evidenceIds": list(dict.fromkeys([*prior.get("evidenceIds", []), *clean["evidenceIds"]])),
                  "aliases": list(dict.fromkeys([*prior.get("aliases", []), *clean.get("aliases", [])]))}
        if merged.get("scope") == "foundation" and imported.get(concept["id"]):
            merged["importedFrom"] = imported[concept["id"]]
        grouped[target] = merged
    mapped = [{**e, "from": resolutions.get(e["from"], e["from"]), "to": resolutions.get(e["to"], e["to"])} for e in edges]
    graph = {"concepts": list(grouped.values()), "edges": mapped}
    supplied = set(stored.get("evidenceIds") or [])
    cited = [i for c in graph["concepts"] for i in c["evidenceIds"]] + [i for e in mapped for i in e.get("evidenceIds", [])]
    if any(i not in supplied for i in cited):
        raise invalid("The reviewed graph cites evidence the extraction did not use.")
    if prerequisite_cycle(mapped):
        raise invalid("The reviewed prerequisites form a cycle.")
    if hierarchy_cycle(mapped):
        raise invalid("The reviewed sub-concept hierarchy forms a cycle.", code="hierarchy_cycle")
    reviewed = {**stored, "status": "approved", "graph": graph,
                "reviewedBy": reviewer_id, "reviewedAt": now_iso()}
    if reviewer_id is None:
        reviewed["autoAccepted"] = True
    repo = RecordRepository()
    try:
        if not repo.update_prerequisite_proposal(course_id, row.id, reviewed):
            raise KnowledgeConflict("This proposal is already published.")
    except RecordValidationError as error:
        raise invalid(str(error)) from None
    repo.create_knowledge_review(course_id, str(uuid.uuid4()), reviewer_id,
                                 {"proposalId": row.id, "status": "approved", "previous": stored,
                                  "edited": reviewer_id is not None})
    return {
        "proposal_id": row.id,
        "status": "approved",
        "concepts": len(graph["concepts"]),
        "edges": [{"from": e["from"], "to": e["to"], "type": e["type"]} for e in mapped],
    }


# Publication --------------------------------------------------------------------------------

def approved_evidence(repo, course_id, ids):
    """Approved, current, model-usable chunks among `ids`: this course's, or umbrella material of
    a course in the same major (reference publishKnowledge)."""
    course = repo.get_course(course_id)
    major = course.data.majorId if course else None
    siblings = {r.course_id for r in repo.list_courses(major)} if major else set()
    siblings.add(course_id)
    versions = {
        v["id"]: v for v in RefMaterialVersion.objects.filter(
            course_id__in=siblings, current_version=True, rights__sendToModel=True, rights__displayExcerpt=True,
        ).values("id", "course_id", "role")
    }
    found = set()
    for chunk in RefEvidenceChunk.objects.filter(id__in=ids, status="approved").values("id", "version_id", "course_id"):
        version = versions.get(chunk["version_id"])
        if version and (chunk["course_id"] == course_id or version["role"] == "umbrella"):
            found.add(chunk["id"])
    return found


def is_demo_release(repo, course_id, release):
    """D38: the hand-seeded demo graph (fixture, or concept ids that are catalog objective ids)."""
    if release.data.fixture:
        return True
    catalog = catalog_objective_ids(repo.list_objectives(course_id))
    return any(is_catalog_objective(c.id, catalog) for c in release.data.graph.concepts)


def release_view(release):
    graph = release.data.graph
    return {
        "release_id": release.id,
        "published_at": release.data.publishedAt,
        "concepts": [{"id": c.id, "label": to_json(c.label), "evidence_ids": c.evidenceIds} for c in graph.concepts],
        "edges": [{"from": e.from_, "to": e.to, "type": e.type, "evidence_ids": e.evidenceIds, "origin": e.origin}
                  for e in graph.edges],
    }


@transaction.atomic
def publish(account, course_id):
    """POST /knowledge/publish: merge approved prerequisite proposals into a new release."""
    require_course(account, course_id, publish=True)
    from .confidence import lock_course

    lock_course(course_id)
    release = publish_release(course_id, account.ref_user_id)
    audit(account, "knowledge.graph_published", "graph_release", audit_id(release.id))
    return release_view(release)


def publish_release(course_id, publisher_id, *, proposal_id=None, required=True):
    """Publish newly eligible, scored concepts and links whose two endpoints are eligible."""
    from .confidence import publication_candidates

    repo = RecordRepository()
    publications = list(publication_candidates(course_id, proposal_id))
    if not publications:
        if required:
            raise KnowledgeConflict("There are no newly approved, scored concepts to publish.")
        return None
    prior = repo.latest_graph_release(course_id)
    graph = {"concepts": [], "edges": []}
    if prior is not None and not is_demo_release(repo, course_id, prior):  # D38: demo graph is discarded
        old = to_json(prior.data.graph)
        cited = {i for part in ("concepts", "edges") for x in old[part] for i in x.get("evidenceIds", [])}
        approved = set(RefEvidenceChunk.objects.filter(id__in=cited, status="approved").values_list("id", flat=True))

        def retain(entry):
            ids = [i for i in entry.get("evidenceIds", []) if i in approved]
            return [{**entry, "evidenceIds": ids}] if ids else []

        graph["concepts"] = [c for entry in old["concepts"] for c in retain(entry)]
        kept = {c["id"] for c in graph["concepts"]}
        graph["edges"] = [e for entry in old["edges"] for e in retain(entry) if e["from"] in kept and e["to"] in kept]
    available = {c["id"] for c in graph["concepts"]}
    available.update(c["id"] for *_, delta in publications for c in delta["concepts"])
    for *_, delta in publications:
        delta["edges"] = [e for e in delta["edges"] if {e["from"], e["to"]} <= available]
    claims = {i for *_, delta in publications for part in ("concepts", "edges") for x in delta[part]
              for i in x.get("evidenceIds", [])}
    if claims - approved_evidence(repo, course_id, claims):
        raise KnowledgeConflict("The proposals cite evidence that is not approved.")
    for *_, delta in publications:
        for concept in delta["concepts"]:
            index = next((i for i, n in enumerate(graph["concepts"]) if n["id"] == concept["id"]), None)
            if index is None:
                graph["concepts"].append(concept)
                continue
            old = graph["concepts"][index]
            graph["concepts"][index] = {
                **old, **concept, "label": old["label"],
                "scope": "course" if "course" in (old.get("scope"), concept.get("scope")) else old.get("scope") or concept.get("scope"),
                "aliases": list(dict.fromkeys([*old.get("aliases", []), *concept.get("aliases", [])])),
                "evidenceIds": list(dict.fromkeys([*old.get("evidenceIds", []), *concept.get("evidenceIds", [])])),
            }
        for edge in delta["edges"]:
            same = next((e for e in graph["edges"]
                         if (e["from"], e["to"], e["type"]) == (edge["from"], edge["to"], edge["type"])), None)
            if same:
                same["evidenceIds"] = list(dict.fromkeys([*same.get("evidenceIds", []), *edge.get("evidenceIds", [])]))
            else:
                graph["edges"].append(edge)
    if any(not c.get("evidenceIds") for c in graph["concepts"]):
        raise KnowledgeConflict("Every published concept needs evidence (D38).")
    if prerequisite_cycle(graph["edges"]):
        raise KnowledgeConflict("The published prerequisites would form a cycle.")
    if hierarchy_cycle(graph["edges"]):
        raise KnowledgeConflict("The published sub-concept hierarchy would form a cycle.")
    release_id = str(uuid.uuid4())
    try:
        with transaction.atomic():
            release = repo.create_graph_release(course_id, release_id, {
                "graph": graph, "publishedBy": publisher_id, "publishedAt": now_iso(),
                "proposalIds": [p.id for p, *_ in publications], "fixture": False,
            })
    except RecordValidationError as error:
        raise KnowledgeConflict(str(error)) from None
    except DatabaseError:  # the km index trigger refuses cycles across published courses
        raise KnowledgeConflict("The release was refused by the knowledge index.") from None
    from .models import ConceptHistory

    for proposal, evaluation, ready, concepts, edges, delta in publications:
        ConceptHistory.objects.bulk_create([
            ConceptHistory(tenant_id=evaluation.tenant_id, course_id=course_id, proposal_id=proposal.id,
                           concept_id=concept["id"], kind="graph_release", detail={"release_id": release.id})
            for concept in delta["concepts"]
        ])
        evaluation.published_ids = sorted(ready)
        evaluation.save(update_fields=["published_ids"])
        remaining = {c["id"] for c in concepts} - ready
        if all(evaluation.decisions.get(cid) in ("reject", "override_reject") for cid in remaining):
            repo.update_prerequisite_proposal(course_id, proposal.id, {
                **proposal.data,
                "status": "published",
                "graph": {
                    "concepts": [c for c in concepts if c["id"] in ready],
                    "edges": [e for e in edges if {e["from"], e["to"]} <= ready],
                },
            })
    return release
