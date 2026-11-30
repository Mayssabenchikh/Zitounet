from dataclasses import replace
from datetime import timedelta
from io import StringIO
import json
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError
from django.core.management import call_command
from django.test import SimpleTestCase, TestCase
from django.utils import timezone, translation
from rest_framework.test import APIClient

from bookings.models import OperationTrituration, Reservation
from bookings.services import confirmer_reservation, demarrer_trituration, replanifier_reservation, terminer_trituration
from bookings.tests import BookingFixtures
from mills.models import Indisponibilite
from .dataset import collecter_historique, features_contexte
from .estimation import estimer_duree
from .models import EvaluationDuree, QualificationOperation
from .services import qualifier_operation
from .simulation import simuler
from .training import evaluer, exporter_artefact, predire_artefact, split_chronologique


class SnapshotTests(BookingFixtures, TestCase):
    def test_creation_confirmation_and_replanning_capture_the_parameters_used(self):
        booking = self.book()
        self.assertEqual(booking.estimation_duree["minutes"], 105)
        self.assertEqual(booking.estimation_duree["capacite_kg_h"], 1000)
        self.assertIsNone(booking.estimation_duree["modele_version"])
        self.line.capacite_kg_h = 2000
        self.line.save()
        booking.refresh_from_db()
        self.assertEqual(booking.estimation_duree["capacite_kg_h"], 1000)
        confirmer_reservation(reservation_id=booking.pk, auteur=self.owner)
        booking.refresh_from_db()
        self.assertEqual(booking.estimation_duree["minutes"], 60)
        replanifier_reservation(reservation_id=booking.pk, auteur=self.farmer,
                               debut_prevu=self.start + timedelta(hours=3))
        booking.refresh_from_db()
        self.assertEqual(booking.estimation_duree["debut_prevu"], booking.debut_prevu.isoformat())

    def test_client_cannot_supply_a_snapshot_or_mark_data_as_real(self):
        client = APIClient()
        client.force_authenticate(self.farmer)
        for extra in [{"origine_donnees": "reelle"}, {"estimation_duree": {"minutes": 1}}]:
            response = client.post("/api/reservations/", {"ligne_id": self.line.pk, "quantite_kg": "1500",
                                   "debut_prevu": self.start.isoformat(), **extra}, format="json")
            self.assertEqual(response.status_code, 400)
        self.assertFalse(Reservation.objects.exists())

    def test_start_copies_frozen_snapshot_and_preserves_fictional_origin(self):
        booking = self.book(origine_donnees="fictive")
        confirmer_reservation(reservation_id=booking.pk, auteur=self.owner)
        booking.refresh_from_db()
        self.line.capacite_kg_h = 2000
        self.line.save()
        with patch("django.utils.timezone.now", return_value=self.start):
            demarrer_trituration(reservation_id=booking.pk, auteur=self.owner)
        operation = booking.operation
        self.assertEqual(operation.contexte_estimation, booking.estimation_duree)
        self.assertEqual(operation.contexte_estimation["capacite_kg_h"], 1000)
        self.assertEqual(operation.origine_donnees, "fictive")

    def test_legacy_snapshot_is_not_invented_when_starting(self):
        booking = self.book()
        confirmer_reservation(reservation_id=booking.pk, auteur=self.owner)
        Reservation.objects.filter(pk=booking.pk).update(estimation_duree={})
        with patch("django.utils.timezone.now", return_value=self.start):
            demarrer_trituration(reservation_id=booking.pk, auteur=self.owner)
        self.assertEqual(booking.operation.contexte_estimation, {})
        self.assertEqual(booking.operation.origine_donnees, "non_verifiee")


class HistoryFixtures(BookingFixtures):
    def setUp(self):
        super().setUp()
        self.admin = get_user_model().objects.create_user(username="ml-admin", email="admin@example.test", role="admin")

    def completed(self, *, source="non_verifiee"):
        booking = self.book(origine_donnees=source)
        confirmer_reservation(reservation_id=booking.pk, auteur=self.owner)
        with patch("django.utils.timezone.now", return_value=self.start):
            demarrer_trituration(reservation_id=booking.pk, auteur=self.owner)
        with patch("django.utils.timezone.now", return_value=self.start + timedelta(minutes=90)):
            terminer_trituration(reservation_id=booking.pk, auteur=self.owner, quantite_reelle_kg=1490)
        return booking.operation

    def qualify(self, operation, source="reelle"):
        return qualifier_operation(auteur=self.admin, operation_id=operation.pk, origine_donnees=source,
                                   motif="Vérification pédagogique dans la base isolée de test")

    def collect(self):
        with patch("django.utils.timezone.now", return_value=self.start + timedelta(hours=6)):
            return collecter_historique()


