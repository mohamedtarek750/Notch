import uuid

import pytest
from django.apps import apps
from django.db import DatabaseError, IntegrityError, transaction
from django.utils import timezone

from apps.accounts.models import Learner
from apps.learning.models import Delivery, MasterySnapshot


def test_event_and_routing_models_exist():
    for name in ("InteractionEvent", "RoutingDecision", "RoutingDecisionStep", "RoutingRecommendation"):
        assert apps.get_model("learning", name)._meta.db_table.startswith("nb_")


@pytest.mark.django_db(transaction=True)
def test_event_database_enforces_whitelist_and_append_only():
    event = apps.get_model("learning", "InteractionEvent")
    learner = Learner.objects.create(course_id="course:test")
    delivery = Delivery.objects.create(learner=learner, item_id="item:test", objective_id="obj:test", difficulty="easy", context="practice")
    base = dict(learner=learner, course_id="course:test", event_type="answer_submitted", occurred_at=timezone.now(), client_sequence=1, delivery=delivery, item_id="item:test", objective_id="obj:test", is_correct=True)
    with pytest.raises(IntegrityError), transaction.atomic():
        event.objects.create(**base, payload={"answer": "forbidden"})
    row = event.objects.create(**base, payload={"context": "practice", "answer_format": "choice"})
    with pytest.raises(DatabaseError), transaction.atomic():
        event.objects.filter(pk=row.pk).update(is_correct=False)
    with pytest.raises(DatabaseError), transaction.atomic():
        event.objects.filter(pk=row.pk).delete()
    with pytest.raises(IntegrityError), transaction.atomic():
        event.objects.create(**base, payload={"context": "practice", "answer_format": "choice"})


@pytest.mark.django_db(transaction=True)
def test_delivery_identity_is_immutable_but_hints_can_update():
    learner = Learner.objects.create(course_id="course:test")
    delivery = Delivery.objects.create(learner=learner, item_id="item:test", objective_id="obj:test", difficulty="easy", context="practice")
    Delivery.objects.filter(pk=delivery.pk).update(assisted=True, hints_used=1)
    with pytest.raises(DatabaseError), transaction.atomic():
        Delivery.objects.filter(pk=delivery.pk).update(family_id="changed")
    with pytest.raises(DatabaseError), transaction.atomic():
        Delivery.objects.filter(pk=delivery.pk).delete()

@pytest.mark.django_db(transaction=True)
def test_erasure_removes_every_owned_learning_row_and_keeps_consent():
    from apps.accounts.models import AuditEvent, ConsentRecord
    from apps.learning.erase import erase_learner
    from apps.learning.models import (
        AdaptivePlanItem,
        InteractionEvent,
        LearningSession,
        RoutingDecision,
        RoutingDecisionStep,
        RoutingRecommendation,
    )

    learner = Learner.objects.create(course_id="course:test")
    consent = ConsentRecord.objects.create(learner=learner, course_id="course:test", form_version="v1", status="active")
    plan = AdaptivePlanItem.objects.create(
        learner=learner, course_id="course:test", release_id="release:test",
        objective_id="obj:test", title={"en": "Practice", "ar": "تدريب"},
        reason_code="low_mastery", week_start=timezone.now().date(),
    )
    session = LearningSession.objects.create(learner=learner, course_id="course:test")
    delivery = Delivery.objects.create(learner=learner, item_id="item:test", family_id="f1", objective_id="obj:test", difficulty="easy", context="practice")
    event = InteractionEvent.objects.create(learner=learner, course_id="course:test", session=session, event_type="answer_submitted", occurred_at=timezone.now(), client_sequence=1, delivery=delivery, item_id=delivery.item_id, objective_id=delivery.objective_id, is_correct=True, payload={"context": "practice", "answer_format": "choice"})
    MasterySnapshot.objects.create(learner=learner, course_id="course:test", objective_id="obj:test", mastery=0.5, model_version="1", based_on_event_id=event.pk)
    decision = RoutingDecision.objects.create(learner=learner, course_id="course:test", session=session, trigger_event=event, diagnosed_concept_id="c1", root_cause_concept_id="c1", mastery_before=0.5, threshold=0.6, reason_code="continue", rationale="continue", model_version="1")
    RoutingDecisionStep.objects.create(decision=decision, position=0, concept_id="c1", step_type="concept")
    RoutingRecommendation.objects.create(decision=decision, position=0, learning_item_id="item:test")
    erase_learner(learner.pk)
    for model in (AdaptivePlanItem, LearningSession, Delivery, InteractionEvent, MasterySnapshot, RoutingDecision, RoutingDecisionStep, RoutingRecommendation):
        assert model.objects.count() == 0
    assert not AdaptivePlanItem.objects.filter(pk=plan.pk).exists()
    assert Learner.objects.filter(pk=learner.pk).exists()
    assert ConsentRecord.objects.filter(pk=consent.pk).exists()
    audit = AuditEvent.objects.get(action="learning.erase")
    assert audit.actor_id is None
    assert audit.occurred_at.hour == audit.occurred_at.minute == audit.occurred_at.second == 0
    assert str(learner.pk) not in audit.entity_id


