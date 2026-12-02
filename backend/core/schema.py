"""Contrat OpenAPI sans dépendance de génération supplémentaire.

Les corps sont dérivés des serializers ; les routes et permissions sont déclarées
explicitement et leur résolution est vérifiée par les tests.
"""

from django.http import JsonResponse
from rest_framework import serializers
from rest_framework.permissions import AllowAny
from rest_framework.views import APIView

from accounts.serializers import (
    AdminCreateUserSerializer, AdminUpdateUserSerializer, LoginSerializer,
    PasswordResetConfirmSerializer, PasswordResetRequestSerializer, PasswordSerializer,
    ProfileInputSerializer, ProfileSerializer, RegistrationSerializer,
)
from bookings.serializers import (
    BookingCreateSerializer, BookingFilterSerializer, BookingReasonSerializer, BookingSerializer,
    CancelSerializer, FinishSerializer, HistorySerializer, NotificationSerializer, OperationSerializer, RescheduleSerializer,
    IndicatorFilterSerializer, AlternativeSerializer,
)
from mills.management_serializers import (
    AssignableAgentSerializer, CreateMillAgentSerializer, CreatedAgentSerializer, ExtendSerializer,
    IncidentInputSerializer, IncidentSerializer, LineCreateSerializer, LineInputSerializer, LineSerializer,
    ManagedMillSerializer, MemberInputSerializer, MemberSerializer, MillCreateSerializer, MillPatchSerializer,
    MillPhotoInputSerializer, OpeningInputSerializer, OpeningPatchSerializer, OpeningSerializer,
    OwnerInputSerializer, ReasonSerializer, ResolutionSerializer, UpdateMillAgentSerializer,
)
from mills.serializers import AvailabilityRequestSerializer, CalendarRequestSerializer, GPSRequestSerializer, HuilerieCarteSerializer, NearbyRequestSerializer, RecommendationRequestSerializer
from predictions.serializers import QualificationSerializer


class NotificationFilterSerializer(serializers.Serializer):
    non_lues = serializers.BooleanField(required=False)


def field_schema(field):
    if isinstance(field, serializers.JSONField):
        result = {"type": "object"}
    elif isinstance(field, serializers.BooleanField):
        result = {"type": "boolean"}
    elif isinstance(field, serializers.IntegerField) or (isinstance(field, serializers.ReadOnlyField) and field.field_name.endswith('_id')):
        result = {"type": "integer", "format": "int64"}
    elif isinstance(field, serializers.FloatField):
        result = {"type": "number"}
    elif isinstance(field, serializers.DecimalField):
        result = {"type": "string", "pattern": r"^\d+(\.\d{1,2})?$"}
    elif isinstance(field, serializers.DateTimeField):
        result = {"type": "string", "format": "date-time"}
    elif isinstance(field, serializers.SerializerMethodField):
        result = {}
    else:
        result = {"type": "string"}
    if isinstance(field, serializers.ChoiceField):
        result["enum"] = list(field.choices)
    if isinstance(field, serializers.EmailField):
        result["format"] = "email"
    for attribute, key in [("max_length", "maxLength"), ("min_length", "minLength")]:
        value = getattr(field, attribute, None)
        if value is not None:
            result[key] = value
    if result.get("type") in ["integer", "number"]:
        for attribute, key in [("min_value", "minimum"), ("max_value", "maximum")]:
            value = getattr(field, attribute, None)
            if value is not None:
                result[key] = value
    if field.allow_null:
        result["nullable"] = True
    if field.write_only:
        result["writeOnly"] = True
    return result


def object_schema(serializer, partial=False, output=False):
    fields = serializer().fields
    selected = {name: field for name, field in fields.items() if not (field.write_only if output else field.read_only)}
    result = {"type": "object", "properties": {name: field_schema(field) for name, field in selected.items()}}
    if not output:
        result["additionalProperties"] = False
        required = [name for name, field in selected.items() if field.required and not partial]
        if required:
            result["required"] = required
    return result


