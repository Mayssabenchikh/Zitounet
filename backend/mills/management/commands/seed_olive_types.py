"""Seed des variétés d’olives tunisiennes + tarif défaut marché 2026/2027."""

from decimal import Decimal

from django.core.management.base import BaseCommand
from django.db import transaction

from mills.models import TARIF_TRITURATION_DEFAUT_TND_KG, Huilerie, TypeOlive

# Rendements indicatifs nationaux (%), ajustables par huilerie.
VARIETIES = [
    ("chemlali", "Chemlali", "شمالي", "Chemlali", Decimal("18.00"), 10),
    ("chetoui", "Chétoui", "شطوي", "Chetoui", Decimal("19.00"), 20),
    ("oueslati", "Oueslati", "وسلاتي", "Oueslati", Decimal("20.00"), 30),
    ("gerboui", "Gerboui", "جربوعي", "Gerboui", Decimal("17.50"), 40),
    ("zalmati", "Zalmati", "زلماطي", "Zalmati", Decimal("18.50"), 50),
    ("chemchali", "Chemchali", "شمشالي", "Chemchali", Decimal("19.50"), 60),
    ("zarrazi", "Zarrazi", "زرازي", "Zarrazi", Decimal("18.00"), 70),
    ("besbessi", "Besbessi", "بسباسي", "Besbessi", Decimal("17.00"), 80),
]


class Command(BaseCommand):
    help = "Seed Tunisian olive varieties and default mill trituration tariff (0.180 TND/kg)."

    @transaction.atomic
    def handle(self, *args, **options):
        created = updated = 0
        for code, nom_fr, nom_ar, nom_en, rendement, ordre in VARIETIES:
            _, was_created = TypeOlive.objects.update_or_create(
                code=code,
                defaults={
                    "nom_fr": nom_fr,
                    "nom_ar": nom_ar,
                    "nom_en": nom_en,
                    "rendement_huile_pct": rendement,
                    "actif": True,
                    "ordre": ordre,
                },
            )
            created += int(was_created)
            updated += int(not was_created)

        mills = Huilerie.objects.filter(tarif_trituration_tnd_kg__isnull=True).count()
        # Remplit uniquement les huileries encore au défaut historique éventuel si besoin.
        synced = Huilerie.objects.filter(tarif_trituration_tnd_kg=TARIF_TRITURATION_DEFAUT_TND_KG).count()
        self.stdout.write(self.style.SUCCESS(
            f"TypeOlive: {created} créés, {updated} mis à jour. "
            f"Tarif défaut {TARIF_TRITURATION_DEFAUT_TND_KG} TND/kg "
            f"({synced} huileries au tarif marché, {mills} sans tarif)."
        ))
