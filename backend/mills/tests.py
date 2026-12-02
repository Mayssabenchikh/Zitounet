from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Barrier
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.contrib.auth.models import AnonymousUser
from django.core.exceptions import ValidationError
from django.db import close_old_connections, connection
from django.test import TestCase, TransactionTestCase
from django.utils import timezone, translation

from accounts.permissions import can_manage_mill, can_operate_mill
from bookings.models import NotificationReservation, Reservation
from bookings.notifications import marquer_notification_lue, notifications_utilisateur
from bookings.services import confirmer_reservation, demarrer_trituration, replanifier_reservation
from bookings.tests import BookingFixtures
from .models import Huilerie, HuilerieMembre, Indisponibilite, LigneTrituration, PlageOuverture
from .services import (
    annuler_indisponibilite, creer_huilerie, creer_ligne, declarer_indisponibilite,
    definir_plage_ouverture, habiliter_membre, modifier_huilerie, modifier_ligne,
    modifier_plage_ouverture, prolonger_indisponibilite, resoudre_indisponibilite,
    retirer_plage_ouverture, revoquer_membre, transferer_huilerie,
    verifier_disponibilite_ligne,
)


class MillFixtures(BookingFixtures):
    def setUp(self):
        super().setUp()
        users = get_user_model().objects
        self.agent = users.create_user(username="agent", email="agent@example.test", role="agent")
        self.outsider = users.create_user(
            username="outside", email="outside@example.test", role="proprietaire",
        )
        self.admin = users.create_user(username="admin", email="admin@example.test", role="admin")
        self.membership = HuilerieMembre.objects.create(
            huilerie=self.mill, utilisateur=self.agent, role_local="agent",
        )

    def incident(self, **changes):
        arguments = dict(auteur=self.owner, ligne_id=self.line.pk, debut=self.start,
                         fin=self.start + timedelta(hours=2), motif="Moteur en panne")
        arguments.update(changes)
        return declarer_indisponibilite(**arguments)

    def available(self, **changes):
        arguments = dict(ligne_id=self.line.pk, quantite_kg=1500, debut_prevu=self.start)
        arguments.update(changes)
        return verifier_disponibilite_ligne(**arguments)

    def grant_manager(self):
        return habiliter_membre(auteur=self.owner, huilerie_id=self.mill.pk,
                                utilisateur_id=self.agent.pk, role_local="gestionnaire")

    def confirm(self, booking):
        return confirmer_reservation(reservation_id=booking.pk, auteur=self.owner)


