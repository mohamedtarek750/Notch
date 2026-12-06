from django.urls import path

from .api import (
    ConsentView,
    CsrfView,
    LoginView,
    LogoutView,
    MeView,
    MyDataView,
    OnboardingView,
    OnboardingCompleteView,
    PreferencesView,
)

urlpatterns = [
    path("auth/csrf", CsrfView.as_view(), name="auth-csrf"),
    path("auth/login", LoginView.as_view(), name="auth-login"),
    path("auth/logout", LogoutView.as_view(), name="auth-logout"),
    path("me", MeView.as_view(), name="me"),
    path("me/preferences", PreferencesView.as_view(), name="me-preferences"),
    path("me/onboarding", OnboardingView.as_view(), name="me-onboarding"),
    path("me/onboarding/complete", OnboardingCompleteView.as_view(), name="me-onboarding-complete"),
    path("me/data", MyDataView.as_view(), name="me-data"),
    path("consent", ConsentView.as_view(), name="consent"),
]
