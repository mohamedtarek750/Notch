"""Local-only T-09a browser-test provisioning; never loads .env or contacts Neon."""

import json
import os
from pathlib import Path
import secrets
import sys
from unittest.mock import patch


ROOT = Path(__file__).resolve().parents[4]
FRONTEND = ROOT / "Notch-Demo" / "frontend"
CREDENTIALS = FRONTEND / "test-results" / "credentials-t09a.json"


def configure():
    sys.path.insert(0, str(ROOT))
    os.environ["DJANGO_SETTINGS_MODULE"] = "config.settings.dev"
    os.environ["POSTGRES_DB"] = "notch_t09a"
    os.environ["POSTGRES_HOST"] = "127.0.0.1"
    os.environ["POSTGRES_PORT"] = "5440"
    import django

    django.setup()
    from django.conf import settings
    from django.db import connection

    assert settings.DATABASES["default"]["NAME"] == "notch_t09a"
    assert settings.DATABASES["default"]["HOST"] == "127.0.0.1"
    assert connection.pg_version // 10000 == 18
    # The external Next rewrite keeps the browser Origin while proxying to 8010.
    # Trust only this local test origin; CSRF validation remains fully enabled.
    settings.CSRF_TRUSTED_ORIGINS = ["http://127.0.0.1:3019"]


def provision():
    from django.conf import settings
    from django.core.management import call_command

    from apps.accounts.models import Account
    from apps.core.middleware import tenant_context
    from apps.reference.models import RefAdvisorAssignment, RefCourseAccess, RefUser
    from apps.reference.records import RecordRepository
    from apps.reference.schemas import to_json

    call_command("import_reference_course", "CET351")
    if CREDENTIALS.exists():
        credentials = json.loads(CREDENTIALS.read_text())
    else:
        credentials = {
            name: {"email": f"t09a-{name}@example.test", "password": secrets.token_urlsafe(30)}
            for name in ("student", "staff", "advisor")
        }
    # A new learner per run avoids exhausting the one approved question family
    # without deleting append-only events or changing the selection algorithm.
    reference_id = "t09a-student-" + secrets.token_hex(6)
    credentials["student"] = {"email": f"{reference_id}@example.test", "password": secrets.token_urlsafe(30), "ref_user_id": reference_id}
    for name in ("staff", "advisor"):
        credentials[name]["ref_user_id"] = f"t09a-{name}"
    CREDENTIALS.parent.mkdir(parents=True, exist_ok=True)
    CREDENTIALS.write_text(json.dumps(credentials))
    CREDENTIALS.chmod(0o600)

    for name, role in (("student", "student"), ("staff", "instructor"), ("advisor", "advisor")):
        reference_id = credentials[name]["ref_user_id"]
        with tenant_context():
            RefUser.objects.get_or_create(
                tenant_id=settings.NOTCH_TENANT_ID, id=reference_id,
                defaults={"name": {"en": "Integration test", "ar": "اختبار التكامل"}},
            )
        if not Account.objects.filter(ref_user_id=reference_id).exists():
            # Execute the real create_account command, supplying its hidden prompts
            # from an ignored local credential file rather than command arguments.
            with patch("apps.accounts.management.commands.create_account.getpass", return_value=credentials[name]["password"]):
                call_command("create_account", email=credentials[name]["email"], role=role,
                             ref_user_id=reference_id, course=[] if name == "student" else ["CET351"])
        if name == "staff":
            Account.objects.filter(ref_user_id=reference_id).update(is_staff=True)

    with tenant_context():
        tenant = settings.NOTCH_TENANT_ID
        RefCourseAccess.objects.filter(user_id="t09a-staff", course_id="CET351").update(can_review=True, can_publish=True)
        RefAdvisorAssignment.objects.get_or_create(tenant_id=tenant, advisor_id="t09a-advisor", student_id=credentials["student"]["ref_user_id"])
        repo = RecordRepository()
        course = repo.get_course("CET351")
        course_data = to_json(course.data)
        repo.update_course("CET351", {**course_data, "openEnrollment": True})
        objective = repo.list_objectives("CET351")[0]
        concept_id = objective.data.conceptId or objective.data.objectiveId
        if not repo.get_item("CET351", "t09a:choice"):
            # Valid, approved test-only content on the imported real course. The
            # importer intentionally skips incomplete reference question seeds.
            repo.create_graph_release("CET351", "t09a:release", {
                "graph": {"concepts": [{"id": concept_id, "label": to_json(objective.data.title), "evidenceIds": []}], "edges": []},
                "publishedAt": "2026-11-30T00:00:00Z",
            })
            repo.create_item("CET351", "t09a:choice", {
                "kind": "choice", "difficulty": "easy",
                "stem": {"en": "Which learning method uses labelled examples?", "ar": "أي أسلوب تعلم يستخدم أمثلة مصنفة؟"},
                "options": [
                    {"id": "a", "label": {"en": "Supervised learning", "ar": "التعلم الخاضع للإشراف"}},
                    {"id": "b", "label": {"en": "Unsupervised learning", "ar": "التعلم غير الخاضع للإشراف"}},
                ],
                "key": "a", "objectiveId": objective.data.objectiveId, "conceptId": concept_id,
                "familyId": "t09a:family", "approved": True,
                "feedback": {"en": "Supervised learning uses labelled examples.", "ar": "يستخدم التعلم الخاضع للإشراف أمثلة مصنفة."},
                "rubric": {"en": "Select the method trained with labels.", "ar": "اختر الأسلوب الذي يتدرب باستخدام التصنيفات."},
                "evidenceIds": ["t09a:test-evidence"],
                "hints": [{"en": "Think about the role of target labels.", "ar": "فكر في دور تصنيفات النتائج."}],
            })
    print("Provisioned local student, staff instructor, and advisor; credentials kept private.")


def verify():
    from apps.learning.models import InteractionEvent

    events = InteractionEvent.objects.all()
    assert events.exists(), "No real learning events were written"
    forbidden = {"answer", "answertext", "explanation", "elapsedms", "duration", "durationms", "email", "name"}
    def check_keys(value):
        if isinstance(value, dict):
            assert not {key.replace("_", "").casefold() for key in value} & forbidden
            for child in value.values():
                check_keys(child)
        elif isinstance(value, list):
            for child in value:
                check_keys(child)

    for event in events:
        check_keys(event.payload)
    print(f"Verified {events.count()} real learning events; no learner text or durations in payloads.")


if __name__ == "__main__":
    configure()
    command = sys.argv[1]
    if command == "provision":
        provision()
    elif command == "verify":
        verify()
    elif command == "serve":
        from django.core.management import call_command

        call_command("runserver", "127.0.0.1:8010", use_reloader=False)
    else:
        raise SystemExit("Use provision, serve, or verify")
