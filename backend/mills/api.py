from django.shortcuts import get_object_or_404
from rest_framework.pagination import PageNumberPagination
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from bookings.services import verifier_disponibilite_ligne
from .geography import definir_localisation, rechercher_huileries
from .models import Huilerie, TypeOlive
from .harvest import estimer_recolte
from .gemini import enrichir_recommandations
from .olive_types import creer_type_olive
from .recommendations import RecommendationService
from .calendar import rechercher_creneaux
from .serializers import (
    AvailabilityRequestSerializer, GPSRequestSerializer, HarvestEstimateSerializer,
    HuilerieCarteSerializer, MillFilterSerializer, NearbyRequestSerializer,
    RecommendationRequestSerializer, CalendarRequestSerializer, TypeOliveCreateSerializer,
    TypeOliveSerializer,
)
from core.views import validated


class PublicReadView(APIView):
    permission_classes = [AllowAny]
    # Les POST publics ci-dessous effectuent des recherches, pas des mutations utilisateur.
    authentication_classes = []


def _page(request, queryset):
    pagination = PageNumberPagination()
    result = pagination.paginate_queryset(queryset, request)
    return pagination.get_paginated_response(HuilerieCarteSerializer(result, many=True).data)


class HuilerieListView(PublicReadView):
    def get(self, request):
        filters = MillFilterSerializer(data=request.query_params)
        filters.is_valid(raise_exception=True)
        return _page(request, rechercher_huileries(**filters.validated_data))


class HuileriesProchesView(PublicReadView):
    def post(self, request):
        # La position de recherche reste dans le corps, hors des URL de pagination.
        filters = NearbyRequestSerializer(data=request.data)
        filters.is_valid(raise_exception=True)
        response = _page(request, rechercher_huileries(**filters.validated_data))
        response["Cache-Control"] = "no-store"
        return response


class HuilerieRecommendationsView(PublicReadView):
    def post(self, request):
        data = RecommendationRequestSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        values = data.validated_data
        contexte = values.pop("contexte", "saturation")
        result = RecommendationService.recommander(**values)
        result.update(enrichir_recommandations(
            result["recommandations"],
            quantite_kg=values["quantite_kg"],
            debut_prevu=values["debut_prevu"],
            contexte=contexte,
        ))
        for item in result["recommandations"]:
            item["huilerie"] = HuilerieCarteSerializer(item["huilerie"]).data
        response = Response(result)
        response["Cache-Control"] = "no-store"
        return response


class HuilerieDetailView(PublicReadView):
    def get(self, request, pk):
        mill = get_object_or_404(rechercher_huileries(), pk=pk)
        return Response(HuilerieCarteSerializer(mill).data)


class HuilerieLocationView(APIView):
    permission_classes = [IsAuthenticated]

    def patch(self, request, pk):
        data = GPSRequestSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        mill = definir_localisation(auteur=request.user, huilerie_id=pk, **data.validated_data)
        return Response({"id": mill.pk, "longitude": mill.position.x, "latitude": mill.position.y})


class HuilerieAvailabilityView(PublicReadView):
    def post(self, request, pk):
        mill = get_object_or_404(Huilerie.objects.filter(statut="active"), pk=pk)
        data = AvailabilityRequestSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        lines = []
        for line in mill.lignes.filter(active=True).order_by("pk"):
            result = verifier_disponibilite_ligne(ligne_id=line.pk, **data.validated_data)
            minutes = None
            if result["disponible"]:
                minutes = int((result["fin_prevue"] - result["debut_prevu"]).total_seconds() / 60)
            lines.append({"ligne_id": line.pk, "nom": line.nom, **result, "duree_minutes": minutes})
        return Response({"huilerie_id": mill.pk, "disponible": any(line["disponible"] for line in lines),
                         "lignes": lines})


class HuilerieCalendarView(PublicReadView):
    def post(self, request, pk):
        mill = get_object_or_404(Huilerie.objects.filter(statut="active"), pk=pk)
        data = CalendarRequestSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        response = Response(rechercher_creneaux(huilerie=mill, **data.validated_data))
        response["Cache-Control"] = "no-store"
        return response


class TypeOliveListView(APIView):
    """GET public (catalogue) ; POST réservé aux agriculteurs authentifiés."""

    def get_permissions(self):
        if self.request.method == "POST":
            return [IsAuthenticated()]
        return [AllowAny()]

    def get_authenticators(self):
        if self.request.method == "POST":
            return super().get_authenticators()
        return []

    def get(self, request):
        varieties = TypeOlive.objects.filter(actif=True).order_by("ordre", "nom_fr", "pk")
        return Response(TypeOliveSerializer(varieties, many=True, context={"request": request}).data)

    def post(self, request):
        variety = creer_type_olive(auteur=request.user, **validated(TypeOliveCreateSerializer, request))
        return Response(
            TypeOliveSerializer(variety, context={"request": request}).data,
            status=201,
        )


class HuilerieHarvestEstimateView(PublicReadView):
    def post(self, request, pk):
        data = validated(HarvestEstimateSerializer, request)
        return Response(estimer_recolte(huilerie_id=pk, **data))