def build_schema():
    paths = {}

    def endpoint(path, method, summary, *, body=None, output=None, private=True, paged=False, created=False, filters=False, query=None):
        operation = {"summary": summary, "operationId": method + '_' + path.strip('/').replace('/', '_').replace('{', '').replace('}', ''),
                     "security": [{"session": []}] if private else [], "parameters": [],
                     "responses": {"400": {"description": "Entrée invalide, objet errors avec messages et codes stables."},
                                   "403": {"description": "Session, CSRF ou autorisation insuffisante."},
                                   "404": {"description": "Ressource absente ou hors du périmètre de lecture."}}}
        if '{pk}' in path:
            operation["parameters"].append({"name": "pk", "in": "path", "required": True,
                                            "schema": {"type": "integer", "minimum": 1}})
        if '{user_id}' in path:
            operation["parameters"].append({"name": "user_id", "in": "path", "required": True,
                                            "schema": {"type": "integer", "minimum": 1}})
        operation["parameters"].append({"name": "Accept-Language", "in": "header",
                                         "schema": {"type": "string", "enum": ["fr", "ar", "en"]}})
        if paged:
            operation["parameters"].append({"name": "page", "in": "query", "schema": {"type": "integer", "minimum": 1}})
        if filters:
            for name, field in BookingFilterSerializer().fields.items():
                if name != "page":
                    operation["parameters"].append({"name": name, "in": "query", "schema": field_schema(field)})
        if query:
            for name, field in query().fields.items():
                operation["parameters"].append({"name": name, "in": "query", "schema": field_schema(field)})
        if method in ["post", "patch"] and (private or path.endswith(("connexion/", "inscription/", "mot-de-passe-oublie/", "reinitialiser-mot-de-passe/"))):
            operation["parameters"].append({"name": "X-CSRFToken", "in": "header", "required": True,
                                            "schema": {"type": "string"}, "description": "Jeton obtenu par GET /api/auth/session/."})
        if method in ["post", "patch"]:
            shape = object_schema(body, partial=method == "patch") if body else {"type": "object", "additionalProperties": False}
            operation["requestBody"] = {"required": True, "content": {"application/json": {"schema": shape}}}
        shape = object_schema(output, output=True) if output else {"type": "object"}
        if paged:
            shape = {"type": "object", "properties": {"count": {"type": "integer"},
                     "next": {"type": "string", "nullable": True}, "previous": {"type": "string", "nullable": True},
                     "results": {"type": "array", "items": shape}}}
        operation["responses"]["201" if created else "200"] = {"description": "Succès", "content": {"application/json": {"schema": shape}}}
        if path.startswith('/api/auth/') and method == 'post':
            operation["responses"]["429"] = {"description": "Limite de tentatives atteinte ; en-tête Retry-After."}
        if path.startswith('/api/reservations/') and method == 'post':
            operation["responses"]["409"] = {"description": "Le créneau est déjà réservé."}
        paths.setdefault(path, {})[method] = operation

    endpoint('/api/huileries/', 'get', 'Catalogue actif', output=HuilerieCarteSerializer, private=False, paged=True)
    endpoint('/api/huileries/proches/', 'post', 'Recherche par rayon', body=NearbyRequestSerializer, private=False, paged=True, output=HuilerieCarteSerializer)
    endpoint('/api/huileries/recommandations/', 'post', 'Alternatives classées', body=RecommendationRequestSerializer, private=False)
    endpoint('/api/huileries/{pk}/', 'get', 'Huilerie active', output=HuilerieCarteSerializer, private=False)
    endpoint('/api/huileries/{pk}/localisation/', 'patch', 'Position GPS autorisée', body=GPSRequestSerializer)
    endpoint('/api/huileries/{pk}/disponibilite/', 'post', 'Vérification ponctuelle', body=AvailabilityRequestSerializer, private=False)
    endpoint('/api/huileries/{pk}/creneaux/', 'post', 'Créneaux compatibles dans une période de sept jours maximum', body=CalendarRequestSerializer, private=False)
    endpoint('/api/auth/session/', 'get', 'Session et jeton CSRF', private=False)
    endpoint('/api/auth/connexion/', 'post', 'Connexion et rotation CSRF', body=LoginSerializer, private=False)
    endpoint('/api/auth/inscription/', 'post', 'Inscription agriculteur ou propriétaire', body=RegistrationSerializer, private=False, created=True)
    endpoint('/api/auth/deconnexion/', 'post', 'Déconnexion')
    endpoint('/api/auth/profil/', 'get', 'Profil personnel', output=ProfileSerializer)
    endpoint('/api/auth/profil/', 'patch', 'Modifier son profil', body=ProfileInputSerializer, output=ProfileSerializer)
    endpoint('/api/auth/mot-de-passe/', 'post', 'Changer son mot de passe', body=PasswordSerializer)
    endpoint('/api/auth/mot-de-passe-oublie/', 'post', 'Demander un lien sans révéler l’existence du compte', body=PasswordResetRequestSerializer, private=False)
    endpoint('/api/auth/reinitialiser-mot-de-passe/', 'post', 'Définir un nouveau mot de passe avec un jeton temporaire', body=PasswordResetConfirmSerializer, private=False)
    endpoint('/api/auth/utilisateurs/', 'get', 'Utilisateurs actifs ou archives (?archives=true)', output=ProfileSerializer, paged=True)
    endpoint('/api/auth/utilisateurs/', 'post', 'Créer un utilisateur (tout rôle) : administrateur uniquement',
             body=AdminCreateUserSerializer, output=ProfileSerializer, created=True)
    endpoint('/api/auth/utilisateurs/{pk}/', 'get', 'Détail utilisateur : administrateur', output=ProfileSerializer)
    endpoint('/api/auth/utilisateurs/{pk}/', 'patch', 'Modifier un utilisateur : administrateur',
             body=AdminUpdateUserSerializer, output=ProfileSerializer)
    endpoint('/api/auth/utilisateurs/{pk}/desactiver/', 'post', 'Désactiver (archiver) un utilisateur')
    endpoint('/api/auth/utilisateurs/{pk}/reactiver/', 'post', 'Réactiver un utilisateur archivé', output=ProfileSerializer)
    endpoint('/api/auth/utilisateurs/{pk}/supprimer/', 'post', 'Supprimer définitivement un utilisateur')
    for collection, detail, read, create, update in [
        ('huileries/', 'huileries/{pk}/', ManagedMillSerializer, MillCreateSerializer, MillPatchSerializer),
        ('huileries/{pk}/lignes/', 'lignes/{pk}/', LineSerializer, LineCreateSerializer, LineInputSerializer),
        ('huileries/{pk}/horaires/', 'horaires/{pk}/', OpeningSerializer, OpeningInputSerializer, OpeningPatchSerializer),
    ]:
        endpoint('/api/gestion/' + collection, 'get', 'Collection dans le périmètre local', output=read, paged=True)
        endpoint('/api/gestion/' + collection, 'post', 'Création autorisée', body=create, output=read, created=True)
        endpoint('/api/gestion/' + detail, 'get', 'Détail dans le périmètre local', output=read)
        endpoint('/api/gestion/' + detail, 'patch', 'Modification métier autorisée', body=update, output=read)
    endpoint('/api/gestion/huileries/{pk}/transferer/', 'post', 'Transfert par propriétaire ou administrateur', body=OwnerInputSerializer, output=ManagedMillSerializer)
    endpoint('/api/gestion/huileries/{pk}/photo/', 'post', 'Photo d’huilerie (multipart JPEG/PNG/WebP, 2 Mo max)', body=MillPhotoInputSerializer, output=ManagedMillSerializer)
    endpoint('/api/gestion/huileries/{pk}/archiver/', 'post', 'Archivage logique d’une huilerie', output=ManagedMillSerializer)
    endpoint('/api/gestion/agents/', 'get', 'Liste des comptes agents — propriétaire ou administrateur', output=CreatedAgentSerializer, paged=True)
    endpoint('/api/gestion/agents/', 'post', 'Créer un compte agent (sidebar) — propriétaire ou administrateur', body=CreateMillAgentSerializer, output=CreatedAgentSerializer, created=True)
    endpoint('/api/gestion/agents/{pk}/', 'get', 'Détail d’un compte agent — propriétaire ou administrateur', output=CreatedAgentSerializer)
    endpoint('/api/gestion/agents/{pk}/', 'patch', 'Modifier un compte agent — propriétaire ou administrateur', body=UpdateMillAgentSerializer, output=CreatedAgentSerializer)
    endpoint('/api/gestion/agents/{pk}/desactiver/', 'post', 'Désactiver un compte agent — propriétaire ou administrateur', output=CreatedAgentSerializer)
    endpoint('/api/gestion/huileries/{pk}/agents-disponibles/', 'get', 'Agents rattachables à l’huilerie (username)', output=AssignableAgentSerializer)
    endpoint('/api/gestion/huileries/{pk}/membres/', 'get', 'Habilitations : propriétaire ou administrateur', paged=True, output=MemberSerializer)
    endpoint('/api/gestion/huileries/{pk}/membres/', 'post', 'Attribuer une habilitation locale', body=MemberInputSerializer, output=MemberSerializer)
    endpoint('/api/gestion/huileries/{pk}/membres/{user_id}/retirer/', 'post', 'Révoquer une habilitation', output=MemberSerializer)
    endpoint('/api/gestion/lignes/{pk}/incidents/', 'get', 'Incidents de la ligne', output=IncidentSerializer, paged=True)
    endpoint('/api/gestion/lignes/{pk}/incidents/', 'post', 'Déclarer une indisponibilité', body=IncidentInputSerializer, output=IncidentSerializer, created=True)
    endpoint('/api/gestion/incidents/{pk}/', 'get', 'Détail incident', output=IncidentSerializer)
    for action, body in [('prolonger', ExtendSerializer), ('resoudre', ResolutionSerializer), ('annuler', ReasonSerializer)]:
        endpoint(f'/api/gestion/incidents/{{pk}}/{action}/', 'post', 'Cycle incident : gestionnaire', body=body, output=IncidentSerializer)
    endpoint('/api/reservations/', 'get', 'Réservations accessibles', output=BookingSerializer, paged=True, filters=True)
    endpoint('/api/reservations/', 'post', 'Demande au nom de l’agriculteur connecté', body=BookingCreateSerializer, output=BookingSerializer, created=True)
    endpoint('/api/reservations/{pk}/', 'get', 'Détail privé', output=BookingSerializer)
    endpoint('/api/reservations/{pk}/historique/', 'get', 'Historique privé', output=HistorySerializer, paged=True)
    endpoint('/api/reservations/{pk}/alternatives/', 'post', 'Proposer une autre huilerie sans réserver', body=AlternativeSerializer, output=NotificationSerializer)
    for action, body in [('confirmer', None), ('refuser', BookingReasonSerializer), ('annuler', CancelSerializer),
                         ('a-replanifier', BookingReasonSerializer), ('replanifier', RescheduleSerializer),
                         ('demarrer', None), ('terminer', FinishSerializer)]:
        endpoint(f'/api/reservations/{{pk}}/{action}/', 'post', 'Transition métier avec permission locale', body=body, output=BookingSerializer)
    endpoint('/api/operations/', 'get', 'Opérations accessibles', output=OperationSerializer, paged=True, filters=True)
    endpoint('/api/operations/{pk}/', 'get', 'Détail opération privée', output=OperationSerializer)
    endpoint('/api/notifications/', 'get', 'Notifications du destinataire connecté', output=NotificationSerializer, paged=True,
             query=NotificationFilterSerializer)
    endpoint('/api/notifications/{pk}/lire/', 'post', 'Marquer sa notification lue', output=NotificationSerializer)
    endpoint('/api/statistiques/', 'get', 'Compteurs réels dans le périmètre autorisé', filters=True)
    endpoint('/api/indicateurs/', 'get', 'Indicateurs de période dans le périmètre autorisé', query=IndicatorFilterSerializer)
    endpoint('/api/predictions/etat/', 'get', 'Historique et évaluations : administrateur uniquement')
    endpoint('/api/predictions/operations/{pk}/qualifier/', 'post', 'Qualifier la provenance : administrateur uniquement', body=QualificationSerializer)
    return {"openapi": "3.0.3", "info": {"title": "ZitouNet API", "version": "0.8.0",
            "description": "Sessions Django, CSRF sur les écritures. Les règles de rôle et d'appartenance restent contrôlées par les services."},
            "paths": paths, "components": {"securitySchemes": {"session": {"type": "apiKey", "in": "cookie", "name": "sessionid"}}}}


class SchemaView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []

    def get(self, request):
        return JsonResponse(build_schema())
