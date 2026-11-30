from datetime import timedelta

from django.contrib.auth import get_user_model
from django.contrib.gis.geos import Point
from django.core.exceptions import ValidationError
from django.db import connection
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from bookings.models import Reservation
from bookings.tests import BookingFixtures
from .geography import definir_localisation, point_gps, rechercher_huileries
from .models import Huilerie, HuilerieMembre, LigneTrituration


class GeographicFixtures(BookingFixtures):
    def setUp(self):
        super().setUp()
        self.mill.position = Point(10.76, 34.74, srid=4326)
        self.mill.save(update_fields=["position"])
        self.near = Huilerie.objects.create(
            proprietaire=self.owner, nom="[TEST] Proche", adresse="Données fictives",
            gouvernorat="Sfax", statut="active", position=Point(10.77, 34.74, srid=4326),
        )
        self.far = Huilerie.objects.create(
            proprietaire=self.owner, nom="[TEST] Éloignée", adresse="Données fictives",
            gouvernorat="Sousse", statut="active", position=Point(10.80, 34.74, srid=4326),
        )
        self.hidden = Huilerie.objects.create(
            proprietaire=self.owner, nom="[TEST] Brouillon", adresse="Données fictives",
            gouvernorat="Sfax", position=Point(10.76, 34.74, srid=4326),
        )
        self.unlocated = Huilerie.objects.create(
            proprietaire=self.owner, nom="[TEST] Sans GPS", adresse="Données fictives",
            gouvernorat="Sfax", statut="active",
        )

    def nearby(self, **changes):
        values = dict(longitude=10.76, latitude=34.74, rayon_km=1.5)
        values.update(changes)
        return rechercher_huileries(**values)


