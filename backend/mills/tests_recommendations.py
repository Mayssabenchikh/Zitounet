from datetime import datetime, timedelta, timezone as dt_timezone
from unittest.mock import patch

from django.core.exceptions import ValidationError
from django.test import TestCase
from rest_framework.test import APIClient

from bookings.models import Reservation
from bookings.services import chercher_prochain_creneau, verifier_disponibilite_ligne
from bookings.tests import BookingFixtures
from .models import Indisponibilite, LigneTrituration, PlageOuverture
from .recommendations import RecommendationService
from .tests_geography import GeographicFixtures


class NextSlotTests(BookingFixtures, TestCase):
    def slot(self, **changes):
        values = dict(ligne_id=self.line.pk, quantite_kg=1500, debut_prevu=self.start,
                      attente_max_minutes=180)
        values.update(changes)
        return chercher_prochain_creneau(**values)

    def test_exact_slot_quantity_capacity_and_buffer(self):
        slot = self.slot(attente_max_minutes=0)
        self.assertEqual(slot["debut_prevu"], self.start)
        self.assertEqual(slot["fin_prevue"], self.start + timedelta(minutes=105))
        self.assertEqual(slot["duree_minutes"], 105)
        self.line.capacite_kg_h = 2000
        self.line.save()
        self.assertEqual(self.slot()["duree_minutes"], 60)
        self.assertEqual(Reservation.objects.count(), 0)

    def test_booking_conflict_jumps_to_adjacent_end_with_inclusive_wait_limit(self):
        booking = self.book()
        self.assertIsNone(self.slot(attente_max_minutes=104))
        slot = self.slot(attente_max_minutes=105)
        self.assertEqual(slot["debut_prevu"], booking.fin_prevue)
        check = verifier_disponibilite_ligne(ligne_id=self.line.pk, quantite_kg=1500,
                                            debut_prevu=slot["debut_prevu"])
        self.assertTrue(check["disponible"])

    def test_all_blocking_statuses_and_nonblocking_statuses(self):
        booking = self.book()
        for status in ["en_attente", "confirmee", "en_cours", "terminee"]:
            Reservation.objects.filter(pk=booking.pk).update(statut=status)
            with self.subTest(status=status):
                self.assertIsNone(self.slot(attente_max_minutes=0))
        for status in ["annulee", "refusee", "expiree", "a_replanifier"]:
            Reservation.objects.filter(pk=booking.pk).update(statut=status)
            with self.subTest(status=status):
                self.assertEqual(self.slot()["debut_prevu"], self.start)

    def test_closure_and_overlapping_incidents_are_combined(self):
        PlageOuverture.objects.create(huilerie=self.mill, statut="fermee",
            debut=self.start, fin=self.start + timedelta(minutes=40))
        Indisponibilite.objects.create(ligne=self.line, nature="panne",
            debut=self.start + timedelta(minutes=20), fin=self.start + timedelta(minutes=90))
        Indisponibilite.objects.create(ligne=self.line, nature="maintenance",
            debut=self.start + timedelta(minutes=80), fin=self.start + timedelta(minutes=120))
        self.assertEqual(self.slot()["debut_prevu"], self.start + timedelta(minutes=120))

    def test_resolved_and_cancelled_incidents_use_effective_end(self):
        incident = Indisponibilite.objects.create(ligne=self.line, nature="panne",
            debut=self.start - timedelta(hours=1), fin=self.start + timedelta(hours=8),
            resolue_le=self.start + timedelta(minutes=20))
        self.assertEqual(self.slot()["debut_prevu"], self.start + timedelta(minutes=20))
        incident.annulee = True
        incident.save()
        self.assertEqual(self.slot()["debut_prevu"], self.start)

    def test_no_slot_crosses_an_opening_boundary_or_gap(self):
        self.opening.fin = self.start + timedelta(minutes=60)
        self.opening.save()
        self.assertIsNone(self.slot())
        PlageOuverture.objects.create(huilerie=self.mill, debut=self.start + timedelta(minutes=120),
                                     fin=self.start + timedelta(hours=5))
        self.assertEqual(self.slot()["debut_prevu"], self.start + timedelta(minutes=120))

    def test_a_slot_can_finish_after_wait_horizon_but_within_opening(self):
        self.assertIsNotNone(self.slot(attente_max_minutes=0))
        self.opening.active = False
        self.opening.save()
        self.assertIsNone(self.slot())

    def test_expired_pending_booking_is_released_and_history_is_written_once(self):
        booking = self.book()
        Reservation.objects.filter(pk=booking.pk).update(expire_le=self.start - timedelta(days=3))
        self.assertEqual(self.slot()["debut_prevu"], self.start)
        self.slot()
        booking.refresh_from_db()
        self.assertEqual(booking.statut, "expiree")
        self.assertEqual(booking.historique.filter(nouveau_statut="expiree").count(), 1)

    def test_inactive_mill_or_line_is_never_suggested(self):
        self.line.active = False
        self.line.save()
        self.assertIsNone(self.slot())
        self.line.active = True
        self.line.save()
        self.mill.statut = "suspended"
        self.mill.save()
        self.assertIsNone(self.slot())

    def test_overrunning_operation_blocks_future_advice_and_creation_until_finished(self):
        booking = self.book()
        Reservation.objects.filter(pk=booking.pk).update(statut="en_cours")
        future = booking.fin_prevue + timedelta(hours=1)
        with patch("bookings.services.timezone.now", return_value=booking.fin_prevue):
            self.assertIsNone(self.slot(debut_prevu=future))
            with self.assertRaises(ValidationError) as caught:
                self.book(debut_prevu=future)
            self.assertEqual(caught.exception.code, "operation_overrun")
            Reservation.objects.filter(pk=booking.pk).update(statut="terminee")
            self.assertIsNotNone(self.slot(debut_prevu=future))

    def test_invalid_parameters_and_date_overflow_are_rejected(self):
        for change in [{"quantite_kg": "NaN"}, {"attente_max_minutes": True},
                       {"attente_max_minutes": -1}, {"attente_max_minutes": 10081},
                       {"attente_max_minutes": 1.5}, {"debut_prevu": self.start.replace(tzinfo=None)},
                       {"debut_prevu": datetime.max.replace(tzinfo=dt_timezone.utc)}]:
            with self.subTest(change=change), self.assertRaises(ValidationError):
                self.slot(**change)

    def test_equivalent_timezone_and_seconds_are_preserved(self):
        start = self.start.astimezone(dt_timezone(timedelta(hours=1))) + timedelta(seconds=13)
        self.assertEqual(self.slot(debut_prevu=start)["debut_prevu"], start)

    def test_proposal_is_advisory_and_creation_rechecks_conflicts(self):
        slot = self.slot()
        self.book(debut_prevu=slot["debut_prevu"])
        with self.assertRaises(ValidationError) as caught:
            self.book(debut_prevu=slot["debut_prevu"])
        self.assertEqual(caught.exception.code, "slot_conflict")


