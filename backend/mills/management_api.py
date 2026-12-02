from django.contrib.auth import get_user_model
from django.shortcuts import get_object_or_404
from django.utils.translation import gettext as _
from rest_framework.response import Response

from accounts.permissions import can_manage_members, is_admin
from core.serializers import InputSerializer
from core.validation import error
from core.views import PrivateAPIView, paginated, validated
from . import services
from .access import operational_mills
from .management_serializers import (
    AssignableAgentSerializer, CreateMillAgentSerializer, CreatedAgentSerializer, ExtendSerializer,
    IncidentInputSerializer, IncidentSerializer, LineCreateSerializer, LineInputSerializer, LineSerializer,
    ManagedMillSerializer, MemberInputSerializer, MemberSerializer, MillCreateSerializer, MillPatchSerializer,
    OpeningInputSerializer, OpeningPatchSerializer, OpeningSerializer, OwnerInputSerializer, ReasonSerializer,
    ResolutionSerializer, UpdateMillAgentSerializer,
)
from .models import HuilerieMembre, Indisponibilite, LigneTrituration, PlageOuverture


def mill_for(user, pk):
    return get_object_or_404(operational_mills(user), pk=pk)


class ManagedMillListView(PrivateAPIView):
    def get(self, request):
        return paginated(request, operational_mills(request.user).order_by("pk"), ManagedMillSerializer)

    def post(self, request):
        mill = services.creer_huilerie(auteur=request.user, **validated(MillCreateSerializer, request))
        return Response(ManagedMillSerializer(mill, context={"request": request}).data, status=201)


class ManagedMillDetailView(PrivateAPIView):
    def get(self, request, pk):
        return Response(ManagedMillSerializer(mill_for(request.user, pk), context={"request": request}).data)

    def patch(self, request, pk):
        mill_for(request.user, pk)
        mill = services.modifier_huilerie(auteur=request.user, huilerie_id=pk,
                                         **validated(MillPatchSerializer, request, partial=True))
        return Response(ManagedMillSerializer(mill, context={"request": request}).data)


class TransferView(PrivateAPIView):
    def post(self, request, pk):
        mill_for(request.user, pk)
        mill = services.transferer_huilerie(auteur=request.user, huilerie_id=pk,
                                           **validated(OwnerInputSerializer, request))
        return Response(ManagedMillSerializer(mill, context={"request": request}).data)


class ArchiveMillView(PrivateAPIView):
    def post(self, request, pk):
        mill_for(request.user, pk)
        validated(InputSerializer, request)
        mill = services.archiver_huilerie(auteur=request.user, huilerie_id=pk)
        return Response(ManagedMillSerializer(mill, context={"request": request}).data)


class MillPhotoView(PrivateAPIView):
    http_method_names = ["post", "options"]

    def post(self, request, pk):
        mill_for(request.user, pk)
        mill = services.mettre_a_jour_photo_huilerie(
            auteur=request.user, huilerie_id=pk, photo=request.FILES.get("photo"),
        )
        return Response(ManagedMillSerializer(mill, context={"request": request}).data)


class LineListView(PrivateAPIView):
    def get(self, request, pk):
        mill = mill_for(request.user, pk)
        return paginated(request, mill.lignes.order_by("pk"), LineSerializer)

    def post(self, request, pk):
        mill_for(request.user, pk)
        line = services.creer_ligne(auteur=request.user, huilerie_id=pk, **validated(LineCreateSerializer, request))
        return Response(LineSerializer(line).data, status=201)


class LineDetailView(PrivateAPIView):
    def get_object(self, user, pk):
        return get_object_or_404(LigneTrituration.objects.filter(huilerie__in=operational_mills(user)), pk=pk)

    def get(self, request, pk):
        return Response(LineSerializer(self.get_object(request.user, pk)).data)

    def patch(self, request, pk):
        self.get_object(request.user, pk)
        line = services.modifier_ligne(auteur=request.user, ligne_id=pk,
                                      **validated(LineInputSerializer, request, partial=True))
        return Response(LineSerializer(line).data)


class OpeningListView(PrivateAPIView):
    def get(self, request, pk):
        mill = mill_for(request.user, pk)
        return paginated(request, mill.plages_ouverture.order_by("debut", "pk"), OpeningSerializer)

    def post(self, request, pk):
        mill_for(request.user, pk)
        opening = services.definir_plage_ouverture(auteur=request.user, huilerie_id=pk,
                                                  **validated(OpeningInputSerializer, request))
        return Response(OpeningSerializer(opening).data, status=201)


class OpeningDetailView(PrivateAPIView):
    def get_object(self, user, pk):
        return get_object_or_404(PlageOuverture.objects.filter(huilerie__in=operational_mills(user)), pk=pk)

    def get(self, request, pk):
        return Response(OpeningSerializer(self.get_object(request.user, pk)).data)

    def patch(self, request, pk):
        self.get_object(request.user, pk)
        opening = services.modifier_plage_ouverture(auteur=request.user, plage_id=pk,
                                                   **validated(OpeningPatchSerializer, request, partial=True))
        return Response(OpeningSerializer(opening).data)


