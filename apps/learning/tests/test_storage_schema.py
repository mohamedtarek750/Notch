import uuid

import pytest
from django.apps import apps


def test_learning_storage_schema_has_no_private_columns():
    expected = {
        "LearningSession": {"id", "learner", "course_id", "started_at", "ended_at"},
        "Delivery": {"delivery_id", "learner", "item_id", "family_id", "objective_id", "difficulty", "context", "assisted", "hints_used", "issued_at", "choice_ids"},
        "MasterySnapshot": {"id", "learner", "course_id", "objective_id", "mastery", "model_name", "model_version", "computed_at", "based_on_event_id"},
        "InteractionEvent": {"event_id", "learner", "course_id", "delivery", "payload", "client_sequence", "clock_skewed"},
        "RoutingDecision": {"id", "learner", "course_id"},
        "RoutingDecisionStep": {"decision", "position", "concept_id"},
        "RoutingRecommendation": {"decision", "position", "learning_item_id"},
    }
    forbidden = ("answer", "explanation", "elapsed", "duration", "email", "name")
    for model_name, fields in expected.items():
        model = apps.get_model("learning", model_name)
        names = {field.name for field in model._meta.local_fields}
        assert fields <= names
        assert not any(part in name for name in names for part in forbidden if name != "model_name")


def test_mastery_snapshot_rejects_mutations():
    model = apps.get_model("learning", "MasterySnapshot")
    with pytest.raises(TypeError):
        model.objects.all().update(mastery=0.5)
    with pytest.raises(TypeError):
        model.objects.all().delete()
    with pytest.raises(TypeError):
        model.objects.bulk_update([], ["mastery"])
    with pytest.raises(TypeError):
        model().delete()


@pytest.mark.django_db
def test_learning_storage_persists_without_personal_data():
    from apps.accounts.models import Learner
    from apps.learning.models import Delivery, LearningSession, MasterySnapshot

    learner = Learner.objects.create(course_id="course:test")
    session = LearningSession.objects.create(learner=learner, course_id="course:test")
    delivery = Delivery.objects.create(
        learner=learner, item_id="item:test", objective_id="objective:test",
        difficulty="easy", context="practice",
    )
    snapshot = MasterySnapshot.objects.create(
        learner=learner, course_id="course:test", objective_id="objective:test",
        mastery=0.5, model_version="1", based_on_event_id=uuid.uuid4(),
    )
    assert session.ended_at is None
    assert not delivery.assisted
    assert snapshot.mastery == 0.5