class MillManagementTests(MillFixtures, TestCase):
    def test_owner_creation_is_draft_and_admin_can_assign_owner(self):
        mill = creer_huilerie(auteur=self.owner, nom=" Nouvelle ", adresse="Sfax",
                             gouvernorat="Sfax", telephone="")
        self.assertEqual(mill.nom, "Nouvelle")
        self.assertEqual(mill.statut, "brouillon")
        self.assertEqual(mill.proprietaire, self.owner)
        mill = creer_huilerie(auteur=self.admin, proprietaire_id=self.owner.pk,
                             nom="Autre", adresse="Sfax", gouvernorat="Sfax")
        self.assertEqual(mill.proprietaire, self.owner)

    def test_creation_requires_owner_role_and_cannot_impersonate_another_owner(self):
        for user in [self.farmer, self.agent, AnonymousUser()]:
            with self.subTest(user=str(user)), self.assertRaises(ValidationError):
                creer_huilerie(auteur=user, nom="Test", adresse="Sfax", gouvernorat="Sfax")
        with self.assertRaises(ValidationError):
            creer_huilerie(auteur=self.owner, proprietaire_id=self.outsider.pk,
                           nom="Test", adresse="Sfax", gouvernorat="Sfax")

    def test_local_manager_can_edit_but_cannot_grant_permissions_or_transfer(self):
        self.grant_manager()
        result = modifier_huilerie(auteur=self.agent, huilerie_id=self.mill.pk, nom="Nouveau nom")
        self.assertEqual(result.nom, "Nouveau nom")
        with self.assertRaises(ValidationError):
            habiliter_membre(auteur=self.agent, huilerie_id=self.mill.pk,
                            utilisateur_id=self.outsider.pk, role_local="gestionnaire")
        with self.assertRaises(ValidationError):
            transferer_huilerie(auteur=self.agent, huilerie_id=self.mill.pk,
                               proprietaire_id=self.outsider.pk)

    def test_outsiders_and_plain_staff_are_not_managers(self):
        self.outsider.is_staff = True
        self.outsider.save()
        for user in [self.outsider, self.farmer, self.agent]:
            with self.subTest(user=str(user)), self.assertRaises(ValidationError):
                modifier_huilerie(auteur=user, huilerie_id=self.mill.pk, nom="Interdit")

    def test_field_whitelist_and_validation(self):
        for changes in [{"proprietaire_id": self.outsider.pk}, {"statut": "invented"},
                        {"nom": " "}, {"adresse": 42}, {"telephone": "1" * 21}]:
            with self.subTest(changes=changes), self.assertRaises(ValidationError):
                modifier_huilerie(auteur=self.owner, huilerie_id=self.mill.pk, **changes)
        self.mill.refresh_from_db()
        self.assertEqual(self.mill.statut, "active")

    def test_suspension_replans_and_reactivation_does_not_restore_bookings(self):
        booking = self.book()
        self.confirm(booking)
        modifier_huilerie(auteur=self.owner, huilerie_id=self.mill.pk, statut="suspendue")
        booking.refresh_from_db()
        self.assertEqual(booking.statut, "a_replanifier")
        self.assertEqual(booking.notifications.get(code="replanification").destinataire, self.farmer)
        self.assertFalse(self.available()["disponible"])
        modifier_huilerie(auteur=self.owner, huilerie_id=self.mill.pk, statut="active")
        booking.refresh_from_db()
        self.assertEqual(booking.statut, "a_replanifier")

    def test_owner_transfer_removes_old_ownership_permissions(self):
        transferer_huilerie(auteur=self.owner, huilerie_id=self.mill.pk, proprietaire_id=self.outsider.pk)
        self.mill.refresh_from_db()
        self.assertFalse(can_manage_mill(self.owner, self.mill))
        self.assertTrue(can_manage_mill(self.outsider, self.mill))
        with self.assertRaises(ValidationError):
            modifier_huilerie(auteur=self.owner, huilerie_id=self.mill.pk, nom="Interdit")
        with self.assertRaises(ValidationError):
            transferer_huilerie(auteur=self.outsider, huilerie_id=self.mill.pk,
                               proprietaire_id=self.farmer.pk)

    def test_membership_grant_revoke_and_regrant_preserve_row(self):
        membership = habiliter_membre(auteur=self.owner, huilerie_id=self.mill.pk,
                                      utilisateur_id=self.agent.pk, role_local="agent", peut_signaler_panne=True)
        self.assertEqual(membership.pk, self.membership.pk)
        self.assertTrue(can_operate_mill(self.agent, self.mill))
        revoquer_membre(auteur=self.owner, huilerie_id=self.mill.pk, utilisateur_id=self.agent.pk)
        self.assertFalse(can_operate_mill(self.agent, self.mill))
        self.grant_manager()
        self.assertEqual(HuilerieMembre.objects.filter(utilisateur=self.agent).count(), 1)
        self.assertTrue(can_manage_mill(self.agent, self.mill))

    def test_farmer_and_owner_cannot_be_added_as_redundant_members(self):
        for user in [self.farmer, self.owner]:
            with self.subTest(user=user.pk), self.assertRaises(ValidationError):
                habiliter_membre(auteur=self.owner, huilerie_id=self.mill.pk,
                                utilisateur_id=user.pk, role_local="agent")

    def test_line_creation_capacity_validation_and_permissions(self):
        line = creer_ligne(auteur=self.owner, huilerie_id=self.mill.pk, nom="Ligne 2", capacite_kg_h=2000)
        self.assertEqual(line.capacite_kg_h, 2000)
        for capacity in [0, -1, True, "1000", 1.5, 2**40]:
            with self.subTest(capacity=capacity), self.assertRaises(ValidationError):
                creer_ligne(auteur=self.owner, huilerie_id=self.mill.pk, nom="Invalide", capacite_kg_h=capacity)
        with self.assertRaises(ValidationError):
            creer_ligne(auteur=self.agent, huilerie_id=self.mill.pk, nom="Interdit", capacite_kg_h=1000)

    def test_capacity_change_requires_explicit_rescheduling(self):
        booking = self.book()
        self.confirm(booking)
        modifier_ligne(auteur=self.owner, ligne_id=self.line.pk, capacite_kg_h=2000)
        booking.refresh_from_db()
        self.assertEqual(booking.statut, "a_replanifier")
        self.assertEqual(booking.fin_prevue - booking.debut_prevu, timedelta(minutes=105))
        result = replanifier_reservation(reservation_id=booking.pk, auteur=self.farmer, debut_prevu=self.start)
        self.assertEqual(result.fin_prevue - result.debut_prevu, timedelta(minutes=60))

    def test_renaming_line_does_not_replan(self):
        booking = self.book()
        modifier_ligne(auteur=self.owner, ligne_id=self.line.pk, nom="Nouveau nom")
        booking.refresh_from_db()
        self.assertEqual(booking.statut, "en_attente")
        self.assertEqual(booking.historique.count(), 1)

    def test_line_reactivation_requires_current_incidents_to_be_resolved(self):
        incident = self.incident(debut=timezone.now() - timedelta(minutes=1))
        modifier_ligne(auteur=self.owner, ligne_id=self.line.pk, active=False)
        with self.assertRaises(ValidationError):
            modifier_ligne(auteur=self.owner, ligne_id=self.line.pk, active=True)
        resoudre_indisponibilite(auteur=self.owner, indisponibilite_id=incident.pk, resolution="Moteur réparé")
        line = modifier_ligne(auteur=self.owner, ligne_id=self.line.pk, active=True)
        self.assertTrue(line.active)


