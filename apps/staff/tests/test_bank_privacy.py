"""D37: reviewer keys stay out of nested student response content."""

import pytest

from apps.learning.tests.test_api import seed_learning, student  # noqa: F401

pytestmark = pytest.mark.django_db


def test_bank_keys_never_appear_in_student_practice_or_path(student):  # noqa: F811
    seed_learning(student)

    def assert_no_keys(value):
        if isinstance(value, dict):
            assert not {"key", "key_ref"} & value.keys()
            for child in value.values():
                assert_no_keys(child)
        elif isinstance(value, list):
            for child in value:
                assert_no_keys(child)

    for response in (
        student.get("/api/v1/courses/L06/path"),
        student.post("/api/v1/courses/L06/practice/next", {}, format="json"),
    ):
        assert response.status_code == 200
        assert_no_keys(response.data)
