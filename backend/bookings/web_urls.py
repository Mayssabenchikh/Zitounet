"""Routes HTML (MVT) pour les réservations."""

from django.urls import path

from . import views

urlpatterns = [
    path("", views.booking_list, name="booking_list"),
    path("<int:pk>/", views.booking_detail, name="booking_detail"),
]