class OpeningTests(MillFixtures, TestCase):
    def test_closure_replans_only_overlapping_bookings(self):
        first = self.book()
        other = self.book(debut_prevu=self.start + timedelta(hours=3))
        definir_plage_ouverture(auteur=self.owner, huilerie_id=self.mill.pk,
                               debut=self.start, fin=first.fin_prevue, statut="fermee", motif="Fermeture exceptionnelle")
        first.refresh_from_db()
        other.refresh_from_db()
        self.assertEqual(first.statut, "a_replanifier")
        self.assertEqual(other.statut, "en_attente")
        self.assertEqual(self.available()["code"], "mill_closed")

    def test_closure_exactly_at_end_does_not_affect_booking(self):
        booking = self.book()
        definir_plage_ouverture(auteur=self.owner, huilerie_id=self.mill.pk,
                               debut=booking.fin_prevue, fin=booking.fin_prevue + timedelta(hours=1),
                               statut="fermee", motif="Fermeture")
        booking.refresh_from_db()
        self.assertEqual(booking.statut, "en_attente")

    def test_closure_requires_reason_and_valid_aware_period(self):
        for start, end in [(self.start, self.start), (None, self.start),
                           (timezone.make_naive(self.start), self.start + timedelta(hours=1))]:
            with self.subTest(start=start), self.assertRaises(ValidationError):
                definir_plage_ouverture(auteur=self.owner, huilerie_id=self.mill.pk,
                                       debut=start, fin=end, statut="fermee", motif="Fermeture")
        with self.assertRaises(ValidationError):
            definir_plage_ouverture(auteur=self.owner, huilerie_id=self.mill.pk,
                                   debut=self.start, fin=self.start + timedelta(hours=1), statut="fermee")

    def test_shortening_opening_replans_without_changing_reserved_dates(self):
        booking = self.book()
        modifier_plage_ouverture(auteur=self.owner, plage_id=self.opening.pk,
                                fin=self.start + timedelta(minutes=90))
        booking.refresh_from_db()
        self.assertEqual(booking.statut, "a_replanifier")
        self.assertEqual(booking.fin_prevue, self.start + timedelta(minutes=105))

    def test_alternative_opening_preserves_coverage(self):
        booking = self.book()
        definir_plage_ouverture(auteur=self.owner, huilerie_id=self.mill.pk,
                               debut=self.start, fin=self.start + timedelta(hours=4))
        retirer_plage_ouverture(auteur=self.owner, plage_id=self.opening.pk)
        booking.refresh_from_db()
        self.assertEqual(booking.statut, "en_attente")
        self.opening.refresh_from_db()
        self.assertFalse(self.opening.active)

    def test_removing_only_opening_replans_and_preserves_row(self):
        booking = self.book()
        retirer_plage_ouverture(auteur=self.owner, plage_id=self.opening.pk)
        booking.refresh_from_db()
        self.assertEqual(booking.statut, "a_replanifier")
        self.assertTrue(PlageOuverture.objects.filter(pk=self.opening.pk).exists())
        self.assertEqual(self.available()["code"], "outside_opening")

    def test_removing_closure_releases_slot_without_restoring_previous_booking(self):
        booking = self.book()
        closure = definir_plage_ouverture(auteur=self.owner, huilerie_id=self.mill.pk,
                                          debut=self.start, fin=self.start + timedelta(hours=2),
                                          statut="fermee", motif="Fermeture")
        retirer_plage_ouverture(auteur=self.owner, plage_id=closure.pk)
        self.assertTrue(self.available()["disponible"])
        booking.refresh_from_db()
        self.assertEqual(booking.statut, "a_replanifier")


