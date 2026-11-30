"""Recommandations déterministes fondées sur PostGIS et le planning réel."""

from math import ceil

from django.utils import timezone
from django.utils.translation import gettext as _

from bookings.services import chercher_prochain_creneau, valider_recherche_creneau
from core.validation import error, identifier
from .coordinates import valider_coordonnees, valider_rayon
from .geography import rechercher_huileries


class RecommendationService:
    @staticmethod
    def recommander(*, longitude, latitude, quantite_kg, debut_prevu, rayon_km=50,
                    attente_max_minutes=180, huilerie_initiale_id=None, limite=5, inclure_fictives=True):
        quantity, _latest = valider_recherche_creneau(quantite_kg, debut_prevu, attente_max_minutes)
        longitude, latitude = valider_coordonnees(longitude=longitude, latitude=latitude)
        rayon_km = valider_rayon(rayon_km)
        if isinstance(limite, bool) or not isinstance(limite, int) or not 1 <= limite <= 20:
            error("invalid_limit", _("Le nombre de propositions doit être compris entre 1 et 20."))
        mills = rechercher_huileries(longitude=longitude, latitude=latitude, rayon_km=rayon_km)
        if not inclure_fictives:
            mills = mills.exclude(origine_donnees="fictive")
        if huilerie_initiale_id is not None:
            mills = mills.exclude(pk=identifier(huilerie_initiale_id))
        results = []
        for mill in mills:
            slots = []
            for line_id in mill.lignes.filter(active=True).order_by("pk").values_list("pk", flat=True):
                slot = chercher_prochain_creneau(
                    ligne_id=line_id, quantite_kg=quantity, debut_prevu=debut_prevu,
                    attente_max_minutes=attente_max_minutes,
                )
                if slot:
                    slots.append(slot)
            if not slots:
                continue
            slot = min(slots, key=lambda s: (
                s["debut_prevu"], s["duree_minutes"], -s["capacite_kg_h"], s["ligne_id"],
            ))
            wait = ceil((slot["debut_prevu"] - debut_prevu).total_seconds() / 60)
            results.append({"huilerie": mill, **slot, "attente_minutes": wait,
                            "motif_code": "requested_time" if wait == 0 else "next_slot",
                            "motif": (_("Un créneau couvre la quantité demandée à l'heure souhaitée.")
                                      if wait == 0 else _("Premier créneau compatible dans l'attente maximale choisie."))})
        results.sort(key=lambda s: (
            s["huilerie"].distance.m, s["debut_prevu"],
            s["duree_minutes"], -s["capacite_kg_h"], s["huilerie"].pk, s["ligne_id"],
        ))
        selected = results[:limite]
        for rank, result in enumerate(selected, start=1):
            result["rang"] = rank
        suggestions = []
        if not results:
            if rayon_km < 500:
                suggestions.append({"code": "increase_radius", "rayon_km": min(500, rayon_km * 2)})
            if attente_max_minutes < 10080:
                suggestions.append({"code": "increase_wait", "attente_max_minutes": min(
                    10080, max(60, attente_max_minutes * 2),
                )})
            suggestions.append({"code": "change_date"})
        return {"recommandations": selected, "suggestions": suggestions,
                "classement": "distance_attente_duree_capacite", "verifie_le": timezone.now()}
