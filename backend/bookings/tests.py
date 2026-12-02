from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from decimal import Decimal
from threading import Barrier
from io import StringIO
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.contrib.auth.models import AnonymousUser
from django.core.exceptions import ValidationError
from django.core.management import call_command
from django.db import IntegrityError, OperationalError, close_old_connections, connection, transaction
from django.test import SimpleTestCase, TestCase, TransactionTestCase, override_settings
from django.utils import timezone
from django.utils import translation

from mills.models import Huilerie, HuilerieMembre, Indisponibilite, LigneTrituration, PlageOuverture
from .models import HistoriqueReservation, OperationTrituration, Reservation
from .services import (
    annuler_reservation, calculer_duree_trituration, confirmer_reservation,
    creer_reservation, demarrer_trituration, expirer_reservations,
    refuser_reservation, replanifier_reservation, signaler_replanification, terminer_trituration,
)


class DurationTests(SimpleTestCase):
    def test_reference_and_rounding(self):
        self.assertEqual(calculer_duree_trituration(1500, 1000, 15), 105)
        self.assertEqual(calculer_duree_trituration(1, 1000, 0), 15)
        self.assertEqual(calculer_duree_trituration("1000.01", 1000, 15), 90)

    def test_invalid_numbers(self):
        for quantity, capacity, buffer in [(0, 1000, 15), (1, 0, 15), (1, 1000, -1),
                                           ("NaN", 1000, 15), (1, "Infinity", 15),
                                           ("abc", 1000, 15), (None, 1000, 15),
                                           ("1e9999999999", 1000, 15)]:
            with self.subTest(quantity=quantity, capacity=capacity, buffer=buffer):
                with self.assertRaises(ValueError):
                    calculer_duree_trituration(quantity, capacity, buffer)


class BookingFixtures:
    def setUp(self):
        super().setUp()
        users = get_user_model().objects
        self.farmer = users.create_user(username="farmer", email="farmer@example.test")
        self.owner = users.create_user(
            username="owner", email="owner@example.test", role="proprietaire",
        )
        self.mill = Huilerie.objects.create(
            proprietaire=self.owner, nom="Huilerie de test — Sfax", adresse="Sfax",
            gouvernorat="Sfax", statut="active",
        )
        self.line = LigneTrituration.objects.create(
            huilerie=self.mill, nom="Ligne test", capacite_kg_h=1000,
        )
        self.start = (timezone.now() + timedelta(days=2)).replace(
            hour=8, minute=0, second=0, microsecond=0,
        )
        self.opening = PlageOuverture.objects.create(
            huilerie=self.mill, debut=self.start - timedelta(hours=1),
            fin=self.start + timedelta(hours=12),
        )

    def book(self, **changes):
        arguments = dict(agriculteur=self.farmer, ligne_id=self.line.pk,
                         quantite_kg=1500, debut_prevu=self.start)
        arguments.update(changes)
        return creer_reservation(**arguments)