class IncidentTests(MillFixtures, TestCase):
    def test_breakdown_preserves_history_replans_and_notifies(self):
        booking = self.book()
        self.confirm(booking)
        with self.captureOnCommitCallbacks(execute=True):
            incident = self.incident()
        booking.refresh_from_db()
        self.assertEqual(booking.statut, "a_replanifier")
        self.assertIsNone(booking.expire_le)
        self.assertEqual(booking.historique.count(), 3)
        history = booking.historique.first()
        self.assertEqual(history.ancien_statut, "confirmee")
        self.assertEqual(history.auteur, self.owner)
        self.assertEqual(history.motif, "Moteur en panne")
        # S3 : pas de notif agriculteur immédiate ; proposition au propriétaire.
        self.assertFalse(booking.notifications.filter(code="panne", destinataire=self.farmer).exists())
        notice = booking.notifications.get(code="proposition_replanification")
        self.assertEqual(notice.destinataire, self.owner)
        self.assertEqual(notice.indisponibilite, incident)
        self.assertEqual(self.available()["code"], "line_unavailable")

    def test_other_lines_and_nonoverlapping_bookings_are_unchanged(self):
        target = LigneTrituration.objects.create(huilerie=self.mill, nom="Autre", capacite_kg_h=1000)
        other_line_booking = self.book(ligne_id=target.pk)
        later = self.book(debut_prevu=self.start + timedelta(hours=3))
        self.incident()
        for booking in [other_line_booking, later]:
            booking.refresh_from_db()
            self.assertEqual(booking.statut, "en_attente")
        self.assertEqual(self.available(debut_prevu=self.start + timedelta(hours=3))["code"], "slot_conflict")
        self.assertTrue(self.available(debut_prevu=self.start + timedelta(hours=5))["disponible"])

    def test_maintenance_window_does_not_disable_line_for_other_times(self):
        self.incident(nature="maintenance")
        self.line.refresh_from_db()
        self.assertTrue(self.line.active)
        self.assertFalse(self.available()["disponible"])
        self.assertTrue(self.available(debut_prevu=self.start + timedelta(hours=3))["disponible"])

    def test_expired_hold_is_expired_instead_of_replanned(self):
        booking = self.book()
        Reservation.objects.filter(pk=booking.pk).update(expire_le=timezone.now() - timedelta(seconds=1))
        self.incident()
        booking.refresh_from_db()
        self.assertEqual(booking.statut, "expiree")
        self.assertFalse(booking.notifications.exists())

    def test_agent_needs_explicit_permission_and_cannot_declare_maintenance(self):
        with self.assertRaises(ValidationError):
            self.incident(auteur=self.agent)
        habiliter_membre(auteur=self.owner, huilerie_id=self.mill.pk, utilisateur_id=self.agent.pk,
                        role_local="agent", peut_signaler_panne=True)
        incident = self.incident(auteur=self.agent)
        self.assertEqual(incident.declaree_par, self.agent)
        with self.assertRaises(ValidationError):
            self.incident(auteur=self.agent, nature="maintenance")
        revoquer_membre(auteur=self.owner, huilerie_id=self.mill.pk, utilisateur_id=self.agent.pk)
        with self.assertRaises(ValidationError):
            self.incident(auteur=self.agent)

    def test_agent_cannot_resolve_incidents_without_management_permission(self):
        incident = self.incident(debut=timezone.now() - timedelta(minutes=1))
        with self.assertRaises(ValidationError):
            resoudre_indisponibilite(auteur=self.agent, indisponibilite_id=incident.pk, resolution="Réparé")

    def test_early_repair_preserves_original_end_and_frees_future_slots(self):
        now = timezone.now()
        self.opening.debut = now - timedelta(hours=2)
        self.opening.save()
        incident = self.incident(debut=now - timedelta(hours=1), fin=now + timedelta(hours=4))
        future = now + timedelta(hours=1)
        self.assertFalse(self.available(debut_prevu=future)["disponible"])
        repaired = resoudre_indisponibilite(auteur=self.owner, indisponibilite_id=incident.pk, resolution="Pièce remplacée")
        self.assertEqual(repaired.fin, now + timedelta(hours=4))
        self.assertLess(repaired.fin_effective, repaired.fin)
        self.assertTrue(self.available(debut_prevu=future)["disponible"])
        self.assertTrue(Indisponibilite.objects.chevauchant(now - timedelta(minutes=30), now).exists())
        self.assertFalse(Indisponibilite.objects.a_linstant(repaired.resolue_le).exists())
        self.assertEqual(repaired.cloturee_par, self.owner)

    def test_future_incident_is_cancelled_without_automatic_reconfirmation(self):
        booking = self.book()
        with self.captureOnCommitCallbacks(execute=True):
            incident = self.incident()
        with self.assertRaises(ValidationError):
            resoudre_indisponibilite(auteur=self.owner, indisponibilite_id=incident.pk, resolution="Réparé")
        annuler_indisponibilite(auteur=self.owner, indisponibilite_id=incident.pk, motif="Erreur de planning")
        self.assertTrue(self.available()["disponible"])
        booking.refresh_from_db()
        self.assertEqual(booking.statut, "a_replanifier")
        self.assertTrue(booking.notifications.filter(code="proposition_replanification").exists())

    def test_started_incident_cannot_be_cancelled_and_repair_cannot_be_repeated(self):
        incident = self.incident(debut=timezone.now() - timedelta(minutes=1))
        with self.assertRaises(ValidationError):
            annuler_indisponibilite(auteur=self.owner, indisponibilite_id=incident.pk, motif="Erreur")
        resoudre_indisponibilite(auteur=self.owner, indisponibilite_id=incident.pk, resolution="Réparé")
        with self.assertRaises(ValidationError):
            resoudre_indisponibilite(auteur=self.owner, indisponibilite_id=incident.pk, resolution="Réparé")

    def test_extension_replans_newly_affected_bookings(self):
        with self.captureOnCommitCallbacks(execute=True):
            incident = self.incident()
        booking = self.book(debut_prevu=self.start + timedelta(hours=3))
        with self.captureOnCommitCallbacks(execute=True):
            prolonger_indisponibilite(auteur=self.owner, indisponibilite_id=incident.pk,
                                     fin=self.start + timedelta(hours=5))
        booking.refresh_from_db()
        self.assertEqual(booking.statut, "a_replanifier")
        self.assertEqual(
            booking.notifications.filter(code="proposition_replanification").latest("pk").indisponibilite,
            incident,
        )

    def test_incident_history_and_notifications_are_atomic(self):
        booking = self.book()
        self.confirm(booking)
        # S3 : la transition silencieuse n'appelle plus notifier ; on force l'échec
        # sur l'écriture d'historique pour vérifier l'atomicité de l'impact.
        with patch("bookings.services._history", side_effect=RuntimeError("failure")):
            with self.assertRaises(RuntimeError):
                self.incident()
        booking.refresh_from_db()
        self.assertEqual(booking.statut, "confirmee")
        self.assertEqual(booking.historique.count(), 2)
        self.assertFalse(Indisponibilite.objects.exists())
        self.assertEqual(list(NotificationReservation.objects.values_list("code", flat=True)), ["confirmation"])

    def test_incident_during_overtime_interrupts_and_asks_reschedule(self):
        booking = self.book()
        self.confirm(booking)
        with patch("bookings.services.timezone.now", return_value=self.start):
            demarrer_trituration(reservation_id=booking.pk, auteur=self.agent)
        now = self.start + timedelta(hours=3)
        with patch("mills.services.timezone.now", return_value=now):
            with patch("bookings.services.timezone.now", return_value=now):
                self.incident(debut=now, fin=now + timedelta(hours=1))
        booking.refresh_from_db()
        self.assertEqual(booking.statut, "a_replanifier")
        self.assertEqual(booking.operation.debut_reel, self.start)
        self.assertEqual(booking.operation.fin_reelle, now)
        self.assertIn("Interrompue", booking.operation.observation)
        self.assertEqual(booking.notifications.filter(code="incident_en_cours").count(), 2)
        self.assertSetEqual(set(booking.notifications.filter(code="incident_en_cours").values_list("destinataire_id", flat=True)),
                            {self.farmer.pk, self.owner.pk})
        self.assertTrue(booking.notifications.filter(destinataire=self.farmer, code="panne").exists())


