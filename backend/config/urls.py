"""
URL configuration for config project.

Routes HTML (MVT) au niveau racine ; API REST sous /api/ ; admin sous /admin/.
"""
from django.conf import settings
from django.conf.urls.static import static
from django.contrib import admin
from django.urls import include, path
from core.schema import SchemaView

urlpatterns = [
    path('admin/', admin.site.urls),
    path("api/schema/", SchemaView.as_view()),
    path("api/huileries/", include("mills.urls")),
    path("api/auth/", include("accounts.urls")),
    path("api/gestion/", include("mills.management_urls")),
    path("api/predictions/", include("predictions.urls")),
    path("api/", include("bookings.urls")),
    # Couche présentation MVT (templates Django)
    path("huileries/", include("mills.web_urls")),
    path("reservations/", include("bookings.web_urls")),
    path("", include("accounts.web_urls")),
]

if settings.DEBUG:
    urlpatterns += static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)