class IncidentListView(PrivateAPIView):
    def line(self, user, pk):
        return get_object_or_404(LigneTrituration.objects.filter(huilerie__in=operational_mills(user)), pk=pk)

    def get(self, request, pk):
        line = self.line(request.user, pk)
        return paginated(request, Indisponibilite.objects.filter(ligne=line).order_by("-debut", "-pk"), IncidentSerializer)

    def post(self, request, pk):
        self.line(request.user, pk)
        incident = services.declarer_indisponibilite(auteur=request.user, ligne_id=pk,
                                                   **validated(IncidentInputSerializer, request))
        return Response(IncidentSerializer(incident).data, status=201)


class IncidentDetailView(PrivateAPIView):
    def get(self, request, pk):
        incident = get_object_or_404(Indisponibilite.objects.filter(
            ligne__huilerie__in=operational_mills(request.user)), pk=pk)
        return Response(IncidentSerializer(incident).data)


class IncidentActionView(PrivateAPIView):
    def post(self, request, pk, action):
        get_object_or_404(Indisponibilite.objects.filter(
            ligne__huilerie__in=operational_mills(request.user)), pk=pk)
        function, serializer = {
            "prolonger": (services.prolonger_indisponibilite, ExtendSerializer),
            "resoudre": (services.resoudre_indisponibilite, ResolutionSerializer),
            "annuler": (services.annuler_indisponibilite, ReasonSerializer),
        }[action]
        incident = function(auteur=request.user, indisponibilite_id=pk, **validated(serializer, request))
        return Response(IncidentSerializer(incident).data)


class MemberListView(PrivateAPIView):
    def check(self, user, pk):
        mill = mill_for(user, pk)
        if not can_manage_members(user, mill):
            error("permission_denied", _("Vous n'êtes pas autorisé à effectuer cette action."))
        return mill

    def get(self, request, pk):
        mill = self.check(request.user, pk)
        return paginated(
            request,
            HuilerieMembre.objects.filter(huilerie=mill).select_related("utilisateur").order_by("-active", "pk"),
            MemberSerializer,
        )

    def post(self, request, pk):
        self.check(request.user, pk)
        member = services.habiliter_membre(auteur=request.user, huilerie_id=pk,
                                           **validated(MemberInputSerializer, request))
        return Response(MemberSerializer(member).data)


class AssignableAgentListView(MemberListView):
    """Agents existants (username) rattachables à une huilerie."""

    def get(self, request, pk):
        mill = self.check(request.user, pk)
        linked = set(
            HuilerieMembre.objects.filter(huilerie=mill, active=True).values_list("utilisateur_id", flat=True)
        )
        agents = (
            get_user_model().objects.filter(is_active=True, role="agent")
            .exclude(pk=mill.proprietaire_id)
            .order_by("username")
        )
        payload = [
            {"id": agent.pk, "username": agent.username, "deja_habilite": agent.pk in linked}
            for agent in agents
        ]
        return Response({"count": len(payload), "results": AssignableAgentSerializer(payload, many=True).data})


class AgentAccountView(PrivateAPIView):
    """Création / liste des comptes agents — propriétaire ou administrateur (sidebar)."""

    def _require_owner(self, user):
        if not (is_admin(user) or user.role == "proprietaire"):
            error("permission_denied", _("Vous n'êtes pas autorisé à effectuer cette action."))

    def get(self, request):
        self._require_owner(request.user)
        agents = get_user_model().objects.filter(is_active=True, role="agent").order_by("username")
        return paginated(request, agents, CreatedAgentSerializer)

    def post(self, request):
        self._require_owner(request.user)
        agent = services.creer_compte_agent(auteur=request.user, **validated(CreateMillAgentSerializer, request))
        return Response(CreatedAgentSerializer(agent).data, status=201)


class AgentDetailView(PrivateAPIView):
    def get(self, request, pk):
        if not (is_admin(request.user) or request.user.role == "proprietaire"):
            error("permission_denied", _("Vous n'êtes pas autorisé à effectuer cette action."))
        agent = services.consulter_compte_agent(auteur=request.user, agent_id=pk)
        return Response(CreatedAgentSerializer(agent).data)

    def patch(self, request, pk):
        if not (is_admin(request.user) or request.user.role == "proprietaire"):
            error("permission_denied", _("Vous n'êtes pas autorisé à effectuer cette action."))
        agent = services.modifier_compte_agent(
            auteur=request.user, agent_id=pk, **validated(UpdateMillAgentSerializer, request, partial=True),
        )
        return Response(CreatedAgentSerializer(agent).data)


class AgentDeactivateView(PrivateAPIView):
    http_method_names = ["post", "options"]

    def post(self, request, pk):
        if not (is_admin(request.user) or request.user.role == "proprietaire"):
            error("permission_denied", _("Vous n'êtes pas autorisé à effectuer cette action."))
        validated(InputSerializer, request)
        agent = services.desactiver_compte_agent(auteur=request.user, agent_id=pk)
        return Response(CreatedAgentSerializer(agent).data)


class MemberRemoveView(MemberListView):
    http_method_names = ["post", "options"]

    def post(self, request, pk, user_id):
        self.check(request.user, pk)
        validated(InputSerializer, request)
        member = services.revoquer_membre(auteur=request.user, huilerie_id=pk, utilisateur_id=user_id)
        return Response(MemberSerializer(member).data)