class CreationTests(BookingFixtures, TestCase):
    def test_creation_and_history(self):
        booking = self.book()
        self.assertEqual(booking.fin_prevue, self.start + timedelta(minutes=105))
        self.assertEqual(booking.quantite_estimee_kg, Decimal("1500"))
        self.assertEqual(booking.statut, "en_attente")
        history = booking.historique.get()
        self.assertEqual(history.auteur, self.farmer)
        self.assertEqual(history.nouveau_debut_prevu, booking.debut_prevu)

    def test_authentication_and_role(self):
        for user in [AnonymousUser(), self.owner]:
            with self.subTest(user=str(user)), self.assertRaises(ValidationError):
                self.book(agriculteur=user)

    def test_invalid_quantities(self):
        for quantity in [0, -1, "NaN", "Infinity", "abc", None, "1.001", "100000000"]:
            with self.subTest(quantity=quantity), self.assertRaises(ValidationError):
                self.book(quantite_kg=quantity)

    def test_dates(self):
        for start in [timezone.now() - timedelta(minutes=1), timezone.make_naive(self.start)]:
            with self.subTest(start=start), self.assertRaises(ValidationError):
                self.book(debut_prevu=start)

    def test_inactive_line_or_mill(self):
        self.line.active = False
        self.line.save()
        with self.assertRaises(ValidationError):
            self.book()
        self.line.active = True
        self.line.save()
        self.mill.statut = "suspendue"
        self.mill.save()
        with self.assertRaises(ValidationError):
            self.book()

    def test_missing_line(self):
        with self.assertRaises(ValidationError):
            self.book(ligne_id=self.line.pk + 999)

    def test_opening_must_cover_whole_booking(self):
        self.opening.fin = self.start + timedelta(minutes=90)
        self.opening.save()
        with self.assertRaises(ValidationError):
            self.book()

    def test_exceptional_closure(self):
        PlageOuverture.objects.create(
            huilerie=self.mill, debut=self.start + timedelta(minutes=60),
            fin=self.start + timedelta(hours=2), statut="fermee",
        )
        with self.assertRaises(ValidationError):
            self.book()

    def test_breakdown(self):
        Indisponibilite.objects.create(
            ligne=self.line, debut=self.start, fin=self.start + timedelta(hours=2), motif="Panne",
        )
        with self.assertRaises(ValidationError):
            self.book()

    def test_conflict_and_adjacent_slots(self):
        first = self.book()
        with self.assertRaises(ValidationError):
            self.book(debut_prevu=self.start + timedelta(minutes=15))
        adjacent = self.book(debut_prevu=first.fin_prevue)
        self.assertEqual(adjacent.debut_prevu, first.fin_prevue)

    def test_database_constraint_blocks_direct_overlapping_writes(self):
        first = self.book()
        for status in ["en_attente", "confirmee", "en_cours", "terminee"]:
            with self.subTest(status=status):
                with self.assertRaises(IntegrityError), transaction.atomic():
                    Reservation.objects.create(
                        agriculteur=self.farmer, ligne=self.line, quantite_estimee_kg=100,
                        debut_prevu=first.debut_prevu, fin_prevue=first.fin_prevue, statut=status,
                    )

    def test_nonblocking_statuses_release_slot(self):
        for status in ["refusee", "annulee", "expiree", "a_replanifier"]:
            with self.subTest(status=status):
                booking = self.book()
                booking.statut = status
                booking.save()
        self.book()


class ConcurrencyTests(BookingFixtures, TransactionTestCase):
    def test_two_simultaneous_farmers_only_one_booking(self):
        other = get_user_model().objects.create_user(username="other", email="other@example.test")
        gate = Barrier(2)

        def attempt(user_id):
            close_old_connections()
            try:
                user = get_user_model().objects.get(pk=user_id)
                gate.wait(timeout=10)
                try:
                    creer_reservation(agriculteur=user, ligne_id=self.line.pk,
                                      quantite_kg=1500, debut_prevu=self.start)
                    return "created"
                except ValidationError:
                    return "conflict"
            finally:
                connection.close()

        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(attempt, [self.farmer.pk, other.pk]))
        self.assertCountEqual(results, ["created", "conflict"])
        self.assertEqual(Reservation.objects.count(), 1)
        self.assertEqual(HistoriqueReservation.objects.count(), 1)

    def test_database_exclusion_handles_simultaneous_direct_writes(self):
        gate = Barrier(2)

        def insert(_attempt):
            close_old_connections()
            try:
                gate.wait(timeout=10)
                for attempt in range(2):
                    try:
                        with transaction.atomic():
                            Reservation.objects.create(
                                agriculteur_id=self.farmer.pk, ligne_id=self.line.pk,
                                quantite_estimee_kg=100, debut_prevu=self.start,
                                fin_prevue=self.start + timedelta(minutes=30),
                            )
                        return "created"
                    except IntegrityError as error:
                        return error.__cause__.diag.constraint_name
                    except OperationalError as error:
                        # Sans les verrous métier, GiST peut annuler un concurrent.
                        # Relancer toute sa transaction doit alors constater le conflit.
                        if error.__cause__.sqlstate != "40P01" or attempt:
                            raise
            finally:
                connection.close()

        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(insert, range(2)))
        self.assertCountEqual(results, ["created", "booking_line_no_overlap"])
        self.assertEqual(Reservation.objects.count(), 1)

    def test_confirmation_racing_expiration_cannot_revive_expired_hold(self):
        booking = self.book()
        Reservation.objects.filter(pk=booking.pk).update(expire_le=timezone.now() - timedelta(seconds=1))
        gate = Barrier(2)

        def attempt(action):
            close_old_connections()
            try:
                gate.wait(timeout=10)
                if action == "expire":
                    return expirer_reservations()
                try:
                    confirmer_reservation(reservation_id=booking.pk, auteur=self.owner)
                    return "confirmed"
                except ValidationError:
                    return "rejected"
            finally:
                connection.close()

        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(attempt, ["expire", "confirm"]))
        self.assertIn("rejected", results)
        booking.refresh_from_db()
        self.assertEqual(booking.statut, "expiree")
        self.assertEqual(booking.historique.count(), 2)


