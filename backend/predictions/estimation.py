"""Estimateur de production : référence déterministe, sans modèle non validé."""

from django.utils import timezone
from django.utils.translation import gettext as _


FORMULA_VERSION = "formule-v1"


def estimer_duree(*, quantite_kg, capacite_kg_h, tampon_minutes=15):
    # Import local pour partager la formule historique sans dépendance circulaire.
    from bookings.services import calculer_duree_trituration
    return {"minutes": calculer_duree_trituration(quantite_kg, capacite_kg_h, tampon_minutes),
            "methode": "formule", "version": FORMULA_VERSION, "modele_version": None,
            "explication": _("Durée calculée par la formule de référence ; aucun modèle prédictif validé n'est actif.")}


def contexte_estimation(line, quantity, start, end):
    """Ne jamais reconstruire un ancien contexte avec des paramètres actuels."""
    return {"schema": 1, "capture_le": timezone.now().isoformat(), "methode": "formule",
            "version": FORMULA_VERSION, "modele_version": None,
            "minutes": int((end - start).total_seconds() / 60),
            "quantite_kg": str(quantity), "capacite_kg_h": line.capacite_kg_h,
            "tampon_minutes": line.tampon_minutes, "huilerie_id": line.huilerie_id,
            "ligne_id": line.pk, "debut_prevu": start.isoformat()}