class AvailabilityAndNotificationTests(MillFixtures, TestCase):
    def test_availability_uses_booking_engine_and_does_not_create_reservation(self):
        result = self.available()
        self.assertTrue(result["disponible"])
        self.assertEqual(result["fin_prevue"], self.start + timedelta(minutes=105))
        self.assertFalse(Reservation.objects.exists())
        self.book()
        self.assertEqual(self.available()["code"], "slot_conflict")

    def test_expired_holds_are_released_by_availability_check(self):
        booking = self.book()
        Reservation.objects.filter(pk=booking.pk).update(expire_le=timezone.now() - timedelta(seconds=1))
        self.assertTrue(self.available()["disponible"])
        booking.refresh_from_db()
        self.assertEqual(booking.statut, "expiree")

    def test_notifications_are_private_and_read_is_idempotent(self):
        booking = self.book()
        self.incident()
        self.assertEqual(notifications_utilisateur(utilisateur=self.farmer).count(), 1)
        self.assertFalse(notifications_utilisateur(utilisateur=self.outsider).exists())
        notice = booking.notifications.get()
        with self.assertRaises(ValidationError):
            marquer_notification_lue(utilisateur=self.outsider, notification_id=notice.pk)
        first = marquer_notification_lue(utilisateur=self.farmer, notification_id=notice.pk)
        second = marquer_notification_lue(utilisateur=self.farmer, notification_id=notice.pk)
        self.assertIsNotNone(first.lu_le)
        self.assertEqual(first.lu_le, second.lu_le)

    def test_notification_is_translated_at_read_time(self):
        self.book()
        self.incident()
        notice = NotificationReservation.objects.get()
        expected = {"fr": "Une panne", "en": "A breakdown", "ar": "عطل"}
        for language, fragment in expected.items():
            with self.subTest(language=language), translation.override(language):
                self.assertIn(fragment, str(notice.message))
                self.assertEqual(notice.code, "panne")
                self.assertEqual(notice.motif, "Moteur en panne")