class ValidationRegressionTests(BookingFixtures, TestCase):
    def test_extreme_quantities_do_not_raise_decimal_exceptions(self):
        for quantity in ["1E1000", "1E-1000", True, {}, "sNaN"]:
            with self.subTest(quantity=quantity), self.assertRaises(ValidationError):
                self.book(quantite_kg=quantity)

    def test_invalid_datetime_types(self):
        for start in [None, "2027-01-01", 42]:
            with self.subTest(start=start), self.assertRaises(ValidationError):
                self.book(debut_prevu=start)

    def test_invalid_identifiers(self):
        for identifier in [None, True, 1.5, "abc", "1E1000", -1, 2**80]:
            with self.subTest(identifier=identifier), self.assertRaises(ValidationError):
                self.book(ligne_id=identifier)
        booking = self.book(ligne_id=str(self.line.pk))
        self.assertEqual(booking.ligne, self.line)

    def test_inactive_user_and_stale_role(self):
        get_user_model().objects.filter(pk=self.farmer.pk).update(is_active=False)
        with self.assertRaises(ValidationError):
            self.book()
        get_user_model().objects.filter(pk=self.farmer.pk).update(is_active=True, role="agent")
        with self.assertRaises(ValidationError):
            self.book()

    def test_history_failure_rolls_back_booking(self):
        with patch("bookings.services._history", side_effect=RuntimeError("history failed")):
            with self.assertRaises(RuntimeError):
                self.book()
        self.assertFalse(Reservation.objects.exists())

    def test_other_integrity_errors_are_not_hidden(self):
        with patch("bookings.services._history", side_effect=IntegrityError("unrelated")):
            with self.assertRaises(IntegrityError):
                self.book()
        self.assertFalse(Reservation.objects.exists())

    def test_conflicting_database_insert_is_translated(self):
        self.book()
        with patch("bookings.services._availability", return_value=self.start + timedelta(minutes=105)):
            with self.assertRaises(ValidationError) as caught:
                self.book()
        self.assertEqual(caught.exception.code, "slot_conflict")

    def test_missing_opening_and_exact_boundaries(self):
        self.opening.delete()
        with self.assertRaises(ValidationError):
            self.book()
        PlageOuverture.objects.create(huilerie=self.mill, debut=self.start,
                                      fin=self.start + timedelta(minutes=105))
        Indisponibilite.objects.create(ligne=self.line,
                                      debut=self.start + timedelta(minutes=105),
                                      fin=self.start + timedelta(hours=3), motif="Maintenance")
        self.book()


