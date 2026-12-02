from django.urls import path

from .management_api import (
    AgentAccountView, AgentDeactivateView, AgentDetailView, ArchiveMillView, AssignableAgentListView,
    IncidentActionView, IncidentDetailView, IncidentListView, LineDetailView, LineListView, ManagedMillDetailView,
    ManagedMillListView, MemberListView, MemberRemoveView, MillPhotoView, OpeningDetailView, OpeningListView,
    TransferView,
)

urlpatterns = [
    path("agents/", AgentAccountView.as_view()),
    path("agents/<int:pk>/", AgentDetailView.as_view()),
    path("agents/<int:pk>/desactiver/", AgentDeactivateView.as_view()),
    path("huileries/", ManagedMillListView.as_view()),
    path("huileries/<int:pk>/", ManagedMillDetailView.as_view()),
    path("huileries/<int:pk>/archiver/", ArchiveMillView.as_view()),
    path("huileries/<int:pk>/photo/", MillPhotoView.as_view()),
    path("huileries/<int:pk>/transferer/", TransferView.as_view()),
    path("huileries/<int:pk>/lignes/", LineListView.as_view()),
    path("huileries/<int:pk>/horaires/", OpeningListView.as_view()),
    path("huileries/<int:pk>/agents-disponibles/", AssignableAgentListView.as_view()),
    path("huileries/<int:pk>/membres/", MemberListView.as_view()),
    path("huileries/<int:pk>/membres/<int:user_id>/retirer/", MemberRemoveView.as_view()),
    path("lignes/<int:pk>/", LineDetailView.as_view()),
    path("lignes/<int:pk>/incidents/", IncidentListView.as_view()),
    path("horaires/<int:pk>/", OpeningDetailView.as_view()),
    path("incidents/<int:pk>/", IncidentDetailView.as_view()),
    *[path(f"incidents/<int:pk>/{action}/", IncidentActionView.as_view(), {"action": action})
      for action in ["prolonger", "resoudre", "annuler"]],
]
