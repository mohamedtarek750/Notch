"""Admin Portal authorization. Every admin endpoint names one capability; the backend checks it.

An administrator is an active staff account that holds at least one admin capability (a superuser
holds all). Academic roles (student, instructor, advisor memberships) never grant any of them, and
non-administrators get the same generic 404 as an unknown resource. An administrator without the
view's capability gets 403 forbidden.
"""

from django.db import models
from django.http import Http404
from rest_framework.exceptions import PermissionDenied
from rest_framework.permissions import BasePermission

from .models import CAPABILITIES

APP = "administration"


def capability_name(codename: str) -> str:
    return "admin." + codename.replace("_", ".")


def granted_capabilities(account) -> list[str]:
    """What the account's groups and flags grant, whether or not the account is currently active."""
    if not account.is_staff:
        return []
    if account.is_superuser:
        return list(CAPABILITIES)
    held = {f"{p.content_type.app_label}.{p.codename}" for p in _permissions(account)}
    return [code for code in CAPABILITIES if f"{APP}.{code}" in held]


def _permissions(account):
    from django.contrib.auth.models import Permission

    return Permission.objects.filter(
        models.Q(group__user=account) | models.Q(user=account), content_type__app_label=APP,
    ).select_related("content_type").distinct()


def capabilities_of(account) -> list[str]:
    """Codenames the account may use now, in declaration order; empty for non-administrators."""
    if not (account and account.is_authenticated and account.is_active and account.is_staff):
        return []
    return granted_capabilities(account)


def is_admin(account) -> bool:
    return bool(capabilities_of(account))


def has_capability(account, codename: str) -> bool:
    return codename in capabilities_of(account)


def admin_profile(account) -> dict | None:
    """The `admin` block of GET /me; None for accounts without Admin Portal access."""
    held = capabilities_of(account)
    if not held:
        return None
    return {"capabilities": [capability_name(c) for c in held], "is_superuser": bool(account.is_superuser)}


class AdminCapability(BasePermission):
    """Views set `capability` (all methods) or `capabilities` ({"GET": ..., "POST": ...})."""

    def has_permission(self, request, view):
        account = request.user
        if not is_admin(account):
            raise Http404
        per_method = getattr(view, "capabilities", None) or {}
        needed = per_method.get(request.method) or getattr(view, "capability", None)
        if needed is None and request.method == "HEAD":
            needed = per_method.get("GET")
        if needed is None:
            raise Http404
        if not has_capability(account, needed):
            # Administrators learn that the action exists but is not theirs; everyone else got 404 above.
            raise PermissionDenied("Your administrator account does not have this permission.", code="forbidden")
        return True


class IsAdministrator(BasePermission):
    """Any administrator, for endpoints about the administrator's own account."""

    def has_permission(self, request, view):
        if not is_admin(request.user):
            raise Http404
        return True