class TransitionTests(BookingFixtures, TestCase):
    def setUp(self):
        super().setUp()
        self.booking = self.book()
        self.outsider = get_user_model().objects.create_user(
            username="outsider", email="outsider@example.test", role="proprietaire",
        )
        self.agent = get_user_model().objects.create_user(
            username="agent", email="agent@example.test", role="agent",
        )
        HuilerieMembre.objects.create(huilerie=self.mill, utilisateur=self.agent, role_local="agent")

    def confirm(self, user=None):
        return confirmer_reservation(reservation_id=self.booking.pk, auteur=user or self.owner)

    def test_owner_confirms_and_history_is_complete(self):
        booking = self.confirm()
        self.assertEqual(booking.statut, "confirmee")
        self.assertIsNone(booking.expire_le)
        history = booking.historique.first()
        self.assertEqual(history.ancien_statut, "en_attente")
        self.assertEqual(history.nouveau_statut, "confirmee")
        self.assertEqual(history.ancienne_ligne, self.line)
        self.assertEqual(history.nouvelle_ligne, self.line)

    def test_farmer_agent_and_outsider_cannot_confirm(self):
        for user in [self.farmer, self.agent, self.outsider, AnonymousUser()]:
            with self.subTest(user=str(user)), self.assertRaises(ValidationError):
                self.confirm(user)
        self.assertEqual(self.booking.historique.count(), 1)

    def test_local_manager_and_admin_can_confirm(self):
        HuilerieMembre.objects.filter(utilisateur=self.agent).update(role_local="gestionnaire")
        self.confirm(self.agent)
        self.booking = self.book(debut_prevu=self.start + timedelta(hours=3))
        self.outsider.role = "admin"
        self.outsider.save()
        self.confirm(self.outsider)

    def test_refusal_requires_reason_and_releases_slot(self):
        with self.assertRaises(ValidationError):
            refuser_reservation(reservation_id=self.booking.pk, auteur=self.owner, motif=" ")
        result = refuser_reservation(reservation_id=self.booking.pk, auteur=self.owner, motif="Maintenance")
        self.assertEqual(result.statut, "refusee")
        self.book()

    def test_farmer_cancels_own_booking(self):
        result = annuler_reservation(reservation_id=self.booking.pk, auteur=self.farmer)
        self.assertEqual(result.statut, "annulee")
        self.book()

    def test_other_farmer_cannot_cancel_or_reschedule(self):
        self.outsider.role = "agriculteur"
        self.outsider.save()
        with self.assertRaises(ValidationError):
            annuler_reservation(reservation_id=self.booking.pk, auteur=self.outsider)
        with self.assertRaises(ValidationError):
            replanifier_reservation(reservation_id=self.booking.pk, auteur=self.outsider,
                                   debut_prevu=self.start + timedelta(hours=3))

    def test_terminal_states_reject_transitions(self):
        self.confirm()
        with self.assertRaises(ValidationError):
            self.confirm()
        annuler_reservation(reservation_id=self.booking.pk, auteur=self.owner)
        for action in [lambda: self.confirm(),
                       lambda: demarrer_trituration(reservation_id=self.booking.pk, auteur=self.agent),
                       lambda: terminer_trituration(reservation_id=self.booking.pk, auteur=self.agent, quantite_reelle_kg=100)]:
            with self.assertRaises(ValidationError):
                action()

    def test_confirmation_rechecks_breakdowns(self):
        Indisponibilite.objects.create(ligne=self.line, debut=self.start,
                                      fin=self.start + timedelta(hours=2), motif="Panne")
        with self.assertRaises(ValidationError):
            self.confirm()
        self.booking.refresh_from_db()
        self.assertEqual(self.booking.statut, "en_attente")

    def test_confirmation_recalculates_duration_after_capacity_change(self):
        self.line.capacite_kg_h = 2000
        self.line.save()
        result = self.confirm()
        self.assertEqual(result.fin_prevue - result.debut_prevu, timedelta(minutes=60))
        self.assertEqual(result.historique.first().ancien_fin_prevue, self.start + timedelta(minutes=105))

    def test_rescheduling_renews_hold_and_preserves_previous_slot(self):
        self.confirm()
        new_start = self.start + timedelta(hours=3)
        result = replanifier_reservation(reservation_id=self.booking.pk, auteur=self.farmer,
                                         debut_prevu=new_start, motif="Changement de disponibilité")
        self.assertEqual(result.statut, "en_attente")
        self.assertEqual(result.debut_prevu, new_start)
        self.assertIsNotNone(result.expire_le)
        history = result.historique.first()
        self.assertEqual(history.ancien_debut_prevu, self.start)
        self.assertEqual(history.nouveau_debut_prevu, new_start)
        self.book()

    def test_rescheduling_conflict_rolls_back_original_slot_and_history(self):
        new_start = self.start + timedelta(hours=3)
        self.book(debut_prevu=new_start)
        before = self.booking.historique.count()
        with self.assertRaises(ValidationError):
            replanifier_reservation(reservation_id=self.booking.pk, auteur=self.farmer, debut_prevu=new_start)
        self.booking.refresh_from_db()
        self.assertEqual(self.booking.debut_prevu, self.start)
        self.assertEqual(self.booking.historique.count(), before)

    def test_rescheduling_to_another_line_records_both_lines(self):
        target = LigneTrituration.objects.create(huilerie=self.mill, nom="Ligne 2", capacite_kg_h=2000)
        result = replanifier_reservation(reservation_id=self.booking.pk, auteur=self.farmer,
                                         debut_prevu=self.start, ligne_id=target.pk)
        self.assertEqual(result.ligne, target)
        self.assertEqual(result.fin_prevue - result.debut_prevu, timedelta(minutes=60))
        self.assertEqual(result.historique.first().ancienne_ligne, self.line)
        self.assertEqual(result.historique.first().nouvelle_ligne, target)

    def test_mill_owner_cannot_move_booking_to_unmanaged_mill(self):
        mill = Huilerie.objects.create(proprietaire=self.outsider, nom="Autre", adresse="Sfax", gouvernorat="Sfax", statut="active")
        target = LigneTrituration.objects.create(huilerie=mill, nom="Autre", capacite_kg_h=1000)
        with self.assertRaises(ValidationError):
            replanifier_reservation(reservation_id=self.booking.pk, auteur=self.owner,
                                   debut_prevu=self.start, ligne_id=target.pk)

    def test_marking_for_rescheduling_frees_slot(self):
        self.confirm()
        result = signaler_replanification(reservation_id=self.booking.pk, auteur=self.owner, motif="Panne")
        self.assertEqual(result.statut, "a_replanifier")
        replacement = self.book()
        annuler_reservation(reservation_id=replacement.pk, auteur=self.farmer)
        result = replanifier_reservation(reservation_id=self.booking.pk, auteur=self.farmer,
                                         debut_prevu=self.start + timedelta(hours=3))
        self.assertEqual(result.statut, "en_attente")

    def test_operation_permissions_and_actual_values(self):
        self.confirm()
        with patch("bookings.services.timezone.now", return_value=self.start):
            with self.assertRaises(ValidationError):
                demarrer_trituration(reservation_id=self.booking.pk, auteur=self.farmer)
            result = demarrer_trituration(reservation_id=self.booking.pk, auteur=self.agent)
        self.assertEqual(result.statut, "en_cours")
        with patch("bookings.services.timezone.now", return_value=self.start + timedelta(minutes=95)):
            with self.assertRaises(ValidationError):
                terminer_trituration(reservation_id=self.booking.pk, auteur=self.agent, quantite_reelle_kg=0)
            result = terminer_trituration(reservation_id=self.booking.pk, auteur=self.agent,
                                          quantite_reelle_kg="1480.50", observation="Olives réceptionnées")
        self.assertEqual(result.statut, "terminee")
        operation = result.operation
        self.assertEqual(operation.agent, self.agent)
        self.assertEqual(operation.quantite_reelle_kg, Decimal("1480.50"))
        self.assertEqual(operation.fin_reelle - operation.debut_reel, timedelta(minutes=95))
        self.assertEqual(result.historique.count(), 4)

    def test_starting_early_or_during_breakdown_is_rejected(self):
        self.confirm()
        with self.assertRaises(ValidationError):
            demarrer_trituration(reservation_id=self.booking.pk, auteur=self.agent)
        Indisponibilite.objects.create(ligne=self.line, debut=self.start,
                                      fin=self.start + timedelta(hours=2), motif="Panne")
        with patch("bookings.services.timezone.now", return_value=self.start):
            with self.assertRaises(ValidationError):
                demarrer_trituration(reservation_id=self.booking.pk, auteur=self.agent)
        self.assertFalse(OperationTrituration.objects.exists())

    def test_operation_and_status_are_atomic(self):
        self.confirm()
        with patch("bookings.services.timezone.now", return_value=self.start):
            with patch("bookings.services._history", side_effect=RuntimeError("history failed")):
                with self.assertRaises(RuntimeError):
                    demarrer_trituration(reservation_id=self.booking.pk, auteur=self.agent)
        self.booking.refresh_from_db()
        self.assertEqual(self.booking.statut, "confirmee")
        self.assertFalse(OperationTrituration.objects.exists())

    def test_overtime_operation_prevents_starting_next_operation(self):
        self.confirm()
        next_booking = self.book(debut_prevu=self.start + timedelta(hours=3))
        confirmer_reservation(reservation_id=next_booking.pk, auteur=self.owner)
        with patch("bookings.services.timezone.now", return_value=self.start):
            demarrer_trituration(reservation_id=self.booking.pk, auteur=self.agent)
        with patch("bookings.services.timezone.now", return_value=next_booking.debut_prevu):
            with self.assertRaises(ValidationError) as caught:
                demarrer_trituration(reservation_id=next_booking.pk, auteur=self.agent)
        self.assertEqual(caught.exception.code, "operation_in_progress")

    def test_agent_from_another_mill_cannot_record_operations(self):
        self.confirm()
        HuilerieMembre.objects.filter(utilisateur=self.agent).delete()
        with patch("bookings.services.timezone.now", return_value=self.start):
            with self.assertRaises(ValidationError):
                demarrer_trituration(reservation_id=self.booking.pk, auteur=self.agent)

    def test_operation_cannot_start_after_closing_time(self):
        self.confirm()
        with patch("bookings.services.timezone.now", return_value=self.opening.fin):
            with self.assertRaises(ValidationError) as caught:
                demarrer_trituration(reservation_id=self.booking.pk, auteur=self.agent)
        self.assertEqual(caught.exception.code, "mill_closed")

    def test_operation_constraint_rejects_inconsistent_dates(self):
        for start, end in [(None, self.start), (self.start, self.start - timedelta(minutes=1))]:
            with self.subTest(start=start, end=end):
                with self.assertRaises(IntegrityError), transaction.atomic():
                    OperationTrituration.objects.create(reservation=self.booking,
                                                        debut_reel=start, fin_reelle=end)