@pytest.mark.django_db(transaction=True)
def test_local_erase_flag_is_not_visible_on_another_connection():
    from concurrent.futures import ThreadPoolExecutor

    from django.db import close_old_connections, models
    from django.db.models import Func, Value

    learner = Learner.objects.create(course_id="course:test")
    delivery = Delivery.objects.create(learner=learner, item_id="i", objective_id="o", difficulty="easy", context="practice")
    def other_connection():
        close_old_connections()
        try:
            with transaction.atomic():
                Delivery.objects.filter(pk=delivery.pk).delete()
        except DatabaseError:
            return True
        finally:
            close_old_connections()
        return False

    with transaction.atomic():
        Learner.objects.filter(pk=learner.pk).annotate(flag=Func(Value("notch.erase"), Value("1"), Value(True), function="set_config", output_field=models.TextField())).values_list("flag", flat=True).get()
        with ThreadPoolExecutor(max_workers=1) as pool:
            assert pool.submit(other_connection).result(timeout=10)
    assert Delivery.objects.filter(pk=delivery.pk).exists()

@pytest.mark.django_db(transaction=True)
def test_event_correctness_is_reserved_for_answers():
    event = apps.get_model("learning", "InteractionEvent")
    learner = Learner.objects.create(course_id="course:test")
    with pytest.raises(IntegrityError), transaction.atomic():
        event.objects.create(learner=learner, course_id="course:test", event_type="hint_requested", occurred_at=timezone.now(), client_sequence=1, is_correct=True, payload={"delivery_id": "d"})
    with pytest.raises(IntegrityError), transaction.atomic():
        event.objects.create(learner=learner, course_id="course:test", event_type="answer_submitted", occurred_at=timezone.now(), client_sequence=2, is_correct=None, payload={"context": "practice", "answer_format": "choice"})


@pytest.mark.django_db(transaction=True)
def test_snapshot_database_rejects_update_and_delete():
    learner = Learner.objects.create(course_id="course:test")
    snapshot = MasterySnapshot.objects.create(learner=learner, course_id="course:test", objective_id="o", mastery=0.3, model_version="1", based_on_event_id=uuid.uuid4())
    with pytest.raises(DatabaseError), transaction.atomic():
        MasterySnapshot._base_manager.filter(pk=snapshot.pk).update(mastery=0.4)
    with pytest.raises(DatabaseError), transaction.atomic():
        MasterySnapshot._base_manager.filter(pk=snapshot.pk).delete()

@pytest.mark.django_db(transaction=True)
def test_erase_clears_local_flag_even_if_previously_set():
    from django.db import models
    from django.db.models import Func, Value

    from apps.learning.erase import erase_learner

    erased = Learner.objects.create(course_id="course:test")
    other = Learner.objects.create(course_id="course:test")
    delivery = Delivery.objects.create(learner=other, item_id="i", objective_id="o", difficulty="easy", context="practice")
    with transaction.atomic():
        Learner.objects.filter(pk=erased.pk).annotate(flag=Func(Value("notch.erase"), Value("1"), Value(True), function="set_config", output_field=models.TextField())).values_list("flag", flat=True).get()
        erase_learner(erased.pk)
        with pytest.raises(DatabaseError), transaction.atomic():
            Delivery.objects.filter(pk=delivery.pk).delete()


@pytest.mark.django_db(transaction=True)
def test_delivery_choice_ids_are_safe_option_ids_only():
    learner = Learner.objects.create(course_id="course:test")
    base = dict(learner=learner, item_id="i", objective_id="o", difficulty="easy", context="practice")
    for invalid in ({"a": True}, ["not allowed spaces"], [123]):
        with pytest.raises((IntegrityError, DatabaseError)), transaction.atomic():
            Delivery.objects.create(**base, choice_ids=invalid)
    assert Delivery.objects.create(**base, choice_ids=["a", "b", "s1"]).choice_ids == ["a", "b", "s1"]


@pytest.mark.django_db(transaction=True)
def test_database_rejects_multiple_answers_per_delivery():
    event = apps.get_model("learning", "InteractionEvent")
    learner = Learner.objects.create(course_id="course:test")
    delivery = Delivery.objects.create(learner=learner, item_id="i", objective_id="o", difficulty="easy", context="practice")
    base = dict(learner=learner, course_id="course:test", event_type="answer_submitted", occurred_at=timezone.now(), delivery=delivery, is_correct=True, payload={"context": "practice", "answer_format": "choice"})
    event.objects.create(**base, client_sequence=1)
    with pytest.raises(IntegrityError), transaction.atomic():
        event.objects.create(**base, client_sequence=2)


@pytest.mark.django_db
def test_legacy_answer_assistance_uses_only_earlier_hint_events():
    from datetime import timedelta

    from apps.learning.api import attempts_for
    from apps.learning.models import InteractionEvent

    learner = Learner.objects.create(course_id="course:test")
    delivery = Delivery.objects.create(learner=learner, item_id="i", family_id="f", objective_id="o", difficulty="easy", context="practice", assisted=True)
    now = timezone.now()
    InteractionEvent.objects.create(learner=learner, course_id="course:test", event_type="answer_submitted", occurred_at=now, received_at=now, client_sequence=1, delivery=delivery, objective_id="o", is_correct=False, payload={"context": "practice", "answer_format": "choice"})
    InteractionEvent.objects.create(learner=learner, course_id="course:test", event_type="hint_requested", occurred_at=now + timedelta(seconds=1), received_at=now + timedelta(seconds=1), client_sequence=2, delivery=delivery, payload={"delivery_id": str(delivery.pk)})
    assert attempts_for(learner, "course:test")[0].assisted is False


@pytest.mark.django_db(transaction=True)
def test_delivery_choice_ids_are_immutable():
    learner = Learner.objects.create(course_id="course:test")
    delivery = Delivery.objects.create(learner=learner, item_id="i", objective_id="o", difficulty="easy", context="practice", choice_ids=["a", "b"])
    with pytest.raises(DatabaseError), transaction.atomic():
        Delivery.objects.filter(pk=delivery.pk).update(choice_ids=["a", "c"])
