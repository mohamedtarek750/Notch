"""Database-independent contract checks; no test database is requested."""
from unittest.mock import patch

from apps.courses.student_portal import current_course_ids, StudentCoursesView
from apps.courses.curriculum_views import IsActiveStudent
from apps.learning.lectures import academic_order
from apps.staff.models import MaterialOrder


def test_current_term_intersects_enrollment_without_date_inference():
    terms = {"current": {"id": "active"}, "history": {"id": "old"}, "other": {"id": "active"}}
    assert current_course_ids({"current", "history", "missing"}, terms, "active") == ["current"]
    assert current_course_ids({"current"}, terms, None) == []
    assert current_course_ids(set(), terms, "active") == []


def test_student_endpoint_keeps_account_and_active_student_permissions():
    assert IsActiveStudent in StudentCoursesView.permission_classes
    assert len(StudentCoursesView.permission_classes) > 1


def test_learning_sessions_use_instructor_order_and_put_unordered_last():
    rows = [
        {"key": "later", "title": "Lecture 1"},
        {"key": "first", "title": "Lecture 2"},
        {"key": "legacy", "title": "Lecture 0"},
    ]
    with patch.object(MaterialOrder.objects, "filter") as query:
        query.return_value.values_list.return_value = [("later", 2), ("first", 1)]
        ordered = academic_order("course", rows)
    assert [(row["key"], row["academic_order"]) for row in ordered] == [
        ("first", 1), ("later", 2), ("legacy", None),
    ]