class ExpirationTests(BookingFixtures, TestCase):
    def test_new_bookings_have_configurable_deadline(self):
        with override_settings(BOOKING_HOLD_MINUTES=45):
            before = timezone.now()
            booking = self.book()
            self.assertGreaterEqual(booking.expire_le, before + timedelta(minutes=45))
            self.assertLessEqual(booking.expire_le, timezone.now() + timedelta(minutes=45))

    def test_deadline_never_exceeds_start_time(self):
        self.opening.debut = timezone.now() - timedelta(hours=1)
        self.opening.save()
        start = timezone.now() + timedelta(minutes=5)
        booking = self.book(debut_prevu=start)
        self.assertEqual(booking.expire_le, start)

    def test_expiration_releases_slot_and_preserves_history(self):
        booking = self.book()
        Reservation.objects.filter(pk=booking.pk).update(expire_le=timezone.now() - timedelta(seconds=1))
        self.assertEqual(expirer_reservations(), 1)
        self.assertEqual(expirer_reservations(), 0)
        booking.refresh_from_db()
        self.assertEqual(booking.statut, "expiree")
        history = booking.historique.first()
        self.assertEqual(history.ancien_statut, "en_attente")
        self.assertIsNone(history.auteur)
        self.book()

    def test_new_booking_expires_old_hold_without_scheduler(self):
        booking = self.book()
        Reservation.objects.filter(pk=booking.pk).update(expire_le=timezone.now() - timedelta(seconds=1))
        self.book()
        booking.refresh_from_db()
        self.assertEqual(booking.statut, "expiree")

    def test_legacy_null_deadlines_are_expired(self):
        booking = self.book()
        Reservation.objects.filter(pk=booking.pk).update(expire_le=None, created_at=timezone.now() - timedelta(hours=2))
        self.assertEqual(expirer_reservations(), 1)

    def test_expired_confirmation_records_expiration_before_error(self):
        booking = self.book()
        Reservation.objects.filter(pk=booking.pk).update(expire_le=timezone.now() - timedelta(seconds=1))
        with self.assertRaises(ValidationError) as caught:
            confirmer_reservation(reservation_id=booking.pk, auteur=self.owner)
        self.assertEqual(caught.exception.code, "booking_expired")
        booking.refresh_from_db()
        self.assertEqual(booking.statut, "expiree")
        self.assertEqual(booking.historique.count(), 2)

    def test_confirmed_and_unexpired_reservations_are_not_expired(self):
        booking = self.book()
        confirmer_reservation(reservation_id=booking.pk, auteur=self.owner)
        self.book(debut_prevu=self.start + timedelta(hours=3))
        self.assertEqual(expirer_reservations(), 0)

    def test_expiration_command_is_idempotent(self):
        booking = self.book()
        Reservation.objects.filter(pk=booking.pk).update(expire_le=timezone.now() - timedelta(seconds=1))
        output = StringIO()
        call_command("expirer_reservations", stdout=output)
        call_command("expirer_reservations", stdout=output)
        self.assertEqual(booking.historique.count(), 2)


