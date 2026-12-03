from django.urls import path

from .api import (
    BookingActionView, BookingDetailView, BookingHarvestReportView, BookingListView,
    HarvestReportDetailView, HarvestReportListView, HistoryView, NotificationListView,
    NotificationReadView, OperationDetailView, OperationListView, StatisticsView, IndicatorsView,
    AlternativeView, ValidateProposalView, WaitlistListView, WaitlistCancelView,
)

urlpatterns = [
    path("reservations/", BookingListView.as_view()),
    path("reservations/<int:pk>/", BookingDetailView.as_view()),
    path("reservations/<int:pk>/historique/", HistoryView.as_view()),
    path("reservations/<int:pk>/alternatives/", AlternativeView.as_view()),
    path("reservations/<int:pk>/valider-proposition/", ValidateProposalView.as_view()),
    path("reservations/<int:pk>/rapport-recolte/", BookingHarvestReportView.as_view()),
    *[path(f"reservations/<int:pk>/{action}/", BookingActionView.as_view(), {"action": action})
      for action in [
          "confirmer", "refuser", "annuler", "a-replanifier", "replanifier",
          "retard", "absent", "demarrer", "terminer",
      ]],
    path("rapports-recolte/", HarvestReportListView.as_view()),
    path("rapports-recolte/<int:pk>/", HarvestReportDetailView.as_view()),
    path("liste-attente/", WaitlistListView.as_view()),
    path("liste-attente/<int:pk>/annuler/", WaitlistCancelView.as_view()),
    path("operations/", OperationListView.as_view()),
    path("operations/<int:pk>/", OperationDetailView.as_view()),
    path("notifications/", NotificationListView.as_view()),
    path("notifications/<int:pk>/lire/", NotificationReadView.as_view()),
    path("statistiques/", StatisticsView.as_view()),
    path("indicateurs/", IndicatorsView.as_view()),
]
