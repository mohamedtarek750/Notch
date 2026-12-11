from django.conf import settings
from django.contrib.auth import authenticate, login, logout
from django.db import transaction
from django.db.models import Q
from django.http import Http404
from django.middleware.csrf import get_token
from django.utils import timezone
from django.utils.decorators import method_decorator
from django.views.decorators.debug import sensitive_post_parameters, sensitive_variables
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.middleware import tenant_context
from apps.reference.models import RefCourseAccess, RefMembership

from .drf import AccountSessionAuthentication, exception_handler
from .models import ConsentRecord, Learner, Preference
from .onboarding import (
    MULTI_SELECT,
    SKIPPED,
    legacy_answer_draft,
    legacy_cleared_fields,
    legacy_preference_projection,
    merge_draft,
    validate_draft,
)
from .parsers import BoundedJSONParser
from .personalization import personalization_for, record_choice, reset, save_settings
from .serializers import (
    ConsentRequest,
    EmptyRequest,
    EraseRequest,
    LoginRequest,
    OnboardingCompleteRequest,
    OnboardingDraftRequest,
    PersonalizationRequest,
    PreferenceChoiceRequest,
    PreferencesRequest,
)
from .services import ROLES, accept_consent, erase_my_data, withdraw_consent
from .throttling import client_ip, login_attempt


class AccountAPIView(APIView):
    authentication_classes = [AccountSessionAuthentication]
    permission_classes = [IsAuthenticated]
    parser_classes = [BoundedJSONParser]

    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)
        if request.method not in {"GET", "HEAD", "OPTIONS"}:
            AccountSessionAuthentication().enforce_csrf(request)

    def get_exception_handler(self):
        return exception_handler


def preferences_for(account):
    row = Preference.objects.filter(account=account).first()
    if row is None:
        return {}
    return {key: getattr(row, key) for key in PreferencesRequest().fields if getattr(row, key) is not None}


def onboarding_for(account):
    row = Preference.objects.filter(account=account).first()
    saved = row.onboarding_draft if row else {}
    skipped = set(saved.get(SKIPPED, []))
    legacy = {key: value for key, value in legacy_answer_draft(row).items() if key not in skipped}
    return {"draft": {**legacy, **saved}, "completed": bool(row and row.onboarding_completed_at)}


def me_for(account, *, require_active_membership=False, privacy_role=None):
    from apps.administration.permissions import admin_profile

    linked_courses = set(Learner.objects.filter(account=account).values_list("course_id", flat=True))
    with tenant_context():
        member = RefMembership.objects.filter(user_id=account.ref_user_id).first()
        usable_member = member is not None and member.role in ROLES and member.active
        # Admin Portal access comes from staff status plus admin capabilities, never from a membership.
        admin = admin_profile(account)
        if require_active_membership and not usable_member and admin is None:
            raise Http404
        role = member.role if usable_member or (member is not None and member.role in ROLES and admin is None) else privacy_role
        if role not in ROLES:
            if admin is not None:
                role = "admin"
            elif not linked_courses:
                raise Http404
            else:
                role = "student"  # Historical learner ownership is a consent-only display role.
        visible = Q(course_id__in=linked_courses)
        if usable_member:
            visible |= Q(active=True)
        access = list(RefCourseAccess.objects.filter(user_id=account.ref_user_id).filter(visible).order_by("course_id"))
    # Detached proofs cannot be traced back to the account. Active consent wins
    # over historical withdrawals on a retained learner, regardless of row order.
    consents = {}
    for course_id, status in ConsentRecord.objects.filter(learner__account=account).values_list("course_id", "status"):
        if status == "active" or course_id not in consents:
            consents[course_id] = status
    courses = {row.course_id: {
        "course_id": row.course_id, "access_role": row.access_role,
        "can_review": usable_member and row.active and row.can_review,
        "can_publish": usable_member and row.active and row.can_publish,
        "consent": consents.get(row.course_id, "none"),
    } for row in access}
    for course_id in linked_courses - courses.keys():
        # Ownership proves past student participation, never a current grant.
        courses[course_id] = {"course_id": course_id, "access_role": "student",
                              "can_review": False, "can_publish": False,
                              "consent": consents.get(course_id, "none")}
    profile = {
        "id": str(account.pk), "role": role,
        "name": {"ar": account.display_name_ar, "en": account.display_name_en},
        "courses": [courses[key] for key in sorted(courses)],
        "preferences": preferences_for(account),
        "onboarding_completed": Preference.objects.filter(account=account, onboarding_completed_at__isnull=False).exists(),
        # The form version POST /consent accepts, so the student consent screen can send it.
        "consent_version": settings.CONSENT_VERSION,
    }
    if admin is not None:
        profile["admin"] = admin
    return profile