class HistoryTests(HistoryFixtures, TestCase):
    def test_unknown_origin_is_excluded_then_explicitly_qualified(self):
        operation = self.completed()
        self.assertEqual(self.collect(), ([], {"non_verifiee": 1}))
        self.qualify(operation)
        rows, excluded = self.collect()
        self.assertEqual(excluded, {})
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0].minutes, 90)
        self.assertEqual(rows[0].reference, 105)
        self.assertEqual(rows[0].features["quantite_estimee_kg"], 1500)
        OperationTrituration.objects.filter(pk=operation.pk).update(quantite_reelle_kg=1234)
        self.line.capacite_kg_h = 700
        self.line.save()
        self.assertEqual(self.collect()[0][0].features, rows[0].features)
        self.assertNotIn("quantite_reelle_kg", rows[0].features)

    def test_qualification_requires_active_admin_and_records_each_decision(self):
        operation = self.completed()
        with self.assertRaises(ValidationError):
            qualifier_operation(auteur=self.owner, operation_id=operation.pk, origine_donnees="reelle", motif="Test")
        self.assertFalse(QualificationOperation.objects.exists())
        for source in ["reelle", "non_verifiee", "fictive"]:
            self.qualify(operation, source)
        self.assertEqual(operation.qualifications.count(), 3)
        operation.refresh_from_db()
        self.assertEqual(operation.qualifie_par_id, self.admin.pk)
        self.assertIsNotNone(operation.qualifie_le)
        for source in ["reelle", "non_verifiee"]:
            with self.assertRaises(ValidationError):
                self.qualify(operation, source)
        self.admin.is_active = False
        self.admin.save()
        with self.assertRaises(ValidationError):
            self.qualify(operation, "fictive")

    def test_demo_booking_cannot_be_promoted_even_if_operation_origin_is_edited(self):
        operation = self.completed(source="fictive")
        OperationTrituration.objects.filter(pk=operation.pk).update(origine_donnees="non_verifiee")
        with self.assertRaises(ValidationError):
            self.qualify(operation)
        self.assertEqual(self.collect(), ([], {"fictive": 1}))

    def test_incomplete_operation_cannot_be_marked_real(self):
        booking = self.book()
        operation = OperationTrituration.objects.create(reservation=booking, debut_reel=self.start)
        with self.assertRaises(ValidationError):
            self.qualify(operation)

    def test_invalid_qualification_input_is_atomic(self):
        operation = self.completed()
        for source, reason in [("inventee", "Test"), ("reelle", " "), ("reelle", "a" * 2001)]:
            with self.subTest(source=source), self.assertRaises(ValidationError):
                qualifier_operation(auteur=self.admin, operation_id=operation.pk, origine_donnees=source, motif=reason)
        self.assertFalse(QualificationOperation.objects.exists())
        operation.refresh_from_db()
        self.assertEqual(operation.origine_donnees, "non_verifiee")

    def test_legacy_corrupt_and_late_snapshots_are_excluded_without_backfill(self):
        operation = self.completed()
        self.qualify(operation)
        original = dict(operation.contexte_estimation)
        invalid = [{}, {**original, "quantite_kg": "NaN"}, {**original, "minutes": 1},
                   {**original, "ligne_id": self.line.pk + 100}, {**original, "methode": "modele"},
                   {**original, "capture_le": (self.start + timedelta(minutes=1)).isoformat()},
                   {**original, "capture_le": timezone.make_naive(self.start).isoformat()}]
        for context in invalid:
            with self.subTest(context=context):
                OperationTrituration.objects.filter(pk=operation.pk).update(contexte_estimation=context)
                self.assertEqual(self.collect(), ([], {"contexte_invalide": 1}))

    def test_incident_during_real_operation_is_excluded_but_adjacent_incident_is_allowed(self):
        operation = self.completed()
        self.qualify(operation)
        incident = Indisponibilite.objects.create(ligne=self.line, debut=self.start + timedelta(minutes=20),
                                                fin=self.start + timedelta(hours=2), motif="Incident de test")
        self.assertEqual(self.collect(), ([], {"incident": 1}))
        incident.debut = self.start + timedelta(minutes=90)
        incident.save()
        self.assertEqual(len(self.collect()[0]), 1)

    def test_future_real_end_is_excluded(self):
        operation = self.completed()
        self.qualify(operation)
        self.assertEqual(collecter_historique(), ([], {"dates_invalides": 1}))


