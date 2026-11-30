"""Données artificielles en mémoire : aucune réservation/opération n'est créée."""

from datetime import datetime, timedelta, timezone
import random

from .dataset import Observation, features_contexte


def simuler(*, seed=42, count=160):
    from bookings.services import calculer_duree_trituration

    rng = random.Random(seed)
    rows = []
    for index in range(count):
        decision = datetime(2024, 9, 1, 6, tzinfo=timezone.utc) + timedelta(days=index)
        start = decision + timedelta(days=1)
        line = index % 3 + 1
        capacity = (800, 1200, 1600)[line - 1]
        quantity = rng.randint(300, 3000)
        baseline = calculer_duree_trituration(quantity, capacity, 15)
        context = {"schema": 1, "version": "formule-v1", "methode": "formule", "quantite_kg": str(quantity),
                   "capacite_kg_h": capacity, "tampon_minutes": 15, "minutes": baseline,
                   "debut_prevu": start.isoformat(), "huilerie_id": line, "ligne_id": line}
        # Relation artificielle volontairement simple, sans valeur probante en conditions réelles.
        actual = max(10, quantity / capacity * 60 * 1.12 + 10 + rng.uniform(-8, 8))
        rows.append(Observation(index + 1, decision, start + timedelta(minutes=actual),
                                features_contexte(context), actual, baseline))
    return rows