def validated(serializer_cls, request):
    serializer = serializer_cls(data=request.data)
    serializer.is_valid(raise_exception=True)
    return serializer.validated_data


class CsrfView(AccountAPIView):
    permission_classes = [AllowAny]

    def get(self, request):
        get_token(request)
        return Response(status=204)


@method_decorator(sensitive_post_parameters("password"), name="dispatch")
class LoginView(AccountAPIView):
    permission_classes = [AllowAny]

    @sensitive_variables()
    def post(self, request):
        data = validated(LoginRequest, request)
        email = data["email"].strip().casefold()
        ip = client_ip(request)
        with login_attempt(email, ip) as attempt:
            account = authenticate(request=request._request, university_email=email, password=data["password"])
            if account is not None:
                try:
                    profile = me_for(account, require_active_membership=True)
                except Http404:
                    account = None
            if account is None:
                # A normal response commits the durable failed outcome. Raising
                # an APIException would roll it back under ATOMIC_REQUESTS.
                return Response({"error": {"code": "invalid_credentials", "message": "Invalid email or password.", "details": {}}}, status=401)
            login(request._request, account)
            attempt.succeeded = True
            return Response(profile)


class LogoutView(AccountAPIView):
    def post(self, request):
        logout(request._request)
        return Response(status=204)


class MeView(AccountAPIView):
    def get(self, request):
        return Response(me_for(request.user))


class PreferencesView(AccountAPIView):
    def put(self, request):
        data = validated(PreferencesRequest, request)
        row, _ = Preference.objects.get_or_create(account=request.user)
        for key, value in data.items():
            setattr(row, key, value)
        row.save()
        return Response(preferences_for(request.user))


class OnboardingView(AccountAPIView):
    def _require_student(self, request):
        if me_for(request.user, require_active_membership=True).get("role") != "student":
            from rest_framework.exceptions import PermissionDenied
            raise PermissionDenied("Student onboarding is available to students only.")

    def get(self, request):
        self._require_student(request)
        return Response(onboarding_for(request.user))

    def put(self, request):
        self._require_student(request)
        data = validated(OnboardingDraftRequest, request)
        patch = validate_draft(data["draft"])
        with transaction.atomic():
            row, _ = Preference.objects.select_for_update().get_or_create(account=request.user)
            merged = validate_draft(merge_draft(row.onboarding_draft, patch))
            fields = ["onboarding_draft"]
            if row.onboarding_completed_at is not None:
                # Phase 6 settings: a completed questionnaire stays complete, and an answer the student
                # changes here replaces the directly compatible legacy value (history is untouched). An
                # answer reset to automatic clears that value.
                merged = validate_draft(merged, complete=True)
                changes = {key: None for key in legacy_cleared_fields(patch.get(SKIPPED, []))}
                changes.update(legacy_preference_projection(patch))
                for key, value in changes.items():
                    setattr(row, key, value)
                    fields.append(key)
            row.onboarding_draft = merged
            row.save(update_fields=fields)
        return Response(onboarding_for(request.user))


