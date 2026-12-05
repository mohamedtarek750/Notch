"""Admin Portal tables. Django owns and writes all of them (managed, additive migrations only).

Identity, membership, course access and advisor assignments stay in the reference tables
(users, memberships, course_access, advisor_assignments); these models only add what had
no home before: a person's institutional profile, academic terms and institution settings.
Administrative capabilities are ordinary Django permissions declared on InstitutionSettings
and granted through the three admin groups (migration 0002).
"""

import uuid

from django.db import models
from django.db.models import Q

from apps.accounts.models import Account

# Codename -> description. The API exposes them as "admin.<codename with dots>".
CAPABILITIES = {
    "users_view": "View students, instructors and advisors",
    "users_create": "Create accounts",
    "users_update": "Edit account profiles and reset passwords",
    "users_deactivate": "Activate and deactivate accounts",
    "courses_manage": "Manage faculties, majors, courses and academic terms",
    "enrollments_manage": "Manage student enrollments and instructor assignments",
    "advisors_assign": "Manage advisor assignments",
    "curriculum_manage": "Manage curricula and student curriculum assignments",
    "reports_view": "View reports and export administrative datasets",
    "audit_view": "View the administrative activity log",
    "settings_manage": "Manage institution settings",
    "permissions_manage": "Manage administrator accounts and their groups",
}

GROUPS = {
    "Super Admin": tuple(CAPABILITIES),
    "Academic Admin": (
        "users_view", "courses_manage", "enrollments_manage", "advisors_assign",
        "curriculum_manage", "reports_view", "audit_view",
    ),
    "User Management Admin": (
        "users_view", "users_create", "users_update", "users_deactivate", "reports_view",
    ),
}


class InstitutionSettings(models.Model):
    """One row per tenant. Every field here changes portal behavior; nothing is decorative."""

    tenant_id = models.TextField(primary_key=True)
    name_en = models.CharField(max_length=160, blank=True)
    name_ar = models.CharField(max_length=160, blank=True)
    # The language the Admin Portal opens in when the administrator has not chosen one.
    default_language = models.CharField(max_length=2, default="en", choices=[("en", "en"), ("ar", "ar")])
    # Default "open enrollment" flag for courses created in the Admin Portal (students may self-enroll).
    default_open_enrollment = models.BooleanField(default=False)
    updated_at = models.DateTimeField(auto_now=True)
    updated_by = models.ForeignKey(Account, null=True, blank=True, on_delete=models.PROTECT, related_name="+")

    class Meta:
        db_table = "nb_institution_settings"
        default_permissions = ()
        permissions = list(CAPABILITIES.items())


# Undergraduate study years. Students are in year 1 to 4.
MAX_ACADEMIC_YEAR = 4


class AcademicProfile(models.Model):
    """Institutional details of a person that the reference schema has no columns for."""

    account = models.OneToOneField(Account, primary_key=True, on_delete=models.CASCADE, related_name="academic_profile")
    tenant_id = models.TextField()
    institution_id = models.CharField(max_length=40, blank=True)
    faculty_id = models.CharField(max_length=160, blank=True)
    major_id = models.CharField(max_length=160, blank=True)
    academic_year = models.PositiveSmallIntegerField(null=True, blank=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "nb_academic_profile"
        constraints = [
            models.UniqueConstraint(fields=["tenant_id", "institution_id"], condition=~Q(institution_id=""),
                                    name="nb_academic_profile_institution_id"),
            models.CheckConstraint(condition=Q(academic_year__isnull=True) | Q(academic_year__gte=1, academic_year__lte=MAX_ACADEMIC_YEAR),
                                   name="nb_academic_profile_year_1_4"),
        ]


TERM_STATUSES = ("upcoming", "active", "completed", "archived")
# Calendar order inside one year: a year's Spring comes before its Summer, then its Fall.
SEMESTERS = ("spring", "summer", "fall")
TERM_YEAR_MIN, TERM_YEAR_MAX = 2000, 2100


class AcademicTerm(models.Model):
    """One semester of one year (for example Fall 2026). `code`, the names and `academic_year` are
    derived from `semester` and `year` by the service, so a term has a single identity."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    tenant_id = models.TextField()
    semester = models.CharField(max_length=6, choices=[(s, s) for s in SEMESTERS])
    year = models.PositiveSmallIntegerField()
    code = models.SlugField(max_length=40)
    name_en = models.CharField(max_length=80)
    name_ar = models.CharField(max_length=80)
    academic_year = models.CharField(max_length=9)
    starts_on = models.DateField()
    ends_on = models.DateField()
    registration_opens_on = models.DateField(null=True, blank=True)
    registration_closes_on = models.DateField(null=True, blank=True)
    status = models.CharField(max_length=10, default="upcoming", choices=[(s, s) for s in TERM_STATUSES])
    enrollment_open = models.BooleanField(default=False)
    is_current = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "nb_academic_term"
        ordering = ["-starts_on", "code"]
        constraints = [
            models.UniqueConstraint(fields=["tenant_id", "code"], name="nb_academic_term_code"),
            models.UniqueConstraint(fields=["tenant_id"], condition=Q(is_current=True), name="nb_academic_term_one_current"),
            models.CheckConstraint(condition=Q(ends_on__gt=models.F("starts_on")), name="nb_academic_term_dates"),
            models.CheckConstraint(condition=Q(status__in=TERM_STATUSES), name="nb_academic_term_status"),
            models.UniqueConstraint(fields=["tenant_id", "year", "semester"], name="nb_academic_term_semester_year"),
            models.CheckConstraint(condition=Q(semester__in=SEMESTERS), name="nb_academic_term_semester"),
            models.CheckConstraint(condition=Q(year__gte=TERM_YEAR_MIN, year__lte=TERM_YEAR_MAX), name="nb_academic_term_year"),
        ]


class CourseTerm(models.Model):
    """The academic term a catalog course belongs to.

    Courses are JSON records in the reference `records` table, which Django does not own, so the
    required relationship lives here: one row per course, with a non-null foreign key to the term.
    Every course writer (Admin Portal, instructor catalog, study map, reference import) creates the
    row in the same transaction as the course. A term with courses cannot be deleted (PROTECT).
    """

    tenant_id = models.TextField()
    course_id = models.CharField(max_length=160)
    term = models.ForeignKey(AcademicTerm, on_delete=models.PROTECT, related_name="courses")
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "nb_course_term"
        constraints = [models.UniqueConstraint(fields=["tenant_id", "course_id"], name="nb_course_term_course")]
