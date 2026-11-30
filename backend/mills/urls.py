from django.urls import path

from .api import (
    HuilerieAvailabilityView, HuilerieDetailView, HuilerieListView,
    HuilerieLocationView, HuileriesProchesView, HuilerieRecommendationsView, HuilerieCalendarView,
)


urlpatterns = [
    path("", HuilerieListView.as_view(), name="huilerie-list"),
    path("proches/", HuileriesProchesView.as_view(), name="huilerie-nearby"),
    path("recommandations/", HuilerieRecommendationsView.as_view(), name="huilerie-recommendations"),
    path("<int:pk>/", HuilerieDetailView.as_view(), name="huilerie-detail"),
    path("<int:pk>/localisation/", HuilerieLocationView.as_view(), name="huilerie-location"),
    path("<int:pk>/disponibilite/", HuilerieAvailabilityView.as_view(), name="huilerie-availability"),
    path("<int:pk>/creneaux/", HuilerieCalendarView.as_view(), name="huilerie-calendar"),
]
