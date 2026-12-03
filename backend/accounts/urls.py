from django.urls import path

from .api import (
    ActivationConfirmView, ActivationRequestView, AdminUserDeactivateView, AdminUserDeleteView,
    AdminUserDetailView, AdminUserListView, AdminUserReactivateView, LoginOTPResendView,
    LoginOTPVerifyView, LoginView, LogoutView, PasswordResetConfirmView, PasswordResetRequestView,
    PasswordView, ProfileView, RegisterView, SessionView,
)

urlpatterns = [
    path("session/", SessionView.as_view()),
    path("connexion/", LoginView.as_view()),
    path("connexion/otp/", LoginOTPVerifyView.as_view()),
    path("connexion/otp/renvoyer/", LoginOTPResendView.as_view()),
    path("inscription/", RegisterView.as_view()),
    path("activation/", ActivationConfirmView.as_view()),
    path("activation/renvoyer/", ActivationRequestView.as_view()),
    path("deconnexion/", LogoutView.as_view()),
    path("profil/", ProfileView.as_view()),
    path("mot-de-passe/", PasswordView.as_view()),
    path("mot-de-passe-oublie/", PasswordResetRequestView.as_view()),
    path("reinitialiser-mot-de-passe/", PasswordResetConfirmView.as_view()),
    path("utilisateurs/", AdminUserListView.as_view()),
    path("utilisateurs/<int:pk>/", AdminUserDetailView.as_view()),
    path("utilisateurs/<int:pk>/desactiver/", AdminUserDeactivateView.as_view()),
    path("utilisateurs/<int:pk>/reactiver/", AdminUserReactivateView.as_view()),
    path("utilisateurs/<int:pk>/supprimer/", AdminUserDeleteView.as_view()),
]