class GeographyServiceTests(GeographicFixtures, TestCase):
    def test_geography_column_srid_and_spatial_index_are_real_postgis(self):
        with connection.cursor() as cursor:
            cursor.execute("SELECT PostGIS_Version()")
            self.assertTrue(cursor.fetchone()[0])
            cursor.execute("SELECT type, srid FROM geography_columns WHERE f_table_name=%s AND f_geography_column=%s",
                           ["mills_huilerie", "position"])
            geometry_type, srid = cursor.fetchone()
            self.assertEqual(geometry_type.upper(), "POINT")
            self.assertEqual(srid, 4326)
            cursor.execute(
                "SELECT EXISTS (SELECT 1 FROM pg_index i "
                "JOIN pg_class t ON t.oid=i.indrelid "
                "JOIN pg_class ix ON ix.oid=i.indexrelid "
                "JOIN pg_am am ON am.oid=ix.relam "
                "JOIN pg_attribute a ON a.attrelid=t.oid AND a.attnum=ANY(i.indkey) "
                "WHERE t.relname=%s AND a.attname=%s AND am.amname=%s)",
                ["mills_huilerie", "position", "gist"],
            )
            self.assertTrue(cursor.fetchone()[0])

    def test_distance_radius_and_order_are_computed_in_postgis(self):
        rows = list(self.nearby())
        self.assertEqual([row.pk for row in rows], [self.mill.pk, self.near.pk])
        self.assertAlmostEqual(rows[0].distance.m, 0, places=5)
        self.assertGreater(rows[1].distance.m, 900)
        self.assertLess(rows[1].distance.m, 1000)
        self.assertIn("ST_DWithin", str(self.nearby().query))
        self.assertIn("ST_Distance", str(self.nearby().query))

    def test_unlocated_mills_remain_in_catalog_but_not_radius_search(self):
        self.assertIn(self.unlocated.pk, rechercher_huileries().values_list("pk", flat=True))
        self.assertNotIn(self.unlocated.pk, self.nearby().values_list("pk", flat=True))

    def test_governorate_filter_uses_existing_names_case_insensitively(self):
        rows = rechercher_huileries(gouvernorat=" sfax ")
        self.assertSetEqual(set(rows.values_list("pk", flat=True)),
                            {self.mill.pk, self.near.pk, self.unlocated.pk})
        for value in [" ", 42, "a" * 101]:
            with self.subTest(value=value), self.assertRaises(ValidationError):
                rechercher_huileries(gouvernorat=value)

    def test_inactive_mills_require_authorized_scope(self):
        with self.assertRaises(ValidationError):
            rechercher_huileries(uniquement_actives=False)
        self.assertIn(self.hidden.pk, rechercher_huileries(
            uniquement_actives=False, auteur=self.owner,
        ).values_list("pk", flat=True))
        self.assertFalse(rechercher_huileries(uniquement_actives=False, auteur=self.farmer).exists())

    def test_capacity_counts_only_active_lines_without_inventing_availability(self):
        LigneTrituration.objects.create(huilerie=self.mill, nom="2", capacite_kg_h=2000)
        LigneTrituration.objects.create(huilerie=self.mill, nom="3", capacite_kg_h=5000, active=False)
        result = rechercher_huileries().get(pk=self.mill.pk)
        self.assertEqual(result.capacite_totale_kg_h, 3000)
        self.assertEqual(result.nombre_lignes_actives, 2)
        empty = rechercher_huileries().get(pk=self.near.pk)
        self.assertEqual(empty.capacite_totale_kg_h, 0)

    def test_missing_coordinate_or_invalid_radius_is_rejected(self):
        for changes in [{"longitude": None}, {"latitude": None}, {"rayon_km": 0}, {"rayon_km": "NaN"}]:
            with self.subTest(changes=changes), self.assertRaises(ValidationError):
                self.nearby(**changes)

    def test_owner_and_local_manager_can_set_gps_but_others_cannot(self):
        for user in [self.owner]:
            mill = definir_localisation(auteur=user, huilerie_id=self.mill.pk, longitude=10.8, latitude=34.8)
            self.assertEqual(mill.position.coords, (10.8, 34.8))
            self.assertEqual(mill.position.srid, 4326)
        with self.assertRaises(ValidationError):
            definir_localisation(auteur=self.farmer, huilerie_id=self.mill.pk, longitude=10, latitude=34)
        agent = get_user_model().objects.create_user(username="geo-agent", email="geo@example.test", role="agent")
        membership = HuilerieMembre.objects.create(huilerie=self.mill, utilisateur=agent, role_local="gestionnaire")
        definir_localisation(auteur=agent, huilerie_id=self.mill.pk, longitude=10.9, latitude=34.9)
        membership.active = False
        membership.save()
        with self.assertRaises(ValidationError):
            definir_localisation(auteur=agent, huilerie_id=self.mill.pk, longitude=10, latitude=34)

    def test_geometry_order_is_longitude_then_latitude(self):
        self.assertEqual(point_gps(longitude=10.76, latitude=34.74).coords, (10.76, 34.74))


