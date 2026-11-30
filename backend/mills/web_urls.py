"""Routes HTML (MVT) pour le catalogue des huileries."""

from django.urls import path

from . import views

urlpatterns = [
    path("", views.mill_list, name="mill_list"),
    path("<int:pk>/", views.mill_detail, name="mill_detail"),
]
