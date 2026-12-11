import uuid

from django.db import models
from django.utils import timezone

ADAPTIVE_PLAN_STATUSES = ("active", "expired", "superseded")


class LearningSession(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    learner = models.ForeignKey("accounts.Learner", on_delete=models.PROTECT)
    course_id = models.CharField(max_length=160)
    started_at = models.DateTimeField(default=timezone.now)
    ended_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "nb_learning_session"


class Delivery(models.Model):
    delivery_id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    learner = models.ForeignKey("accounts.Learner", on_delete=models.PROTECT)
    item_id = models.CharField(max_length=160)
    run_id = models.UUIDField(null=True, db_index=True)
    exam_id = models.CharField(max_length=64, null=True)
    item_digest = models.CharField(max_length=64, null=True)
    key_ref = models.CharField(max_length=16, null=True)
    # NULL identifies a delivery issued before D28; it cannot be safely graded.
    choice_ids = models.JSONField(null=True)
    family_id = models.CharField(max_length=160, null=True, blank=True)
    objective_id = models.CharField(max_length=160)
    difficulty = models.CharField(max_length=16)
    context = models.CharField(max_length=32)
    assisted = models.BooleanField(default=False)
    hints_used = models.PositiveIntegerField(default=0)
    issued_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = "nb_delivery"
        constraints = [
            models.CheckConstraint(condition=models.Q(item_digest__isnull=True) | models.Q(item_digest__regex=r"^[0-9a-f]{64}$"), name="nb_delivery_digest_format"),
            models.CheckConstraint(condition=models.Q(key_ref__isnull=True) | models.Q(key_ref__regex=r"^[a-z][a-z0-9_]{0,15}$"), name="nb_delivery_key_format"),
        ]


class AppendOnlyQuerySet(models.QuerySet):
    def update(self, **kwargs):
        raise TypeError("Mastery snapshots are append-only.")

    def delete(self):
        raise TypeError("Mastery snapshots are append-only.")

    def bulk_update(self, *args, **kwargs):
        raise TypeError("Mastery snapshots are append-only.")


class MasterySnapshot(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    learner = models.ForeignKey("accounts.Learner", on_delete=models.PROTECT)
    course_id = models.CharField(max_length=160)
    objective_id = models.CharField(max_length=160)
    mastery = models.FloatField()
    model_name = models.CharField(max_length=32, default="bkt")
    model_version = models.CharField(max_length=32)
    computed_at = models.DateTimeField(default=timezone.now)
    based_on_event_id = models.UUIDField()

    objects = AppendOnlyQuerySet.as_manager()

    def save(self, *args, **kwargs):
        if not self._state.adding:
            raise TypeError("Mastery snapshots are append-only.")
        return super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise TypeError("Mastery snapshots are append-only.")

    class Meta:
        db_table = "nb_mastery_snapshot"
        constraints = [models.CheckConstraint(condition=models.Q(mastery__gte=0, mastery__lte=1), name="nb_mastery_range")]


class InteractionEvent(models.Model):
    event_id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    learner = models.ForeignKey("accounts.Learner", on_delete=models.PROTECT)
    course_id = models.CharField(max_length=160)
    session = models.ForeignKey(LearningSession, null=True, on_delete=models.PROTECT)
    event_type = models.CharField(max_length=32)
    occurred_at = models.DateTimeField()
    received_at = models.DateTimeField(default=timezone.now)
    schema_version = models.CharField(max_length=8, default="1.0")
    client_sequence = models.PositiveBigIntegerField()
    delivery = models.ForeignKey(Delivery, null=True, on_delete=models.PROTECT)
    item_id = models.CharField(max_length=160, null=True)
    objective_id = models.CharField(max_length=160, null=True)
    is_correct = models.BooleanField(null=True)
    assisted_at_submission = models.BooleanField(null=True)
    clock_skewed = models.BooleanField(default=False)
    payload = models.JSONField()

    class Meta:
        db_table = "nb_interaction_event"
        constraints = [
            models.UniqueConstraint(fields=["learner", "client_sequence"], name="nb_event_learner_sequence"),
            models.UniqueConstraint(fields=["delivery"], condition=models.Q(event_type="answer_submitted"), name="nb_event_one_answer_delivery"),
            models.CheckConstraint(
                condition=(models.Q(event_type="answer_submitted", is_correct__isnull=False) | (~models.Q(event_type="answer_submitted") & models.Q(is_correct__isnull=True))),
                name="nb_event_correctness_type",
            ),
        ]


class AdaptivePlanItem(models.Model):
    """A learner-owned weekly practice recommendation, separate from academic activities."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    learner = models.ForeignKey("accounts.Learner", on_delete=models.PROTECT, related_name="adaptive_plan_items")
    course_id = models.CharField(max_length=160)
    release_id = models.CharField(max_length=160)
    objective_id = models.CharField(max_length=160)
    title = models.JSONField()
    reason_code = models.CharField(max_length=80)
    week_start = models.DateField()
    status = models.CharField(
        max_length=16, default="active",
        choices=[(value, value) for value in ADAPTIVE_PLAN_STATUSES],
    )
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = "nb_adaptive_plan_item"
        indexes = [models.Index(fields=["learner", "week_start"], name="nb_plan_learner_week")]
        constraints = [
            models.CheckConstraint(
                condition=models.Q(status__in=ADAPTIVE_PLAN_STATUSES), name="nb_plan_status",
            ),
            models.UniqueConstraint(
                fields=["learner", "course_id"],
                condition=models.Q(status="active"),
                name="nb_plan_one_active_course",
            ),
        ]


DIAGNOSIS_STAGES = ("diagnosing", "remediating", "reassessing", "closed")
DIAGNOSIS_OUTCOMES = ("confirmed", "cleared", "inconclusive")
DIAGNOSIS_REASSESSMENTS = ("cleared", "not_cleared", "inconclusive")
DIAGNOSIS_EXITS = ("learner_exit", "release_changed")


class DiagnosisEpisode(models.Model):
    """Phase 5: a durable prerequisite check for one original target (APPROVED_DECISIONS §1).

    Bound to the learner, release, original target, prerequisite and depth (1 or 2). Only deliveries
    listed in `deliveries` (server-issued, with their stage) can drive an outcome. A learner exit or a
    release change closes the episode without inventing an outcome.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    learner = models.ForeignKey("accounts.Learner", on_delete=models.PROTECT, related_name="diagnosis_episodes")
    course_id = models.CharField(max_length=160)
    release_id = models.CharField(max_length=160)
    target_objective_id = models.CharField(max_length=160)
    prerequisite_objective_id = models.CharField(max_length=160)
    parent = models.ForeignKey("self", null=True, blank=True, on_delete=models.PROTECT, related_name="children")
    depth = models.PositiveSmallIntegerField()
    trigger = models.CharField(max_length=16, choices=[("proactive", "proactive"), ("reactive", "reactive")])
    stage = models.CharField(max_length=16, default="diagnosing", choices=[(v, v) for v in DIAGNOSIS_STAGES])
    outcome = models.CharField(max_length=16, null=True, blank=True, choices=[(v, v) for v in DIAGNOSIS_OUTCOMES])
    reassessment = models.CharField(max_length=16, null=True, blank=True, choices=[(v, v) for v in DIAGNOSIS_REASSESSMENTS])
    exit_reason = models.CharField(max_length=16, null=True, blank=True, choices=[(v, v) for v in DIAGNOSIS_EXITS])
    policy_version = models.CharField(max_length=64)
    deliveries = models.JSONField(default=list)
    created_at = models.DateTimeField(default=timezone.now)
    updated_at = models.DateTimeField(default=timezone.now)
    closed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "nb_diagnosis_episode"
        indexes = [models.Index(fields=["learner", "target_objective_id"], name="nb_diag_learner_target")]
        constraints = [
            models.CheckConstraint(condition=models.Q(depth__gte=1, depth__lte=2), name="nb_diag_depth"),
            models.CheckConstraint(condition=models.Q(stage__in=DIAGNOSIS_STAGES), name="nb_diag_stage"),
            models.CheckConstraint(condition=models.Q(outcome__isnull=True) | models.Q(outcome__in=DIAGNOSIS_OUTCOMES), name="nb_diag_outcome"),
            models.CheckConstraint(condition=models.Q(stage="closed", closed_at__isnull=False) | (~models.Q(stage="closed") & models.Q(closed_at__isnull=True)), name="nb_diag_closed_at"),
            models.CheckConstraint(condition=~models.Q(target_objective_id=models.F("prerequisite_objective_id")), name="nb_diag_not_self"),
            models.UniqueConstraint(
                fields=["learner", "target_objective_id", "prerequisite_objective_id"],
                condition=~models.Q(stage="closed"), name="nb_diag_one_active",
            ),
        ]


LEARNING_STEPS = ("explanation", "understanding_check")


class LearningPosition(models.Model):
    """Phase 6: where a learner last was in one session of a course, so they can resume it.

    Navigation only: no academic evidence lives here. Mastery, assessment attempts and intervention
    state stay in their own records and are re-read (and re-validated against the published release)
    whenever a resume destination is built.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    learner = models.ForeignKey("accounts.Learner", on_delete=models.PROTECT, related_name="learning_positions")
    course_id = models.CharField(max_length=160)
    release_id = models.CharField(max_length=160)
    lecture_key = models.CharField(max_length=160)
    concept_id = models.CharField(max_length=160)
    via_concept_id = models.CharField(max_length=160, null=True, blank=True)
    step = models.CharField(max_length=24, default="explanation", choices=[(v, v) for v in LEARNING_STEPS])
    updated_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = "nb_learning_position"
        indexes = [models.Index(fields=["learner", "updated_at"], name="nb_position_learner_recent")]
        constraints = [
            models.CheckConstraint(condition=models.Q(step__in=LEARNING_STEPS), name="nb_position_step"),
            models.UniqueConstraint(fields=["learner", "lecture_key"], name="nb_position_one_per_session"),
        ]


class TeachingSession(models.Model):
    """Learner-owned teaching continuity. Never an assessment or mastery source."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    learner = models.ForeignKey("accounts.Learner", on_delete=models.PROTECT, related_name="teaching_sessions")
    course_id = models.CharField(max_length=160)
    release_id = models.CharField(max_length=160)
    concept_id = models.CharField(max_length=160)
    objective_id = models.CharField(max_length=160)
    plan = models.JSONField(default=list)
    turns = models.JSONField(default=list)
    canvas = models.JSONField(default=dict)
    focus_index = models.PositiveSmallIntegerField(default=0)
    strategy = models.CharField(max_length=32, default="default")
    presentation_style = models.CharField(max_length=32, default="default")
    presentation_locale = models.CharField(max_length=2, default="en")
    presentation_detail = models.CharField(max_length=8, default="standard")
    pending_question = models.CharField(max_length=500, default="", blank=True)
    pending_job_id = models.UUIDField(null=True, blank=True)
    pending_action = models.CharField(max_length=16, default="", blank=True)
    # Phase 3: where the lesson is (see teaching.STATES) and the open graded checkpoint, if any. The checkpoint is
    # an ordinary practice delivery from the approved bank; its answer goes through the attempt service.
    state = models.CharField(max_length=24, default="initializing")
    checkpoint = models.JSONField(default=dict, blank=True)
    # Phase 4: how many reveal steps of the current canvas the learner has opened (see teaching_canvas.MAX_REVEAL).
    reveal_step = models.PositiveSmallIntegerField(default=0)
    # Phase 6: the diagnosis detour offered from the session (episode, the state to return to, when it was handled).
    detour = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(default=timezone.now)
    updated_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = "nb_teaching_session"
        indexes = [models.Index(fields=["learner", "course_id", "updated_at"], name="nb_teaching_learner_recent")]
        constraints = [models.UniqueConstraint(fields=["learner", "course_id", "objective_id", "release_id"], name="nb_teaching_one_objective")]


class RoutingDecision(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    learner = models.ForeignKey("accounts.Learner", on_delete=models.PROTECT)
    course_id = models.CharField(max_length=160)
    session = models.ForeignKey(LearningSession, null=True, on_delete=models.PROTECT)
    trigger_event = models.ForeignKey(InteractionEvent, null=True, on_delete=models.PROTECT)
    diagnosed_concept_id = models.CharField(max_length=160)
    root_cause_concept_id = models.CharField(max_length=160)
    mastery_before = models.FloatField()
    threshold = models.FloatField()
    reason_code = models.CharField(max_length=80)
    rationale = models.CharField(max_length=160)
    model_version = models.CharField(max_length=32)
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = "nb_routing_decision"


class RoutingDecisionStep(models.Model):
    decision = models.ForeignKey(RoutingDecision, on_delete=models.PROTECT)
    position = models.PositiveIntegerField()
    concept_id = models.CharField(max_length=160)
    step_type = models.CharField(max_length=32)

    class Meta:
        db_table = "nb_routing_decision_step"
        constraints = [models.UniqueConstraint(fields=["decision", "position"], name="nb_route_step_position")]


class RoutingRecommendation(models.Model):
    decision = models.ForeignKey(RoutingDecision, on_delete=models.PROTECT)
    learning_item_id = models.CharField(max_length=160)
    position = models.PositiveIntegerField()

    class Meta:
        db_table = "nb_routing_decision_recommendation"
        constraints = [models.UniqueConstraint(fields=["decision", "position"], name="nb_route_rec_position")]


class SurveyResponse(models.Model):
    learner = models.ForeignKey("accounts.Learner", on_delete=models.PROTECT)
    course_id = models.CharField(max_length=160)
    usefulness = models.PositiveSmallIntegerField()
    trust = models.PositiveSmallIntegerField()
    language = models.PositiveSmallIntegerField()
    ease = models.PositiveSmallIntegerField()
    hints = models.PositiveSmallIntegerField()
    map = models.PositiveSmallIntegerField()
    pace = models.PositiveSmallIntegerField()
    recommend = models.PositiveSmallIntegerField()

    class Meta:
        db_table = "nb_survey_response"
        constraints = [models.UniqueConstraint(fields=["learner", "course_id"], name="nb_survey_learner_course")]


class ExamPlan(models.Model):
    learner = models.ForeignKey("accounts.Learner", on_delete=models.PROTECT)
    course_id = models.CharField(max_length=160)
    title = models.CharField(max_length=120)
    date = models.DateField()
    concepts = models.JSONField()

    class Meta:
        db_table = "nb_exam_plan"
        constraints = [models.UniqueConstraint(fields=["learner", "course_id"], name="nb_exam_plan_learner_course")]


class MockResult(models.Model):
    learner = models.ForeignKey("accounts.Learner", on_delete=models.PROTECT)
    course_id = models.CharField(max_length=160)
    run_id = models.UUIDField(unique=True)
    exam_id = models.CharField(max_length=64)
    n_delivered = models.PositiveIntegerField()
    n_correct = models.PositiveIntegerField()
    score = models.FloatField()
    readiness = models.FloatField(null=True)
    completed_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = "nb_mock_result"


class PosttestResult(models.Model):
    learner = models.ForeignKey("accounts.Learner", on_delete=models.PROTECT)
    course_id = models.CharField(max_length=160)
    run_id = models.UUIDField(unique=True)
    n_delivered = models.PositiveIntegerField()
    n_correct = models.PositiveIntegerField()
    score = models.FloatField()
    readiness = models.FloatField(null=True)
    completed_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = "nb_posttest_result"
        constraints = [models.UniqueConstraint(fields=["learner", "course_id"], name="nb_posttest_one_result")]




class ScopeMissCounter(models.Model):
    """D43(4)/D44(5): refused tutor questions (no_evidence, out_of_scope), counted only.

    No learner id and no question text. Incremented by a database trigger on nb_engine_job.
    """

    REASONS = ("no_evidence", "out_of_scope")

    course_id = models.TextField()
    objective_id = models.TextField(null=True, blank=True)
    day = models.DateField()
    reason = models.TextField(choices=[(r, r) for r in REASONS])
    count = models.PositiveIntegerField(default=0)

    class Meta:
        db_table = "nb_scope_miss_counter"
        constraints = [
            models.UniqueConstraint(fields=["course_id", "objective_id", "day", "reason"], nulls_distinct=False, name="nb_scope_miss_counter_unique"),
            models.CheckConstraint(condition=models.Q(reason__in=["no_evidence", "out_of_scope"]), name="nb_scope_miss_counter_reason"),
        ]