class GeographyAPITests(GeographicFixtures, TestCase):
    def setUp(self):
        super().setUp()
        self.client = APIClient()
        self.url = "/api/huileries/"

    def search(self, **changes):
        body = dict(longitude=10.76, latitude=34.74, rayon_km=1.5)
        body.update(changes)
        return self.client.post(self.url + "proches/", body, format="json")

    def test_public_catalog_pagination_and_private_fields(self):
        self.book()
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["count"], 4)
        ids = {mill["id"] for mill in response.data["results"]}
        self.assertNotIn(self.hidden.pk, ids)
        for mill in response.data["results"]:
            self.assertNotIn("proprietaire", mill)
            self.assertNotIn("reservations", mill)
            self.assertNotIn("agriculteur", mill)
        self.assertNotIn(self.farmer.username, response.content.decode())

    def test_nearby_search_returns_distances_and_does_not_persist_origin(self):
        before = list(Huilerie.objects.values_list("id", "position"))
        response = self.search()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["count"], 2)
        self.assertEqual(response.data["results"][0]["distance_km"], 0)
        self.assertAlmostEqual(response.data["results"][1]["distance_km"], .916, delta=.01)
        self.assertEqual(response["Cache-Control"], "no-store")
        self.assertEqual(list(Huilerie.objects.values_list("id", "position")), before)

    def test_search_rejects_invalid_inputs(self):
        for changes in [{"longitude": True}, {"longitude": 181}, {"latitude": -91},
                        {"rayon_km": 0}, {"rayon_km": 501}, {"rayon_km": "NaN"}, {"latitude": None}]:
            with self.subTest(changes=changes):
                response = self.search(**changes)
                self.assertEqual(response.status_code, 400)
                self.assertIn("errors", response.data)

    def test_public_detail_hides_draft_and_unknown_mills(self):
        self.assertEqual(self.client.get(f"{self.url}{self.mill.pk}/").status_code, 200)
        for pk in [self.hidden.pk, self.mill.pk + 10000]:
            with self.subTest(pk=pk):
                response = self.client.get(f"{self.url}{pk}/")
                self.assertEqual(response.status_code, 404)
                self.assertIn("errors", response.data)

    def test_location_patch_authentication_permissions_and_validation(self):
        url = f"{self.url}{self.mill.pk}/localisation/"
        payload = {"longitude": 10.8, "latitude": 34.8}
        self.assertEqual(self.client.patch(url, payload, format="json").status_code, 403)
        self.client.force_authenticate(self.farmer)
        self.assertEqual(self.client.patch(url, payload, format="json").status_code, 403)
        self.client.force_authenticate(self.owner)
        response = self.client.patch(url, payload, format="json")
        self.assertEqual(response.status_code, 200)
        self.mill.refresh_from_db()
        self.assertEqual(self.mill.position.coords, (10.8, 34.8))
        self.assertEqual(self.client.patch(url, {"longitude": 200, "latitude": 34}, format="json").status_code, 400)

    def test_location_patch_with_real_session_requires_csrf(self):
        client = APIClient(enforce_csrf_checks=True)
        client.force_login(self.owner)
        response = client.patch(f"{self.url}{self.mill.pk}/localisation/",
                                {"longitude": 10.8, "latitude": 34.8}, format="json")
        self.assertEqual(response.status_code, 403)

    def test_availability_matches_duration_and_conflicts_without_private_data(self):
        url = f"{self.url}{self.mill.pk}/disponibilite/"
        payload = {"quantite_kg": "1500", "debut_prevu": self.start.isoformat()}
        response = self.client.post(url, payload, format="json")
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.data["disponible"])
        self.assertEqual(response.data["lignes"][0]["duree_minutes"], 105)
        self.assertFalse(Reservation.objects.exists())
        self.book()
        response = self.client.post(url, payload, format="json")
        self.assertFalse(response.data["disponible"])
        self.assertEqual(response.data["lignes"][0]["code"], "slot_conflict")
        self.assertNotIn(self.farmer.email, response.content.decode())

    def test_availability_rejects_naive_past_dates_and_invalid_quantities(self):
        url = f"{self.url}{self.mill.pk}/disponibilite/"
        for start, quantity in [(self.start.replace(tzinfo=None).isoformat(), "100"),
                                 ((timezone.now() - timedelta(days=1)).isoformat(), "100"),
                                 (self.start.isoformat(), "0"), (self.start.isoformat(), "1.001")]:
            with self.subTest(start=start, quantity=quantity):
                response = self.client.post(url, {"quantite_kg": quantity, "debut_prevu": start}, format="json")
                self.assertEqual(response.status_code, 400)

    def test_error_messages_follow_accept_language_and_codes_stay_stable(self):
        url = f"{self.url}{self.mill.pk}/disponibilite/"
        for language, expected in [("fr", "Le créneau doit être dans le futur."),
                                   ("en", "The time slot must be in the future."),
                                   ("ar", "يجب أن يكون الموعد في المستقبل.")]:
            with self.subTest(language=language):
                response = self.client.post(url, {"quantite_kg": 100,
                                                 "debut_prevu": (timezone.now() - timedelta(days=1)).isoformat()},
                                            format="json", HTTP_ACCEPT_LANGUAGE=language)
                self.assertEqual(response.status_code, 400)
                detail = response.data["errors"]["debut_prevu"][0]
                self.assertEqual(str(detail["message"]), expected)
                self.assertEqual(detail["code"], "past_slot")