class DemoCommandTests(TestCase):
    def test_demo_can_supply_explicitly_fictional_map_location(self):
        day = timezone.localdate() + timedelta(days=10)
        call_command("seed_demo", date=day, localiser=True, stdout=StringIO())
        mill = Huilerie.objects.get()
        self.assertTrue(mill.nom.startswith("[DÉMO]"))
        self.assertEqual(mill.position.coords, (10.76, 34.74))

    def test_demo_is_reproducible_and_uses_real_creation_service(self):
        day = timezone.localdate() + timedelta(days=10)
        for _attempt in range(2):
            call_command("seed_demo", date=day, stdout=StringIO())
        self.assertEqual(Reservation.objects.count(), 1)
        self.assertEqual(Huilerie.objects.count(), 1)
        self.assertEqual(LigneTrituration.objects.count(), 1)
        self.assertEqual(PlageOuverture.objects.count(), 1)
        booking = Reservation.objects.get()
        self.assertEqual(booking.fin_prevue - booking.debut_prevu, timedelta(minutes=105))
        self.assertEqual(booking.historique.count(), 1)
        self.assertFalse(booking.agriculteur.has_usable_password())


class InternationalizationTests(SimpleTestCase):
    def test_compiled_catalogs_match_editable_sources(self):
        from pathlib import Path
        import runpy
        from tempfile import TemporaryDirectory
        from django.conf import settings

        compiler = runpy.run_path(str(settings.BASE_DIR.parent / "scripts/compile_translations.py"))
        for source in settings.BASE_DIR.glob("locale/*/LC_MESSAGES/django.po"):
            with self.subTest(source=source), TemporaryDirectory() as directory:
                temporary = Path(directory) / "django.po"
                temporary.write_bytes(source.read_bytes())
                compiler["compile_catalog"](temporary)
                self.assertEqual(temporary.with_suffix(".mo").read_bytes(),
                                 source.with_suffix(".mo").read_bytes())

    def test_business_errors_and_codes_in_all_three_languages(self):
        expected = {"fr": "Utilisateur non authentifié.",
                    "en": "User is not authenticated.", "ar": "لم يتم تسجيل الدخول."}
        for language, message in expected.items():
            with self.subTest(language=language), translation.override(language):
                with self.assertRaises(ValidationError) as caught:
                    creer_reservation(agriculteur=AnonymousUser(), ligne_id=1,
                                      quantite_kg=100, debut_prevu=timezone.now())
                self.assertEqual(caught.exception.messages, [message])
                self.assertEqual(caught.exception.code, "authentication_required")

    def test_status_codes_are_stable_and_labels_localized(self):
        expected = {"fr": "Confirmée", "en": "Confirmed", "ar": "مؤكدة"}
        for language, label in expected.items():
            with self.subTest(language=language), translation.override(language):
                self.assertEqual(Reservation.Statut.CONFIRMEE.value, "confirmee")
                self.assertEqual(str(Reservation.Statut.CONFIRMEE.label), label)
                self.assertEqual(translation.get_language_bidi(), language == "ar")

    def test_every_marked_message_has_translation_in_each_catalog(self):
        import ast
        import gettext
        from pathlib import Path
        from django.conf import settings

        messages = set()
        for path in settings.BASE_DIR.rglob("*.py"):
            if "migrations" in path.parts:
                continue
            for node in ast.walk(ast.parse(path.read_text())):
                if (isinstance(node, ast.Call) and isinstance(node.func, ast.Name)
                        and node.func.id == "_" and node.args
                        and isinstance(node.args[0], ast.Constant)):
                    messages.add(node.args[0].value)
        self.assertGreater(len(messages), 50)
        for language in ["fr", "en", "ar"]:
            catalog_path = Path(settings.BASE_DIR) / "locale" / language / "LC_MESSAGES/django.mo"
            with catalog_path.open("rb") as stream:
                catalog = gettext.GNUTranslations(stream)
            for message in messages:
                with self.subTest(language=language, message=message):
                    self.assertIn(message, catalog._catalog)
                    self.assertTrue(catalog.gettext(message))
                    if "%(count)s" in message:
                        self.assertIn("3", catalog.gettext(message) % {"count": 3})


