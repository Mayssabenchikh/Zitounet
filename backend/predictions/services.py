from django.db import transaction
from django.utils import timezone
from django.utils.translation import gettext as _

from accounts.permissions import active_user, is_admin
from bookings.models import OperationTrituration, Reservation
from core.validation import error, identifier
from .dataset import collecter_historique
from .estimation import FORMULA_VERSION
from .models import EvaluationDuree, QualificationOperation


def administrateur(user):
    actor = active_user(user)
    if not is_admin(actor):
        error("permission_denied", _("Vous n'êtes pas autorisé à effectuer cette action."))
    return actor


def qualifier_operation(*, auteur, operation_id, origine_donnees, motif):
    actor = administrateur(auteur)
    if origine_donnees not in Reservation.Origine.values:
        error("invalid_origin", _("Origine des données invalide."))
    if not isinstance(motif, str) or not motif.strip() or len(motif) > 2000:
        error("invalid_reason", _("Un motif de qualification est requis (2 000 caractères maximum)."))
    with transaction.atomic():
        try:
            operation = OperationTrituration.objects.select_related("reservation__ligne__huilerie").select_for_update(of=("self",)).get(pk=identifier(operation_id))
        except OperationTrituration.DoesNotExist:
            error("operation_not_found", _("Opération introuvable."))
        if (operation.origine_donnees == "fictive" or operation.reservation.origine_donnees == "fictive"
                or operation.reservation.ligne.huilerie.origine_donnees == "fictive") and origine_donnees != "fictive":
            error("fictional_data", _("Une opération fictive ne peut pas devenir une donnée réelle ou non vérifiée."))
        if origine_donnees == "reelle" and (not operation.fin_reelle or operation.reservation.statut != "terminee"):
            error("incomplete_operation", _("Seule une opération terminée peut être qualifiée comme réelle."))
        QualificationOperation.objects.create(operation=operation, auteur=actor,
                                              ancienne_origine=operation.origine_donnees,
                                              nouvelle_origine=origine_donnees, motif=motif.strip())
        operation.origine_donnees = origine_donnees
        operation.qualifie_par = actor
        operation.qualifie_le = timezone.now()
        operation.qualification_motif = motif.strip()
        operation.save(update_fields=["origine_donnees", "qualifie_par", "qualifie_le", "qualification_motif"])
    return operation


def etat_predictions(*, utilisateur):
    administrateur(utilisateur)
    rows, exclusions = collecter_historique()

    def latest(source):
        evaluation = EvaluationDuree.objects.filter(source=source).first()
        if not evaluation:
            return None
        return {"version": str(evaluation.version), "created_at": evaluation.created_at,
                "source": evaluation.source, "statut": evaluation.statut, "algorithme": evaluation.algorithme,
                "rapport": evaluation.rapport}

    return {"production": {"methode": "formule", "version": FORMULA_VERSION, "modele_version": None},
            "historique": {"eligibles": len(rows), "exclusions": exclusions},
            "derniere_evaluation_reelle": latest("reelle"),
            "derniere_simulation": latest("simulation")}