class MillConcurrencyTests(MillFixtures, TransactionTestCase):
    def parallel(self, first, second):
        gate = Barrier(2)

        def attempt(function):
            close_old_connections()
            try:
                with connection.cursor() as cursor:
                    cursor.execute("SET lock_timeout = '5s'")
                gate.wait(timeout=10)
                try:
                    function()
                    return "ok"
                except ValidationError as error:
                    return error.code
            finally:
                connection.close()

        with ThreadPoolExecutor(max_workers=2) as pool:
            return list(pool.map(attempt, [first, second]))

    def test_breakdown_racing_booking_leaves_no_blocking_booking(self):
        results = self.parallel(self.book, self.incident)
        self.assertIn("ok", results)
        self.assertEqual(Indisponibilite.objects.count(), 1)
        self.assertFalse(Reservation.objects.filter(statut__in=["en_attente", "confirmee"]).exists())
        for booking in Reservation.objects.all():
            self.assertEqual(booking.statut, "a_replanifier")
            self.assertEqual(booking.historique.count(), 2)
            self.assertEqual(booking.notifications.count(), 1)

    def test_closure_racing_booking_leaves_no_blocking_booking(self):
        def close():
            definir_plage_ouverture(auteur=self.owner, huilerie_id=self.mill.pk,
                                   debut=self.start, fin=self.start + timedelta(hours=2),
                                   statut="fermee", motif="Fermeture")
        self.parallel(self.book, close)
        self.assertTrue(PlageOuverture.objects.filter(statut="fermee").exists())
        self.assertFalse(Reservation.objects.filter(statut__in=["en_attente", "confirmee"]).exists())

    def test_capacity_change_racing_booking_produces_consistent_duration(self):
        self.parallel(self.book, lambda: modifier_ligne(auteur=self.owner, ligne_id=self.line.pk, capacite_kg_h=2000))
        booking = Reservation.objects.get()
        if booking.statut == "en_attente":
            self.assertEqual(booking.fin_prevue - booking.debut_prevu, timedelta(minutes=60))
        else:
            self.assertEqual(booking.statut, "a_replanifier")
            self.assertEqual(booking.fin_prevue - booking.debut_prevu, timedelta(minutes=105))

    def test_repair_race_records_only_one_resolution(self):
        incident = self.incident(debut=timezone.now() - timedelta(minutes=1))
        def repair():
            resoudre_indisponibilite(auteur=self.owner, indisponibilite_id=incident.pk, resolution="Réparé")
        self.assertCountEqual(self.parallel(repair, repair), ["ok", "incident_closed"])