class RecommendationTests(GeographicFixtures, TestCase):
    def setUp(self):
        super().setUp()
        for mill in [self.near, self.far, self.hidden, self.unlocated]:
            LigneTrituration.objects.create(huilerie=mill, nom="Alternative", capacite_kg_h=2000)
            PlageOuverture.objects.create(huilerie=mill, debut=self.opening.debut, fin=self.opening.fin)

    def recommend(self, **changes):
        values = dict(longitude=10.76, latitude=34.74, quantite_kg=1500,
                      debut_prevu=self.start, rayon_km=10)
        values.update(changes)
        return RecommendationService.recommander(**values)

    def test_available_mills_sorted_by_distance_with_one_best_line_per_mill(self):
        LigneTrituration.objects.create(huilerie=self.near, nom="Rapide", capacite_kg_h=3000)
        items = self.recommend()["recommandations"]
        self.assertEqual([s["huilerie"].pk for s in items], [self.mill.pk, self.near.pk, self.far.pk])
        self.assertEqual([s["rang"] for s in items], [1, 2, 3])
        self.assertEqual(items[1]["capacite_kg_h"], 3000)
        self.assertEqual(items[1]["duree_minutes"], 45)
        self.assertEqual(items[0]["motif_code"], "requested_time")

    def test_nearest_compatible_mill_ranks_before_earlier_distant_slot(self):
        self.book()
        items = self.recommend()["recommandations"]
        self.assertEqual([s["huilerie"].pk for s in items], [self.mill.pk, self.near.pk, self.far.pk])
        self.assertEqual(items[0]["attente_minutes"], 105)
        self.assertEqual(items[0]["motif_code"], "next_slot")

    def test_tie_uses_duration_then_capacity_then_stable_ids(self):
        self.near.position = self.mill.position
        self.near.save()
        self.assertEqual(self.recommend()["recommandations"][0]["huilerie"].pk, self.near.pk)
        self.line.capacite_kg_h = 2100  # Même durée arrondie de 60 minutes, capacité supérieure.
        self.line.save()
        for _ in range(2):
            self.assertEqual(self.recommend()["recommandations"][0]["huilerie"].pk, self.mill.pk)

    def test_initial_mill_exclusion_radius_and_limit(self):
        items = self.recommend(huilerie_initiale_id=self.mill.pk, rayon_km=1.5, limite=1)["recommandations"]
        self.assertEqual([s["huilerie"].pk for s in items], [self.near.pk])
        self.assertEqual(len(self.recommend(limite=1)["recommandations"]), 1)

    def test_empty_results_offer_only_unverified_search_adjustments(self):
        result = self.recommend(huilerie_initiale_id=self.mill.pk, rayon_km=.1, attente_max_minutes=0)
        self.assertEqual(result["recommandations"], [])
        self.assertEqual([s["code"] for s in result["suggestions"]],
                         ["increase_radius", "increase_wait", "change_date"])
        for suggestion in result["suggestions"]:
            self.assertNotIn("debut_prevu", suggestion)

    def test_invalid_inputs_are_rejected_even_with_no_candidates(self):
        for changes in [{"quantite_kg": 0}, {"limite": True}, {"limite": 21},
                        {"attente_max_minutes": -1}, {"huilerie_initiale_id": True}]:
            with self.subTest(changes=changes), self.assertRaises(ValidationError):
                self.recommend(longitude=0, latitude=0, **changes)

    def test_missing_origin_is_rejected_and_numeric_radius_is_normalized(self):
        with self.assertRaises(ValidationError):
            self.recommend(longitude=None, latitude=None)
        result = self.recommend(rayon_km="0.1", huilerie_initiale_id=self.mill.pk)
        self.assertEqual(result["suggestions"][0]["rayon_km"], .2)

    def test_public_api_privacy_no_store_and_localized_explanations(self):
        client = APIClient()
        body = dict(longitude=10.76, latitude=34.74, quantite_kg="1500",
                    debut_prevu=self.start.isoformat(), huilerie_initiale_id=self.mill.pk)
        translations = []
        for language in ["fr", "ar", "en"]:
            response = client.post("/api/huileries/recommandations/", body, format="json",
                                   HTTP_ACCEPT_LANGUAGE=language)
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response["Cache-Control"], "no-store")
            items = response.data["recommandations"]
            self.assertEqual(items[0]["huilerie"]["id"], self.near.pk)
            translations.append(items[0]["motif"])
            for forbidden in ["proprietaire", "agriculteur", "reservations", "email"]:
                self.assertNotIn(forbidden, response.content.decode())
        self.assertEqual(len(set(translations)), 3)

    def test_api_rejects_naive_dates_invalid_bounds_and_boolean_integers(self):
        body = dict(longitude=10.76, latitude=34.74, quantite_kg="1500", debut_prevu=self.start.isoformat())
        for changes in [{"debut_prevu": self.start.replace(tzinfo=None).isoformat()},
                        {"longitude": True}, {"latitude": 91}, {"rayon_km": 0},
                        {"attente_max_minutes": True}, {"attente_max_minutes": 10081},
                        {"huilerie_initiale_id": 0}, {"limite": 21}]:
            with self.subTest(changes=changes):
                response = APIClient().post("/api/huileries/recommandations/", {**body, **changes}, format="json")
                self.assertEqual(response.status_code, 400)
                self.assertIn("errors", response.data)