class ChronologyTests(SimpleTestCase):
    def test_simulation_is_repeatable_and_contains_no_personal_features(self):
        self.assertEqual(simuler(), simuler())
        self.assertNotEqual(simuler(seed=3), simuler(seed=4))
        self.assertEqual(set(simuler()[0].features), {"quantite_estimee_kg", "capacite_kg_h", "tampon_minutes",
                                                    "reference_minutes", "mois_sin", "mois_cos", "huilerie", "ligne"})

    def test_split_purges_unavailable_labels_and_keeps_equal_decision_times_together(self):
        rows = simuler()
        boundary = rows[128].decision
        rows[127] = replace(rows[127], decision=boundary)
        rows[126] = replace(rows[126], fin=boundary + timedelta(hours=2))
        train, test, purged, reason = split_chronologique(list(reversed(rows)))
        self.assertIsNone(reason)
        self.assertGreater(purged, 0)
        self.assertTrue(all(row.fin < min(item.decision for item in test) for row in train))
        self.assertTrue(set(row.decision for row in train).isdisjoint(row.decision for row in test))
        self.assertEqual(len(test), 33)

    def test_many_simultaneous_or_too_few_observations_do_not_produce_a_model(self):
        self.assertEqual(split_chronologique(simuler(count=99))[3], "effectif_total")
        rows = simuler()
        self.assertEqual(split_chronologique([replace(row, decision=rows[0].decision) for row in rows])[3], "effectif_partition")
        compressed = [replace(row, decision=rows[0].decision + timedelta(hours=i),
                              fin=rows[0].decision + timedelta(hours=i, minutes=30)) for i, row in enumerate(rows)]
        self.assertEqual(split_chronologique(compressed)[3], "periode_trop_courte")

    def test_explanation_is_localized_and_fallback_exact(self):
        texts = []
        for language in ["fr", "ar", "en"]:
            with translation.override(language):
                result = estimer_duree(quantite_kg=1500, capacite_kg_h=1000)
                self.assertEqual(result["minutes"], 105)
                self.assertEqual(result["methode"], "formule")
                self.assertIsNone(result["modele_version"])
                texts.append(result["explication"])
        self.assertEqual(len(set(texts)), 3)


class TrainingTests(TestCase):
    def test_insufficient_real_history_has_no_artifact_or_fabricated_metric(self):
        evaluation = evaluer([], source="reelle")
        self.assertEqual(evaluation.statut, "insuffisant")
        self.assertEqual(evaluation.artefact, {})
        self.assertIsNone(evaluation.rapport["mae_minutes"])
        self.assertFalse(evaluation.rapport["activation_autorisee"])

    def test_train_only_preprocessing_metrics_and_json_prediction_roundtrip(self):
        rows = simuler()
        rows[130] = replace(rows[130], features={**rows[130].features, "huilerie": "validation-only"})
        train, test, _, _ = split_chronologique(rows)
        captured = {}

        def capture(pipeline):
            captured["predictions"] = pipeline.predict([row.features for row in test])
            return exporter_artefact(pipeline)

        with patch("predictions.training.exporter_artefact", side_effect=capture):
            evaluation = evaluer(rows, source="simulation", seed=42)
        artifact = json.loads(json.dumps(evaluation.artefact))
        self.assertNotIn("huilerie=validation-only", artifact["features"])
        column = artifact["features"].index("quantite_estimee_kg")
        self.assertAlmostEqual(artifact["mean"][column], sum(r.features["quantite_estimee_kg"] for r in train) / len(train))
        for row, expected in zip(test, captured["predictions"]):
            self.assertAlmostEqual(predire_artefact(artifact, row.features), expected, places=8)
        mae = sum(abs(row.minutes - prediction) for row, prediction in zip(test, captured["predictions"])) / len(test)
        baseline_mae = sum(abs(row.minutes - row.reference) for row in test) / len(test)
        self.assertAlmostEqual(evaluation.rapport["mae_minutes"], mae)
        self.assertAlmostEqual(evaluation.rapport["mae_reference_minutes"], baseline_mae)
        self.assertEqual(evaluation.source, "simulation")
        self.assertFalse(evaluation.rapport["activation_autorisee"])
        self.assertEqual(estimer_duree(quantite_kg=1500, capacite_kg_h=1000)["minutes"], 105)

    def test_invalid_numeric_artifact_is_rejected(self):
        artifact = {"schema": 1, "features": ["a"], "mean": [0], "scale": [1], "coef": [2], "intercept": 3}
        self.assertEqual(predire_artefact(artifact, {"a": 5}), 13)
        for change in [{"schema": 2}, {"coef": [float("nan")]}, {"scale": [0]},
                       {"mean": []}, {"features": ["a", "a"]}, {"intercept": "__import__('os')"}]:
            with self.subTest(change=change), self.assertRaises(ValueError):
                predire_artefact({**artifact, **change}, {"a": 5})

    def test_management_commands_separate_real_reports_and_in_memory_simulation(self):
        output = StringIO()
        call_command("entrainer_duree", stdout=output)
        self.assertEqual(json.loads(output.getvalue())["statut"], "insuffisant")
        call_command("entrainer_duree", simulation=True, stdout=StringIO())
        self.assertEqual(EvaluationDuree.objects.filter(source="reelle").count(), 1)
        self.assertEqual(EvaluationDuree.objects.filter(source="simulation", statut="evalue").count(), 1)
        self.assertFalse(Reservation.objects.exists())
        self.assertFalse(OperationTrituration.objects.exists())


