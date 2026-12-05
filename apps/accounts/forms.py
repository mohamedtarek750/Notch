from django import forms
from django.contrib.auth.forms import ReadOnlyPasswordHashField
from django.contrib.auth.password_validation import validate_password

from apps.core.middleware import tenant_context
from apps.reference.models import RefUser
from apps.reference.records import RecordRepository

from .models import Account
from .services import ROLES, provision_account, validate_reference_roles


class AccountCreationForm(forms.ModelForm):
    role = forms.ChoiceField(choices=[(role, role) for role in sorted(ROLES)])
    courses = forms.MultipleChoiceField(required=False)
    password1 = forms.CharField(widget=forms.PasswordInput)
    password2 = forms.CharField(widget=forms.PasswordInput)

    class Meta:
        model = Account
        fields = ["university_email", "ref_user_id"]

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        with tenant_context():
            self.fields["courses"].choices = [(course.course_id, course.course_id)
                                              for course in RecordRepository().list_courses()]

    def clean(self):
        data = super().clean()
        if data.get("password1") != data.get("password2"):
            self.add_error("password2", "Passwords do not match.")
        self.instance.university_email = data.get("university_email", "").strip().casefold()
        if data.get("password1"):
            validate_password(data["password1"], self.instance)
        with tenant_context():
            if not RefUser.objects.filter(id=data.get("ref_user_id")).exists():
                self.add_error("ref_user_id", "Unknown reference user.")
            elif data.get("role") in ROLES:
                try:
                    validate_reference_roles(data["ref_user_id"], data["role"], data.get("courses", []))
                except forms.ValidationError as exc:
                    self.add_error(None, exc)
        return data

    def save(self, commit=True, *, actor=None):
        if commit:
            return provision_account(
                email=self.cleaned_data["university_email"], role=self.cleaned_data["role"],
                ref_user_id=self.cleaned_data["ref_user_id"], password=self.cleaned_data["password1"],
                courses=self.cleaned_data["courses"],
                actor=actor,
            )
        account = super().save(commit=False)
        account.set_password(self.cleaned_data["password1"])
        return account


class AccountChangeForm(forms.ModelForm):
    password = ReadOnlyPasswordHashField()

    class Meta:
        model = Account
        fields = ["university_email", "password", "display_name_ar", "display_name_en", "is_active", "is_staff", "is_superuser"]