def require_student(user):
    if me_for(user, require_active_membership=True).get("role") != "student":
        from rest_framework.exceptions import PermissionDenied
        raise PermissionDenied("Personalization is available to students only.")


class PersonalizationView(AccountAPIView):
    """Phase 7: what NOTCH learned from the learner's explicit choices, and the learner's controls over it."""

    def get(self, request):
        require_student(request.user)
        return Response(personalization_for(request.user))

    def put(self, request):
        require_student(request.user)
        save_settings(request.user, validated(PersonalizationRequest, request))
        return Response(personalization_for(request.user))


class PersonalizationChoiceView(AccountAPIView):
    """Count one explicit lesson choice (D-LS1). Nothing is stored while automatic personalization is off."""

    def post(self, request):
        require_student(request.user)
        data = validated(PreferenceChoiceRequest, request)
        recorded = record_choice(request.user, data["signal"], data["value"])
        return Response({"recorded": recorded})


class PersonalizationResetView(AccountAPIView):
    def post(self, request):
        require_student(request.user)
        validated(EmptyRequest, request)
        reset(request.user)
        return Response(personalization_for(request.user))


class OnboardingCompleteView(AccountAPIView):
    def post(self, request):
        if me_for(request.user, require_active_membership=True).get("role") != "student":
            from rest_framework.exceptions import PermissionDenied
            raise PermissionDenied("Student onboarding is available to students only.")
        validated(OnboardingCompleteRequest, request)
        with transaction.atomic():
            row, _ = Preference.objects.select_for_update().get_or_create(account=request.user)
            # Every answer is optional (D-LS2); an emptied multi-select counts as skipped.
            empty = [key for key in MULTI_SELECT if row.onboarding_draft.get(key) == []]
            draft = {key: value for key, value in row.onboarding_draft.items() if key not in empty}
            clean = validate_draft(merge_draft(draft, {SKIPPED: empty}) if empty else draft, complete=True)
            row.onboarding_draft = clean
            if row.onboarding_completed_at is None:
                row.onboarding_completed_at = timezone.now()
            projection = legacy_preference_projection(clean)
            for key, value in projection.items():
                if getattr(row, key) is None:
                    setattr(row, key, value)
            row.save()
        return Response({"draft": row.onboarding_draft, "completed": True})


def _timestamp(value):
    return value.isoformat().replace("+00:00", "Z") if value else None


class MyDataView(AccountAPIView):
    def get(self, request):
        account = request.user
        preference = Preference.objects.filter(account=account).first()
        learners = list(Learner.objects.filter(account=account).order_by("course_id", "pk"))
        consents = ConsentRecord.objects.filter(learner__in=learners).order_by("consented_at", "pk")
        return Response({
            "account": {"university_email": account.university_email,
                        "display_name": {"ar": account.display_name_ar, "en": account.display_name_en}},
            "preferences": preferences_for(account),
            "onboarding": {"draft": preference.onboarding_draft if preference else {},
                           "completed_at": _timestamp(preference.onboarding_completed_at if preference else None)},
            "learners": [{"learner_id": str(row.pk), "course_id": row.course_id, "status": row.status} for row in learners],
            "consents": [{"course_id": row.course_id, "status": row.status, "form_version": row.form_version,
                          "consented_at": _timestamp(row.consented_at), "withdrawn_at": _timestamp(row.withdrawn_at)} for row in consents],
            "personalization": personalization_for(account),
            "event_counts": {}, "mastery": [],  # T-06 adds learning-table aggregates.
        })

    def delete(self, request):
        validated(EraseRequest, request)
        erase_my_data(request.user)
        return Response(status=204)


class ConsentView(AccountAPIView):
    def post(self, request):
        data = validated(ConsentRequest, request)
        privacy_role = me_for(request.user)["role"] if data["action"] == "withdraw" else None
        service = accept_consent if data["action"] == "accept" else withdraw_consent
        service(request.user, data["course_id"], data["form_version"])
        return Response(me_for(request.user, privacy_role=privacy_role))
