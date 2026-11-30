from django.urls import path

from .api import PredictionStatusView, QualificationView


urlpatterns = [
    path("etat/", PredictionStatusView.as_view()),
    path("operations/<int:pk>/qualifier/", QualificationView.as_view()),
]
