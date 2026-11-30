from datetime import timedelta
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.contrib.gis.geos import Point
from django.core.exceptions import ValidationError
from django.core import mail
from django.db import transaction
from django.test import SimpleTestCase, TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from mills.models import Huilerie, HuilerieMembre, Indisponibilite, LigneTrituration, PlageOuverture
from mills.recommendations import RecommendationService
from .alternatives import proposer_alternative
from .models import NotificationReservation, OperationTrituration, Reservation
from .notifications import notifier_incident_en_cours, notifier_transition
from .services import (annuler_reservation, confirmer_reservation, demarrer_trituration, refuser_reservation,
                       replanifier_reservation, signaler_replanification, terminer_trituration)
from .statistics import compteurs, fusionner, indicateurs, soustraire
from .tests import BookingFixtures


class NotificationEventTests(BookingFixtures, TestCase):
    @override_settings(EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend")
    def test_email_receipts_and_transitions_are_html_and_deduplicated_after_commit(self):
        mail.outbox = []
        with self.captureOnCommitCallbacks(execute=True):
            booking = self.book()
            confirmer_reservation(reservation_id=booking.pk, auteur=self.owner)
            booking.refresh_from_db()
            notifier_transition(booking, "en_attente", booking.historique.latest("pk"))
        self.assertEqual(len(mail.outbox), 3)
        self.assertCountEqual([message.to[0] for message in mail.outbox], [
            self.farmer.email, self.owner.email, self.farmer.email,
        ])
        self.assertTrue(all(message.alternatives and message.alternatives[0][1] == "text/html"
                            for message in mail.outbox))
        self.assertIn("ZITOUNET", mail.outbox[0].alternatives[0][0])

    @override_settings(EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend")
    def test_delivery_failure_does_not_abort_booking_or_log_recipient_content(self):
        mail.outbox = []
        with patch("django.core.mail.EmailMultiAlternatives.send", side_effect=OSError("SMTP rejected private@example.test")):
            with self.assertLogs("core.email", level="ERROR") as captured:
                with self.captureOnCommitCallbacks(execute=True):
                    booking = self.book()
        self.assertTrue(Reservation.objects.filter(pk=booking.pk).exists())
        self.assertEqual(len(captured.output), 2)
        self.assertNotIn("private@example.test", " ".join(captured.output))
        self.assertNotIn("SMTP rejected", " ".join(captured.output))

    def test_confirm_decline_cancel_and_reschedule_are_transactional_and_localized(self):
        booking = self.book()
        confirmer_reservation(reservation_id=booking.pk, auteur=self.owner)
        notice = booking.notifications.get(code="confirmation")
        self.assertEqual(notice.destinataire_id, self.farmer.pk)
        # Un même événement ne crée pas un deuxième message à son destinataire.
        booking.refresh_from_db()
        notifier_transition(booking, "en_attente", booking.historique.latest("pk"))
        self.assertEqual(booking.notifications.filter(code="confirmation").count(), 1)
        replanifier_reservation(reservation_id=booking.pk, auteur=self.farmer, debut_prevu=self.start + timedelta(hours=2))
        self.assertSetEqual(set(booking.notifications.filter(code="replanifiee").values_list("destinataire_id", flat=True)),
                            {self.farmer.pk, self.owner.pk})
        refuser_reservation(reservation_id=booking.pk, auteur=self.owner, motif="Refus de test")
        self.assertEqual(booking.notifications.get(code="refus").motif, "Refus de test")
        second = self.book()
        annuler_reservation(reservation_id=second.pk, auteur=self.farmer)
        self.assertEqual(second.notifications.filter(code="annulation").count(), 2)
        client = APIClient(); client.force_authenticate(self.farmer)
        messages = [client.get("/api/notifications/", HTTP_ACCEPT_LANGUAGE=lang).data["results"][0]["message"]
                    for lang in ("fr", "ar", "en")]
        self.assertEqual(len(set(messages)), 3)

    def test_outer_rollback_and_failed_transition_leave_no_notification(self):
        booking = self.book()
        with self.assertRaises(RuntimeError), transaction.atomic():
            confirmer_reservation(reservation_id=booking.pk, auteur=self.owner)
            raise RuntimeError("Rollback transaction test")
        self.assertFalse(NotificationReservation.objects.exists())
        booking.refresh_from_db(); self.assertEqual(booking.statut, "en_attente")
        with self.assertRaises(ValidationError):
            confirmer_reservation(reservation_id=booking.pk, auteur=self.farmer)
        self.assertFalse(NotificationReservation.objects.exists())

    def test_running_incident_deduplicates_recipients_and_retries(self):
        booking = self.book()
        incident = Indisponibilite.objects.create(ligne=self.line, debut=self.start, fin=self.start + timedelta(hours=1),
                                                nature="panne", motif="Test")
        for _ in range(2):
            notifier_incident_en_cours(booking, self.mill, "Panne de test", incident)
        self.assertEqual(booking.notifications.count(), 2)
        incident.fin += timedelta(hours=1); incident.save()
        notifier_incident_en_cours(booking, self.mill, "Prolongation de test", incident)
        self.assertEqual(booking.notifications.count(), 4)


class IntervalTests(SimpleTestCase):
    def test_union_and_subtraction_do_not_double_count_overlaps(self):
        self.assertEqual(fusionner([(1, 5), (3, 8), (8, 9), (12, 13), (7, 7)]), [(1, 9), (12, 13)])
        self.assertEqual(soustraire([(1, 5), (3, 10)], [(0, 2), (4, 6), (5, 7), (9, 12)]), [(2, 4), (7, 9)])


class IndicatorTests(BookingFixtures, TestCase):
    def setUp(self):
        super().setUp()
        self.opening.debut = self.start; self.opening.fin = self.start + timedelta(hours=10); self.opening.save()
        self.client = APIClient(); self.client.force_authenticate(self.owner)

    def report(self, user=None, **extra):
        return indicateurs(utilisateur=user or self.owner, debut=self.start,
                           fin=self.start + timedelta(hours=10), **extra)

    def test_occupation_unions_openings_subtracts_closures_and_breakdowns(self):
        self.book()
        PlageOuverture.objects.create(huilerie=self.mill, debut=self.start + timedelta(hours=2), fin=self.start + timedelta(hours=6))
        PlageOuverture.objects.create(huilerie=self.mill, debut=self.start + timedelta(minutes=30),
                                     fin=self.start + timedelta(minutes=60), statut="fermee")
        Indisponibilite.objects.create(ligne=self.line, debut=self.start + timedelta(minutes=45),
                                      fin=self.start + timedelta(minutes=90), nature="panne", motif="Test")
        result = self.report()
        self.assertEqual(result["occupation"]["minutes_disponibles"], 540)
        self.assertEqual(result["occupation"]["minutes_reservees"], 45)
        self.assertEqual(result["occupation"]["taux_pct"], 8.33)
        self.assertEqual(result["pannes"]["minutes_indisponibles"], 45)

    def test_expired_holds_do_not_occupy_capacity_or_mutate_on_read(self):
        booking = self.book()
        Reservation.objects.filter(pk=booking.pk).update(expire_le=timezone.now() - timedelta(seconds=1))
        self.assertEqual(self.report()["occupation"]["minutes_reservees"], 0)
        booking.refresh_from_db(); self.assertEqual(booking.statut, "en_attente")

    def test_cancelled_bookings_do_not_occupy_capacity(self):
        booking = self.book()
        annuler_reservation(reservation_id=booking.pk, auteur=self.farmer)
        self.assertEqual(self.report()["par_statut"], {"annulee": 1})
        self.assertEqual(self.report()["occupation"]["minutes_reservees"], 0)

    def test_capacity_adds_lines_and_breakdown_minutes_are_unioned_per_line(self):
        LigneTrituration.objects.create(huilerie=self.mill, nom="Deuxième", capacite_kg_h=1000)
        for offset in [0, 30]:
            Indisponibilite.objects.create(ligne=self.line, debut=self.start + timedelta(minutes=offset),
                                          fin=self.start + timedelta(minutes=offset + 60), nature="panne", motif="Test")
        result = self.report()
        self.assertEqual(result["occupation"]["minutes_disponibles"], 1110)
        self.assertEqual(result["pannes"]["nombre"], 2)
        self.assertEqual(result["pannes"]["minutes_indisponibles"], 90)

    def test_completed_operation_compares_same_planned_and_actual_rows_and_checks_end_period(self):
        booking = self.book()
        confirmer_reservation(reservation_id=booking.pk, auteur=self.owner)
        with patch("django.utils.timezone.now", return_value=self.start):
            demarrer_trituration(reservation_id=booking.pk, auteur=self.owner)
        end = self.start + timedelta(minutes=90)
        with patch("django.utils.timezone.now", return_value=end):
            terminer_trituration(reservation_id=booking.pk, auteur=self.owner, quantite_reelle_kg="1475.50")
            result = self.report()
            self.assertEqual(result["operations_terminees"], 1)
            self.assertEqual(result["quantite_traitee_kg"], 1475.50)
            self.assertEqual(result["durees"]["prevues_moyenne_minutes"], 105)
            self.assertEqual(result["durees"]["reelles_moyenne_minutes"], 90)
            outside = indicateurs(utilisateur=self.owner, debut=end, fin=end + timedelta(hours=1))
            self.assertEqual(outside["operations_terminees"], 1)  # début inclus
            before = indicateurs(utilisateur=self.owner, debut=end - timedelta(hours=1), fin=end)
            self.assertEqual(before["operations_terminees"], 0)  # fin exclue
        # Une date réelle future n'est pas une observation terminée aujourd'hui.
        self.assertEqual(self.report()["operations_terminees"], 0)

    def test_missing_means_and_zero_capacity_are_null_not_zero(self):
        self.opening.active = False; self.opening.save()
        result = self.report()
        self.assertIsNone(result["durees"]["reelles_moyenne_minutes"])
        self.assertIsNone(result["occupation"]["taux_pct"])
        self.assertEqual(result["occupation"]["minutes_disponibles"], 0)

    def test_farmer_and_outsider_cannot_read_other_bookings_capacity_or_incidents(self):
        self.book()
        Indisponibilite.objects.create(ligne=self.line, debut=self.start, fin=self.start + timedelta(hours=1), nature="panne", motif="Test")
        farmer = self.report(self.farmer)
        self.assertEqual(farmer["reservations"], 1)
        self.assertFalse(farmer["occupation"]["accessible"])
        self.assertEqual(farmer["pannes"]["nombre"], 0)
        outsider = get_user_model().objects.create_user(username="report-outsider", email="outsider@example.test")
        self.assertEqual(self.report(outsider)["reservations"], 0)

    def test_demo_bookings_and_mills_are_excluded_unless_explicitly_requested(self):
        self.book(origine_donnees="fictive")
        self.assertEqual(self.report()["reservations"], 0)
        self.assertEqual(self.report(inclure_fictives=True)["reservations"], 1)
        counts = compteurs(utilisateur=self.owner, bookings=Reservation.objects.all())
        self.assertEqual(counts["provenance"]["reservations_fictives_exclues"], 1)
        self.mill.origine_donnees = "fictive"; self.mill.save()
        self.assertEqual(self.report()["huileries_actives_accessibles"], 0)
        self.assertEqual(self.report(inclure_fictives=True)["huileries_actives_accessibles"], 1)

    def test_new_booking_on_a_fictional_mill_inherits_that_origin(self):
        self.mill.origine_donnees = "fictive"; self.mill.save()
        booking = self.book()
        self.assertEqual(booking.origine_donnees, "fictive")
        self.assertEqual(self.report()["reservations"], 0)

    def test_counter_service_rescopes_a_queryset_to_the_current_actor(self):
        self.book()
        outsider = get_user_model().objects.create_user(username="counter-outsider", email="outsider@example.test")
        result = compteurs(utilisateur=outsider, bookings=Reservation.objects.all())
        self.assertEqual(result["reservations"], 0)
        self.assertEqual(result["provenance"]["reservations_non_verifiees"], 0)

    def test_period_filters_are_strict_bounded_timezone_aware_and_private(self):
        base = "/api/indicateurs/"
        for query in ["debut=2027-01-01T00:00:00Z", "debut=2027-01-01T00:00:00&fin=2027-02-01T00:00:00Z",
                      "debut=2027-02-01T00:00:00Z&fin=2027-01-01T00:00:00Z",
                      "debut=2027-01-01T00:00:00Z&fin=2029-01-01T00:00:00Z", "huilerie_id=-1", "agriculteur_id=1"]:
            self.assertEqual(self.client.get(base + '?' + query).status_code, 400)
        response = self.client.get(base)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response["Cache-Control"], "no-store")
        self.assertEqual(response.data["periode"]["debut"].day, 1)
        self.client.force_authenticate(None)
        self.assertEqual(self.client.get(base).status_code, 403)

    def test_resolved_and_cancelled_incidents_do_not_overstate_downtime(self):
        Indisponibilite.objects.create(ligne=self.line, debut=self.start, fin=self.start + timedelta(hours=3),
                                      resolue_le=self.start + timedelta(minutes=30), nature="panne", motif="Test")
        Indisponibilite.objects.create(ligne=self.line, debut=self.start, fin=self.start + timedelta(hours=3),
                                      annulee=True, nature="panne", motif="Test")
        result = self.report()
        self.assertEqual(result["pannes"]["minutes_indisponibles"], 30)
        self.assertEqual(result["pannes"]["nombre"], 1)


class AlternativeTests(BookingFixtures, TestCase):
    def setUp(self):
        super().setUp()
        self.mill.position = Point(10.76, 34.74, srid=4326); self.mill.save()
        target = Huilerie.objects.create(proprietaire=self.owner, nom="[TEST] Alternative", adresse="Sfax", gouvernorat="Sfax",
                                         statut="active", position=Point(10.77, 34.75, srid=4326))
        self.target_line = LigneTrituration.objects.create(huilerie=target, nom="[TEST] Autre ligne", capacite_kg_h=1000)
        PlageOuverture.objects.create(huilerie=target, debut=self.start, fin=self.start + timedelta(hours=10))
        self.booking = self.book()
        signaler_replanification(reservation_id=self.booking.pk, auteur=self.owner, motif="Test")

    def propose(self, actor=None):
        return proposer_alternative(auteur=actor or self.farmer, reservation_id=self.booking.pk, debut_prevu=self.start)

    def test_proposal_is_checked_saved_once_and_does_not_reserve(self):
        notice = self.propose()
        self.assertEqual(notice.code, "alternative")
        self.assertEqual(notice.proposition["ligne_id"], self.target_line.pk)
        self.assertEqual(self.propose().pk, notice.pk)
        self.assertEqual(Reservation.objects.count(), 1)
        self.booking.refresh_from_db(); self.assertEqual(self.booking.statut, "a_replanifier")
        self.assertEqual(notice.destinataire_id, self.farmer.pk)

    def test_missing_location_and_no_result_leave_no_proposal(self):
        self.target_line.active = False; self.target_line.save()
        with self.assertRaises(ValidationError) as caught:
            self.propose()
        self.assertEqual(caught.exception.code, "no_alternative")
        self.mill.position = None; self.mill.save()
        with self.assertRaises(ValidationError) as caught:
            self.propose()
        self.assertEqual(caught.exception.code, "missing_location")
        self.assertFalse(self.booking.notifications.filter(code="alternative").exists())

    def test_state_change_during_search_prevents_stale_proposal(self):
        original = RecommendationService.recommander

        def search(**kwargs):
            result = original(**kwargs)
            annuler_reservation(reservation_id=self.booking.pk, auteur=self.farmer)
            return result

        with patch.object(RecommendationService, "recommander", side_effect=search), self.assertRaises(ValidationError) as caught:
            self.propose()
        self.assertEqual(caught.exception.code, "stale_booking")
        self.assertFalse(self.booking.notifications.filter(code="alternative").exists())

    def test_ownership_change_during_search_revokes_the_original_owner_permission(self):
        original = RecommendationService.recommander
        other = get_user_model().objects.create_user(username="new-proposal-owner", email="new@example.test", role="proprietaire")

        def search(**kwargs):
            result = original(**kwargs)
            Huilerie.objects.filter(pk=self.mill.pk).update(proprietaire=other)
            return result

        with patch.object(RecommendationService, "recommander", side_effect=search), self.assertRaises(ValidationError) as caught:
            self.propose(self.owner)
        self.assertEqual(caught.exception.code, "permission_denied")
        self.assertFalse(self.booking.notifications.filter(code="alternative").exists())

    def test_a_non_fictional_booking_does_not_receive_a_demo_mill_proposal(self):
        Huilerie.objects.filter(pk=self.target_line.huilerie_id).update(origine_donnees="fictive")
        with self.assertRaises(ValidationError) as caught:
            self.propose()
        self.assertEqual(caught.exception.code, "no_alternative")

    def test_agent_can_read_but_cannot_propose_and_csrf_is_required(self):
        agent = get_user_model().objects.create_user(username="proposal-agent", email="agent@example.test", role="agent")
        HuilerieMembre.objects.create(huilerie=self.mill, utilisateur=agent, role_local="agent")
        with self.assertRaises(ValidationError):
            self.propose(agent)
        url = f"/api/reservations/{self.booking.pk}/alternatives/"
        client = APIClient(enforce_csrf_checks=True); client.force_login(self.farmer)
        body = {"debut_prevu": self.start.isoformat()}
        self.assertEqual(client.post(url, body, format="json").status_code, 403)
        token = client.get("/api/auth/session/").data["csrfToken"]
        response = client.post(url, body, format="json", HTTP_X_CSRFTOKEN=token)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response["Cache-Control"], "no-store")
        self.assertEqual(response.data["proposition"]["huilerie_id"], self.target_line.huilerie_id)

    def test_invalid_input_and_outside_scope_are_rejected(self):
        client = APIClient(); client.force_authenticate(self.farmer)
        url = f"/api/reservations/{self.booking.pk}/alternatives/"
        for extra in [{"rayon_km": float("inf")}, {"attente_max_minutes": -1}, {"destinataire_id": self.owner.pk}]:
            # JSON interdit Infinity : envoyer cette valeur comme chaîne pour vérifier le serializer.
            extra = {k: "Infinity" if v == float("inf") else v for k, v in extra.items()}
            self.assertEqual(client.post(url, {"debut_prevu": self.start.isoformat(), **extra}, format="json").status_code, 400)
        outsider = get_user_model().objects.create_user(username="proposal-outsider", email="other@example.test")
        client.force_authenticate(outsider)
        self.assertEqual(client.post(url, {"debut_prevu": self.start.isoformat()}, format="json").status_code, 404)
