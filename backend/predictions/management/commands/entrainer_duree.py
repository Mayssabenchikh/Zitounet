import json

from django.core.management.base import BaseCommand

from predictions.dataset import collecter_historique
from predictions.simulation import simuler
from predictions.training import evaluer


class Command(BaseCommand):
    help = "Évaluer un modèle expérimental, sans l'activer pour les créneaux."

    def add_arguments(self, parser):
        parser.add_argument("--simulation", action="store_true", help="160 observations artificielles en mémoire.")
        parser.add_argument("--seed", type=int, default=42, help="Graine de la simulation uniquement.")

    def handle(self, *args, **options):
        simulation = options["simulation"]
        rows, exclusions = (simuler(seed=options["seed"]), {}) if simulation else collecter_historique()
        evaluation = evaluer(rows, source="simulation" if simulation else "reelle", exclusions=exclusions,
                            seed=options["seed"] if simulation else None)
        self.stdout.write(json.dumps({"version": str(evaluation.version), "source": evaluation.source,
                                     "statut": evaluation.statut, "rapport": evaluation.rapport}, ensure_ascii=False))
