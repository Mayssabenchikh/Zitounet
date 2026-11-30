"""Routes HTML (MVT) pour l'authentification et le tableau de bord."""

from django.urls import path

from . import views

urlpatterns = [
    path("", views.home, name="home"),
    path("connexion/", views.login_view, name="login"),
    path("inscription/", views.register_view, name="register"),
    path("deconnexion/", views.logout_view, name="logout"),
    path("profil/", views.profile_view, name="profile"),
    path("tableau-de-bord/", views.dashboard, name="dashboard"),
]
