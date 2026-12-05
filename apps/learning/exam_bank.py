"""Course-owned exam questions and readiness from the learner's completed mock."""

from collections import Counter, defaultdict, deque

from django.utils import timezone

from .models import Delivery, ExamPlan, InteractionEvent, MockResult

EXAM_ID = "exam-preparation"


def exam_selection(repo, course_id, learner, release):
    labels = {concept.id: concept.label for concept in release.data.graph.concepts} if release else {}
    aliases = {row.data.objectiveId: row.data.conceptId for row in repo.list_objectives(course_id)}

    def canonical(value):
        if value in labels:
            return value
        return aliases.get(value) or value.removeprefix("c:")

    groups = defaultdict(list)
    for row in repo.list_items(course_id):
        item = row.data
        concept = item.conceptId or canonical(item.objectiveId)
        if concept in labels and item.bank == "exam" and item.approved and not item.protected and item.kind in ("choice", "critique", "transfer"):
            groups[concept].append(row)
    plan = ExamPlan.objects.filter(learner=learner, course_id=course_id).first()
    weights = {}
    if plan:
        for row in plan.concepts:
            concept = canonical(row["concept_id"])
            if concept in labels:
                weights.setdefault(concept, row["weight"])
    else:
        weights = dict.fromkeys(groups, 1)
    return labels, groups, plan, weights


def mock_questions(groups, weights, limit=20):
    # Include each covered concept before taking a second question from any of them.
    active = deque(deque(groups[c]) for c in sorted(weights, key=lambda c: -weights[c]) if groups.get(c))
    result = []
    while active and len(result) < limit:
        questions = active.popleft()
        result.append(questions.popleft())
        if questions:
            active.append(questions)
    return result


def readiness(learner, course_id, selection, run_id=None):
    labels, groups, plan, weights = selection
    if run_id is None:
        run_id = MockResult.objects.filter(
            learner=learner, course_id=course_id, exam_id=EXAM_ID,
        ).order_by("-completed_at", "-pk").values_list("run_id", flat=True).first()
    concepts_by_item = {row.id: concept for concept, items in groups.items() for row in items}
    assessed, correct = Counter(), Counter()
    if run_id is not None:
        deliveries = Delivery.objects.filter(learner=learner, context="mock", run_id=run_id)
        for item_id in deliveries.values_list("item_id", flat=True):
            if concept := concepts_by_item.get(item_id):
                assessed[concept] += 1
        answers = InteractionEvent.objects.filter(
            learner=learner, course_id=course_id, event_type="answer_submitted",
            delivery__in=deliveries, is_correct=True,
        ).values_list("delivery__item_id", flat=True)
        for item_id in answers:
            if concept := concepts_by_item.get(item_id):
                correct[concept] += 1
    rows = []
    for concept, weight in weights.items():
        score = correct[concept] / assessed[concept] if assessed[concept] else None
        label = labels[concept]
        rows.append({
            "concept_id": concept, "title": {"en": label.en, "ar": label.ar},
            "weight": weight, "questions": len(groups.get(concept, ())), "score": score,
        })
    covered_weight = sum(row["weight"] for row in rows if row["questions"])
    assessed_weight = sum(row["weight"] for row in rows if row["score"] is not None)
    weighted_score = sum(row["weight"] * row["score"] for row in rows if row["score"] is not None)
    return {
        "exam_id": EXAM_ID,
        "readiness": weighted_score / assessed_weight if assessed_weight else None,
        "days_left": (plan.date - timezone.localdate()).days if plan else None,
        "questions_available": sum(map(len, groups.values())),
        "planned_questions": sum(row["questions"] for row in rows),
        "covered_weight": covered_weight,
        "assessed_weight": assessed_weight,
        "total_weight": sum(weights.values()),
        "by_concept": rows,
        "concepts": [
            {"concept_id": concept, "title": {"en": label.en, "ar": label.ar}, "questions": len(groups.get(concept, ()))}
            for concept, label in labels.items()
        ],
    }
