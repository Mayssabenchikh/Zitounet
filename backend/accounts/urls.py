from django.urls import path

from .api import (ActivationConfirmView, ActivationRequestView, AdminUserListView, LoginView, LogoutView,
                  PasswordView, ProfileView, RegisterView, SessionView)
from .api import PasswordResetConfirmView, PasswordResetRequestView

urlpatterns = [
    path("session/", SessionView.as_view()),
    path("connexion/", LoginView.as_view()),
    path("inscription/", RegisterView.as_view()),
    path("activation/", ActivationConfirmView.as_view()),
    path("activation/renvoyer/", ActivationRequestView.as_view()),
    path("deconnexion/", LogoutView.as_view()),
    path("profil/", ProfileView.as_view()),
    path("mot-de-passe/", PasswordView.as_view()),
    path("mot-de-passe-oublie/", PasswordResetRequestView.as_view()),
    path("reinitialiser-mot-de-passe/", PasswordResetConfirmView.as_view()),
    path("utilisateurs/", AdminUserListView.as_view()),
]
