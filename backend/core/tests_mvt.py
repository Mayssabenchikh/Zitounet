"""Tests de la couche présentation MVT (templates Django + formulaires)."""

from datetime import timedelta
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.test import Client, TestCase, override_settings
from django.urls import reverse
from django.utils import timezone

from bookings.models import Reservation
from bookings.services import creer_reservation
from mills.models import Huilerie, LigneTrituration, PlageOuverture


@override_settings(PASSWORD_HASHERS=["django.contrib.auth.hashers.MD5PasswordHasher"])
class MVTPresentationTests(TestCase):
    def setUp(self):
        users = get_user_model().objects
        self.farmer = users.create_user(
            username="mvt-farmer",
            email="mvt-farmer@example.test",
            password="Test-olives-94721!",
            role="agriculteur",
        )
        self.owner = users.create_user(
            username="mvt-owner",
            email="mvt-owner@example.test",
            password="Test-olives-94721!",
            role="proprietaire",
        )
        self.mill = Huilerie.objects.create(
            proprietaire=self.owner,
            nom="Huilerie MVT Sfax",
            adresse="Route de Mahares",
            gouvernorat="Sfax",
            statut="active",
        )
        self.line = LigneTrituration.objects.create(
            huilerie=self.mill, nom="Ligne MVT", capacite_kg_h=1000,
        )
        self.start = (timezone.now() + timedelta(days=3)).replace(
            hour=9, minute=0, second=0, microsecond=0,
        )
        PlageOuverture.objects.create(
            huilerie=self.mill,
            debut=self.start - timedelta(hours=1),
            fin=self.start + timedelta(hours=10),
        )
        self.client = Client(enforce_csrf_checks=True)

    def test_home_renders_brand_and_mvt_template(self):
        response = self.client.get(reverse("home"))
        self.assertEqual(response.status_code, 200)
        self.assertContains(response, "ZitouNet")
        self.assertTemplateUsed(response, "home.html")
        self.assertTemplateUsed(response, "base.html")

    def test_mill_list_and_detail(self):
        listing = self.client.get(reverse("mill_list"))
        self.assertEqual(listing.status_code, 200)
        self.assertContains(listing, self.mill.nom)
        detail = self.client.get(reverse("mill_detail", args=[self.mill.pk]))
        self.assertEqual(detail.status_code, 200)
        self.assertContains(detail, self.line.nom)

    def test_login_logout_and_dashboard_permissions(self):
        denied = self.client.get(reverse("dashboard"))
        self.assertEqual(denied.status_code, 302)
        self.assertIn(reverse("login"), denied["Location"])

        login_page = self.client.get(reverse("login"))
        self.assertEqual(login_page.status_code, 200)
        token = self.client.cookies.get("csrftoken").value
        response = self.client.post(
            reverse("login"),
            {"username": self.farmer.username, "password": "Test-olives-94721!"},
            HTTP_X_CSRFTOKEN=token,
        )
        self.assertEqual(response.status_code, 302)
        self.assertEqual(response.url, reverse("home"))

        dashboard = self.client.get(reverse("dashboard"))
        self.assertEqual(dashboard.status_code, 200)
        self.assertContains(dashboard, self.farmer.username)

        token = self.client.cookies.get("csrftoken").value
        logout = self.client.post(reverse("logout"), HTTP_X_CSRFTOKEN=token)
        self.assertEqual(logout.status_code, 302)
        self.assertEqual(self.client.get(reverse("dashboard")).status_code, 302)

    def test_registration_creates_inactive_user(self):
        page = self.client.get(reverse("register"))
        self.assertEqual(page.status_code, 200)
        token = self.client.cookies.get("csrftoken").value
        response = self.client.post(
            reverse("register"),
            {
                "username": "mvt-new",
                "email": "mvt-new@example.test",
                "password": "Sfax-olives-78136!",
                "password_confirm": "Sfax-olives-78136!",
                "role": "agriculteur",
                "preferred_language": "fr",
            },
            HTTP_X_CSRFTOKEN=token,
        )
        self.assertEqual(response.status_code, 302)
        user = get_user_model().objects.get(username="mvt-new")
        self.assertFalse(user.is_active)
        self.assertTrue(user.check_password("Sfax-olives-78136!"))

    def test_farmer_can_book_via_mvt_form(self):
        self.client.force_login(self.farmer)
        token = self.client.get(reverse("mill_detail", args=[self.mill.pk])).cookies["csrftoken"].value
        response = self.client.post(
            reverse("mill_detail", args=[self.mill.pk]),
            {
                "ligne": self.line.pk,
                "quantite_kg": "1500",
                "debut_prevu": self.start.strftime("%Y-%m-%dT%H:%M"),
            },
            HTTP_X_CSRFTOKEN=token,
        )
        booking = Reservation.objects.get(agriculteur=self.farmer, ligne=self.line)
        self.assertEqual(response.status_code, 302)
        self.assertEqual(response.url, reverse("booking_detail", args=[booking.pk]))
        self.assertEqual(booking.quantite_estimee_kg, Decimal("1500"))
        self.assertEqual(booking.statut, Reservation.Statut.EN_ATTENTE)

    def test_owner_can_confirm_booking_via_mvt(self):
        booking = creer_reservation(
            agriculteur=self.farmer,
            ligne_id=self.line.pk,
            quantite_kg=1500,
            debut_prevu=self.start,
        )
        self.client.force_login(self.owner)
        detail = self.client.get(reverse("booking_detail", args=[booking.pk]))
        self.assertEqual(detail.status_code, 200)
        self.assertContains(detail, "Confirmer")
        token = detail.cookies["csrftoken"].value
        response = self.client.post(
            reverse("booking_detail", args=[booking.pk]),
            {"action": "confirmer"},
            HTTP_X_CSRFTOKEN=token,
        )
        self.assertEqual(response.status_code, 302)
        booking.refresh_from_db()
        self.assertEqual(booking.statut, Reservation.Statut.CONFIRMEE)

    def test_booking_list_requires_login_and_filters_visibility(self):
        creer_reservation(
            agriculteur=self.farmer,
            ligne_id=self.line.pk,
            quantite_kg=1000,
            debut_prevu=self.start,
        )
        self.assertEqual(self.client.get(reverse("booking_list")).status_code, 302)
        self.client.force_login(self.farmer)
        response = self.client.get(reverse("booking_list"))
        self.assertEqual(response.status_code, 200)
        self.assertContains(response, self.mill.nom)

    def test_api_routes_remain_intact(self):
        response = self.client.get("/api/auth/session/")
        self.assertEqual(response.status_code, 200)
        self.assertIn("csrfToken", response.json())
        mills = self.client.get("/api/huileries/")
        self.assertEqual(mills.status_code, 200)

    def test_csrf_html_page_for_mvt_post_without_token(self):
        response = self.client.post(reverse("login"), {"username": "x", "password": "y"})
        self.assertEqual(response.status_code, 403)
        self.assertTemplateUsed(response, "403_csrf.html")
