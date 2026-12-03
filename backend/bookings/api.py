from django.shortcuts import get_object_or_404
from rest_framework.response import Response

from core.serializers import InputSerializer
from core.views import PrivateAPIView, paginated, validated
from . import services
from .access import visible_bookings
from .models import OperationTrituration
from .notifications import marquer_notification_lue, notifications_utilisateur
from .serializers import (
    BookingCreateSerializer, BookingFilterSerializer, BookingReasonSerializer, BookingSerializer,
    CancelSerializer, FinishSerializer, HarvestReportCreateSerializer, HarvestReportSerializer,
    HistorySerializer, NotificationSerializer, OperationSerializer,
    RescheduleSerializer, IndicatorFilterSerializer, AlternativeSerializer,
    WaitlistCreateSerializer, WaitlistSerializer, ValidateProposalSerializer,
)
from .reports import assurer_conseil_ia, generer_rapport_recolte, marquer_rapport_lu, rapports_visibles
from .statistics import compteurs, indicateurs
from .alternatives import proposer_alternative
from .replan_proposals import valider_proposition_replanification
from .waitlist import annuler_liste_attente, listes_attente_visibles, rejoindre_liste_attente


def filtered_bookings(request):
    data = BookingFilterSerializer(data=request.query_params)
    data.is_valid(raise_exception=True)
    filters = data.validated_data
    bookings = visible_bookings(request.user)
    for name, field in [("statut", "statut"), ("huilerie_id", "ligne__huilerie_id"),
                        ("debut_apres", "debut_prevu__gte"), ("debut_avant", "debut_prevu__lt"),
                        ("fin_apres", "fin_prevue__gt")]:
        if name in filters:
            bookings = bookings.filter(**{field: filters[name]})
    # Liste : plus récent d'abord (créneau prévu). Le planning journalier repose sur le filtrage jour.
    return bookings.order_by("-debut_prevu", "-pk")


class BookingListView(PrivateAPIView):
    def get(self, request):
        return paginated(request, filtered_bookings(request), BookingSerializer)

    def post(self, request):
        booking = services.creer_reservation(agriculteur=request.user,
                                             **validated(BookingCreateSerializer, request))
        return Response(BookingSerializer(booking, context={"request": request}).data, status=201)


class BookingDetailView(PrivateAPIView):
    def get(self, request, pk):
        booking = get_object_or_404(visible_bookings(request.user), pk=pk)
        return Response(BookingSerializer(booking, context={"request": request}).data)


class BookingActionView(PrivateAPIView):
    def post(self, request, pk, action):
        get_object_or_404(visible_bookings(request.user), pk=pk)
        function, serializer = {
            "confirmer": (services.confirmer_reservation, InputSerializer),
            "refuser": (services.refuser_reservation, BookingReasonSerializer),
            "annuler": (services.annuler_reservation, CancelSerializer),
            "a-replanifier": (services.signaler_replanification, BookingReasonSerializer),
            "replanifier": (services.replanifier_reservation, RescheduleSerializer),
            "retard": (services.signaler_retard, CancelSerializer),
            "absent": (services.signaler_absence, CancelSerializer),
            "demarrer": (services.demarrer_trituration, InputSerializer),
            "terminer": (services.terminer_trituration, FinishSerializer),
        }[action]
        booking = function(reservation_id=pk, auteur=request.user, **validated(serializer, request))
        return Response(BookingSerializer(booking, context={"request": request}).data)


class HistoryView(PrivateAPIView):
    def get(self, request, pk):
        booking = get_object_or_404(visible_bookings(request.user), pk=pk)
        return paginated(request, booking.historique.order_by("-created_at", "-pk"), HistorySerializer)


class OperationListView(PrivateAPIView):
    def get(self, request):
        operations = OperationTrituration.objects.filter(reservation__in=filtered_bookings(request)).order_by("-pk")
        return paginated(request, operations, OperationSerializer)


class OperationDetailView(PrivateAPIView):
    def get(self, request, pk):
        operation = get_object_or_404(OperationTrituration.objects.filter(
            reservation__in=visible_bookings(request.user)), pk=pk)
        return Response(OperationSerializer(operation).data)


class HarvestReportListView(PrivateAPIView):
    def get(self, request):
        return paginated(request, rapports_visibles(request.user), HarvestReportSerializer)


class HarvestReportDetailView(PrivateAPIView):
    def get(self, request, pk):
        report = get_object_or_404(rapports_visibles(request.user), pk=pk)
        if request.user.role == "agriculteur" and report.lu_le is None:
            report = marquer_rapport_lu(utilisateur=request.user, rapport_id=report.pk)
        else:
            report = assurer_conseil_ia(report)
        return Response(HarvestReportSerializer(report).data)


class BookingHarvestReportView(PrivateAPIView):
    def post(self, request, pk):
        get_object_or_404(visible_bookings(request.user), pk=pk)
        report = generer_rapport_recolte(
            reservation_id=pk, auteur=request.user, **validated(HarvestReportCreateSerializer, request),
        )
        return Response(HarvestReportSerializer(report).data, status=201)


class NotificationListView(PrivateAPIView):
    def get(self, request):
        notifications = notifications_utilisateur(utilisateur=request.user)
        if request.query_params.get("non_lues") == "true":
            notifications = notifications.filter(lu_le__isnull=True)
        return paginated(request, notifications, NotificationSerializer)


class NotificationReadView(PrivateAPIView):
    def post(self, request, pk):
        validated(InputSerializer, request)
        notification = marquer_notification_lue(utilisateur=request.user, notification_id=pk)
        return Response(NotificationSerializer(notification).data)


class StatisticsView(PrivateAPIView):
    def get(self, request):
        return Response(compteurs(utilisateur=request.user, bookings=filtered_bookings(request)))


class IndicatorsView(PrivateAPIView):
    def get(self, request):
        data = IndicatorFilterSerializer(data=request.query_params)
        data.is_valid(raise_exception=True)
        return Response(indicateurs(utilisateur=request.user, **data.validated_data))


class AlternativeView(PrivateAPIView):
    def post(self, request, pk):
        get_object_or_404(visible_bookings(request.user), pk=pk)
        notice = proposer_alternative(auteur=request.user, reservation_id=pk, **validated(AlternativeSerializer, request))
        return Response(NotificationSerializer(notice).data)


class ValidateProposalView(PrivateAPIView):
    def post(self, request, pk):
        get_object_or_404(visible_bookings(request.user), pk=pk)
        booking = valider_proposition_replanification(
            auteur=request.user, reservation_id=pk, **validated(ValidateProposalSerializer, request),
        )
        return Response(BookingSerializer(booking, context={"request": request}).data)


class WaitlistListView(PrivateAPIView):
    def get(self, request):
        return paginated(request, listes_attente_visibles(request.user).order_by("created_at", "pk"), WaitlistSerializer)

    def post(self, request):
        entry = rejoindre_liste_attente(agriculteur=request.user, **validated(WaitlistCreateSerializer, request))
        return Response(WaitlistSerializer(entry).data, status=201)


class WaitlistCancelView(PrivateAPIView):
    def post(self, request, pk):
        entry = annuler_liste_attente(
            agriculteur=request.user, entree_id=pk, **validated(CancelSerializer, request),
        )
        return Response(WaitlistSerializer(entry).data)
