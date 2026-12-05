"""The three Admin Portal groups and their capabilities. Additive and idempotent; reversing removes only the groups."""

from django.db import migrations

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
    "Academic Admin": ("users_view", "courses_manage", "enrollments_manage", "advisors_assign",
                       "curriculum_manage", "reports_view", "audit_view"),
    "User Management Admin": ("users_view", "users_create", "users_update", "users_deactivate", "reports_view"),
}


def create_groups(apps, schema_editor):
    ContentType = apps.get_model("contenttypes", "ContentType")
    Permission = apps.get_model("auth", "Permission")
    Group = apps.get_model("auth", "Group")
    content_type, _ = ContentType.objects.get_or_create(app_label="administration", model="institutionsettings")
    perms = {}
    for code, label in CAPABILITIES.items():
        perms[code], _ = Permission.objects.get_or_create(content_type=content_type, codename=code, defaults={"name": label})
    for name, codes in GROUPS.items():
        group, _ = Group.objects.get_or_create(name=name)
        group.permissions.set([perms[c] for c in codes])


def remove_groups(apps, schema_editor):
    apps.get_model("auth", "Group").objects.filter(name__in=GROUPS).delete()


class Migration(migrations.Migration):
    dependencies = [
        ("administration", "0001_initial"),
        ("auth", "0012_alter_user_first_name_max_length"),
        ("contenttypes", "0002_remove_content_type_name"),
    ]

    operations = [migrations.RunPython(create_groups, remove_groups)]
