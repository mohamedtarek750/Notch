"""Phase 7 (D-LS1): learned lesson defaults from counted explicit choices, with the learner in control."""

import pytest
from django.utils import timezone

from apps.accounts.models import Preference, PreferenceSignal
from apps.accounts.personalization import LEARN_AFTER
from apps.accounts.tests.test_accounts import client_for, register_fake_erase_hook

pytestmark = pytest.mark.django_db
URL = "/api/v1/me/personalization"


def choose(client, signal, value, times=1):
    for _ in range(times):
        response = client.post(f"{URL}/choices", {"signal": signal, "value": value}, format="json")
        assert response.status_code == 200
    return response.json()


def test_only_counts_and_the_day_are_stored(identities):
    client = client_for(identities["student"])
    assert choose(client, "style", "analogy", 2) == {"recorded": True}
    row = PreferenceSignal.objects.get(account=identities["student"])
    assert (row.signal, row.value, row.count, row.last_day) == ("style", "analogy", 2, timezone.now().date())
    # The model has no field for durations, answers, prompts or timestamps finer than a day.
    assert {field.name for field in PreferenceSignal._meta.get_fields()} == {"id", "account", "signal", "value", "count", "last_day"}
    data = client.get(URL).json()
    assert data["signals"] == [{"signal": "style", "value": "analogy", "count": 2, "last_day": timezone.now().date().isoformat()}]
    assert data["automatic"] is True and data["locks"] == [] and data["learned"] == {}


def test_a_value_is_learned_after_repeated_choices_and_only_as_a_clear_favourite(identities):
    client = client_for(identities["student"])
    choose(client, "detail", "brief", LEARN_AFTER - 1)
    assert client.get(URL).json()["learned"] == {}
    choose(client, "detail", "brief")
    assert client.get(URL).json()["learned"] == {"detail": "brief"}
    # A tie is not a favourite.
    choose(client, "detail", "detailed", LEARN_AFTER)
    assert client.get(URL).json()["learned"] == {}
    choose(client, "detail", "detailed")
    choose(client, "language", "ar", LEARN_AFTER)
    choose(client, "activity", "lab", 5)
    # Activities are shown but never become a lesson default.
    assert client.get(URL).json()["learned"] == {"detail": "detailed", "language": "ar"}


def test_locks_and_turning_it_off(identities):
    client = client_for(identities["student"])
    choose(client, "style", "worked_example", LEARN_AFTER)
    locked = client.put(URL, {"locks": ["style"]}, format="json").json()
    assert locked["locks"] == ["style"] and locked["learned"] == {}
    client.put(URL, {"locks": []}, format="json")
    off = client.put(URL, {"automatic": False}, format="json").json()
    assert off["automatic"] is False and off["learned"] == {}
    # While off, nothing more is recorded.
    assert choose(client, "style", "worked_example") == {"recorded": False}
    assert PreferenceSignal.objects.get(account=identities["student"]).count == LEARN_AFTER
    assert Preference.objects.get(account=identities["student"]).auto_personalization is False


def test_reset_clears_what_was_learned_but_keeps_the_settings(identities):
    client = client_for(identities["student"])
    client.put(URL, {"locks": ["language"]}, format="json")
    choose(client, "style", "summary", LEARN_AFTER)
    reset = client.post(f"{URL}/reset", {}, format="json").json()
    assert reset["signals"] == [] and reset["learned"] == {} and reset["locks"] == ["language"]
    assert not PreferenceSignal.objects.exists()


@pytest.mark.parametrize("body", [
    {"signal": "style", "value": "default"},       # returning to default is not a choice
    {"signal": "language", "value": ""},
    {"signal": "mood", "value": "happy"},
    {"signal": "style", "value": "analogy", "minutes": 12},
    {"signal": "activity", "value": "x" * 25},
])
def test_only_known_choices_are_accepted(identities, body):
    assert client_for(identities["student"]).post(f"{URL}/choices", body, format="json").status_code == 400
    assert not PreferenceSignal.objects.exists()


@pytest.mark.parametrize("body", [{}, {"locks": ["activity"]}, {"automatic": "maybe"}, {"automatic": True, "extra": 1}])
def test_settings_are_validated(identities, body):
    assert client_for(identities["student"]).put(URL, body, format="json").status_code == 400


def test_signals_are_own_only_exported_and_erased(identities):
    student = client_for(identities["student"])
    choose(student, "style", "analogy", 2)
    # Another account sees none of these counts.
    assert PreferenceSignal.objects.filter(account=identities["other"]).count() == 0
    exported = student.get("/api/v1/me/data").json()["personalization"]
    assert exported["signals"][0]["count"] == 2
    register_fake_erase_hook()
    assert student.delete("/api/v1/me/data", {"confirm": True}, format="json").status_code == 204
    assert not PreferenceSignal.objects.filter(account=identities["student"]).exists()