class PredictionAPITests(HistoryFixtures, TestCase):
    def setUp(self):
        super().setUp()
        self.client = APIClient()

    def test_status_is_admin_only_private_and_excludes_artifact_and_personal_data(self):
        for user in [None, self.farmer, self.owner]:
            self.client.force_authenticate(user)
            self.assertEqual(self.client.get("/api/predictions/etat/").status_code, 403)
        evaluer([], source="reelle")
        self.client.force_authenticate(self.admin)
        response = self.client.get("/api/predictions/etat/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response["Cache-Control"], "no-store")
        self.assertIsNone(response.data["production"]["modele_version"])
        self.assertEqual(response.data["historique"]["eligibles"], 0)
        self.assertIsNone(response.data["derniere_evaluation_reelle"]["rapport"]["mae_minutes"])
        for private in ["artefact", "email", "username"]:
            self.assertNotIn(private, response.content.decode())

    def test_qualification_requires_csrf_strict_fields_and_admin(self):
        operation = self.completed()
        url = f"/api/predictions/operations/{operation.pk}/qualifier/"
        body = {"origine_donnees": "reelle", "motif": "Vérification des enregistrements de test"}
        self.client.force_authenticate(self.owner)
        self.assertEqual(self.client.post(url, body, format="json").status_code, 403)
        client = APIClient(enforce_csrf_checks=True)
        client.force_login(self.admin)
        self.assertEqual(client.post(url, body, format="json").status_code, 403)
        token = client.get("/api/auth/session/").data["csrfToken"]
        self.assertEqual(client.post(url, {**body, "contexte_estimation": {}}, format="json", HTTP_X_CSRFTOKEN=token).status_code, 400)
        response = client.post(url, body, format="json", HTTP_X_CSRFTOKEN=token)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["qualifie_par_id"], self.admin.pk)
        self.assertEqual(operation.qualifications.count(), 1)

    def test_missing_operation_and_fictional_data_errors_are_localized(self):
        self.client.force_authenticate(self.admin)
        response = self.client.post("/api/predictions/operations/99999/qualifier/",
                                    {"origine_donnees": "reelle", "motif": "Test"}, format="json")
        self.assertEqual(response.status_code, 404)
        operation = self.completed(source="fictive")
        for language, expected in [("fr", "Une opération fictive"), ("en", "A fictional operation"), ("ar", "لا يمكن تحويل")]:
            response = self.client.post(f"/api/predictions/operations/{operation.pk}/qualifier/",
                                       {"origine_donnees": "reelle", "motif": "Test"}, format="json",
                                       HTTP_ACCEPT_LANGUAGE=language)
            self.assertEqual(response.status_code, 400)
            self.assertIn(expected, response.content.decode())
