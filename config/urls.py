from django.contrib import admin
from django.urls import include, path

urlpatterns = [
    path("admin/", admin.site.urls),
    path("api/v1/", include("apps.core.urls")),
    path("api/v1/", include("apps.accounts.urls")),
    path("api/v1/", include("apps.courses.urls")),
    path("api/v1/", include("apps.learning.urls")),
    path("api/v1/", include("apps.staff.urls")),
    path("api/v1/", include("apps.knowledge.urls")),
    path("api/v1/", include("apps.academics.urls")),
    path("api/v1/", include("apps.administration.urls")),
]
