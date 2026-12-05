from django.contrib import admin
from django.contrib.admin.utils import unquote
from django.contrib.auth.admin import UserAdmin
from django.core.exceptions import PermissionDenied

from .admin_auth import install_admin_login_throttle
from .forms import AccountChangeForm, AccountCreationForm
from .models import Account, AuditEvent


@admin.register(Account)
class AccountAdmin(UserAdmin):
    form = AccountChangeForm
    add_form = AccountCreationForm
    ordering = ["university_email"]
    list_display = ["id", "university_email", "ref_user_id", "is_active", "is_staff"]
    search_fields = ["university_email", "ref_user_id"]
    fieldsets = [
        (None, {"fields": ["university_email", "ref_user_id", "password"]}),
        ("Display", {"fields": ["display_name_ar", "display_name_en"]}),
        ("Permissions", {"fields": ["is_active", "is_staff", "is_superuser", "groups", "user_permissions"]}),
    ]
    add_fieldsets = [(None, {"fields": ["university_email", "ref_user_id", "role", "courses", "password1", "password2"]})]

    def has_change_permission(self, request, obj=None):
        if obj is not None and not request.user.is_superuser and (
            obj.is_superuser or (obj.is_staff and obj.pk != request.user.pk)
        ):
            return False
        return super().has_change_permission(request, obj)

    def has_delete_permission(self, request, obj=None):
        if obj is not None and obj.is_superuser:
            return False
        if obj is not None and obj.is_staff and obj.pk != request.user.pk and not request.user.is_superuser:
            return False
        return super().has_delete_permission(request, obj)

    def user_change_password(self, request, id, form_url=""):
        target = self.get_object(request, unquote(id))
        if target is not None and not self.has_change_permission(request, target):
            raise PermissionDenied
        return super().user_change_password(request, id, form_url)

    def get_readonly_fields(self, request, obj=None):
        fields = ["ref_user_id"] if obj else []
        if not request.user.is_superuser:
            fields += ["is_staff", "is_superuser", "groups", "user_permissions"]
        return fields

    def save_model(self, request, obj, form, change):
        if not change:
            provisioned = form.save(commit=True, actor=request.user)
            obj.__dict__.update(provisioned.__dict__)
        else:
            super().save_model(request, obj, form, change)


@admin.register(AuditEvent)
class AuditEventAdmin(admin.ModelAdmin):
    list_display = ["id", "actor", "action", "entity", "entity_id", "occurred_at"]

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False


install_admin_login_throttle(admin.site)
