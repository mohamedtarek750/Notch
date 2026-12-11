from django.urls import path

from .api import (
    ConsentView,
    CsrfView,
    LoginView,
    LogoutView,
    MeView,
    MyDataView,
    OnboardingCompleteView,
    OnboardingView,
    PersonalizationChoiceView,
    PersonalizationResetView,
    PersonalizationView,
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
    path("me/personalization", PersonalizationView.as_view(), name="me-personalization"),
    path("me/personalization/choices", PersonalizationChoiceView.as_view(), name="me-personalization-choice"),
    path("me/personalization/reset", PersonalizationResetView.as_view(), name="me-personalization-reset"),
    path("consent", ConsentView.as_view(), name="consent"),
]