class LocaleMiddlewareTests(TestCase):
    def test_accept_language_and_fallback_on_existing_http_view(self):
        for requested, expected in [("ar-TN,fr;q=0.8", "ar"), ("en", "en"),
                                     ("fr", "fr"), ("de", "fr"), ("", "fr")]:
            with self.subTest(requested=requested):
                response = self.client.get("/admin/login/", HTTP_ACCEPT_LANGUAGE=requested)
                self.assertEqual(response.status_code, 200)
                self.assertEqual(response.headers["Content-Language"], expected)
                self.assertContains(response, f'lang="{expected}"')
                self.assertContains(response, 'dir="rtl"' if expected == "ar" else 'dir="ltr"')


class AgroSlotScenarioTests(BookingFixtures, TestCase):
    """S3 propose→valider→notifier et S4 retard/absence + liste d'attente FIFO."""

    def setUp(self):
        super().setUp()
        from django.contrib.gis.geos import Point
        self.mill.position = Point(10.76, 34.74, srid=4326)
        self.mill.save(update_fields=["position"])
        self.agent = get_user_model().objects.create_user(
            username="agent_ops", email="agent_ops@example.test", role="agent",
        )
        HuilerieMembre.objects.create(huilerie=self.mill, utilisateur=self.agent, role_local="agent")
        self.waiter = get_user_model().objects.create_user(
            username="waiter", email="waiter@example.test", role="agriculteur",
        )

    def test_s3_validate_proposal_notifies_farmer_after_owner_validation(self):
        from mills.services import declarer_indisponibilite
        from .replan_proposals import valider_proposition_replanification

        booking = self.book()
        confirmer_reservation(reservation_id=booking.pk, auteur=self.owner)
        with self.captureOnCommitCallbacks(execute=True):
            declarer_indisponibilite(
                auteur=self.owner, ligne_id=self.line.pk,
                debut=self.start, fin=self.start + timedelta(hours=2),
                motif="Panne moteur", nature="panne",
            )
        booking.refresh_from_db()
        self.assertEqual(booking.statut, "a_replanifier")
        self.assertFalse(booking.notifications.filter(destinataire=self.farmer, code="panne").exists())
        proposal = booking.notifications.get(code="proposition_replanification", destinataire=self.owner)
        self.assertTrue(proposal.proposition)
        updated = valider_proposition_replanification(
            auteur=self.owner, reservation_id=booking.pk, notification_id=proposal.pk,
        )
        self.assertEqual(updated.statut, "en_attente")
        self.assertTrue(updated.notifications.filter(code="replanifiee", destinataire=self.farmer).exists())

    def test_s4_absent_promotes_fifo_waitlist_compatible_quantity(self):
        from .waitlist import rejoindre_liste_attente
        from .services import signaler_absence

        booking = self.book()
        confirmer_reservation(reservation_id=booking.pk, auteur=self.owner)
        heavy = rejoindre_liste_attente(
            agriculteur=self.waiter, ligne_id=self.line.pk,
            quantite_kg=9000, debut_souhaite=self.start,
        )
        light_farmer = get_user_model().objects.create_user(
            username="light", email="light@example.test", role="agriculteur",
        )
        light = rejoindre_liste_attente(
            agriculteur=light_farmer, ligne_id=self.line.pk,
            quantite_kg=500, debut_souhaite=self.start,
        )
        self.assertLess(heavy.created_at, light.created_at)
        with patch("bookings.services.timezone.now", return_value=self.start + timedelta(minutes=10)):
            result = signaler_absence(reservation_id=booking.pk, auteur=self.agent, motif="No-show")
        self.assertEqual(result.statut, "absent")
        heavy.refresh_from_db()
        light.refresh_from_db()
        self.assertEqual(heavy.statut, "en_attente")
        self.assertEqual(light.statut, "promue")
        self.assertIsNotNone(light.reservation_id)
        self.assertEqual(light.reservation.agriculteur_id, light_farmer.pk)

    def test_s4_mark_late_then_start(self):
        from .services import signaler_retard

        booking = self.book()
        confirmer_reservation(reservation_id=booking.pk, auteur=self.owner)
        with patch("bookings.services.timezone.now", return_value=self.start + timedelta(minutes=5)):
            late = signaler_retard(reservation_id=booking.pk, auteur=self.agent, motif="Retard")
            self.assertEqual(late.statut, "en_retard")
            started = demarrer_trituration(reservation_id=booking.pk, auteur=self.agent)
        self.assertEqual(started.statut, "en_cours")
