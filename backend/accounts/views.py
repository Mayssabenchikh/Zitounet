"""Vues MVT (HTML) pour l'authentification, le profil et le tableau de bord."""

from django.contrib import messages
from django.contrib.auth import authenticate, login, logout, update_session_auth_hash
from django.contrib.auth.decorators import login_required
from django.core.exceptions import ValidationError
from django.shortcuts import redirect, render
from django.utils import translation
from django.utils.translation import gettext as _
from django.views.decorators.http import require_http_methods

from bookings.access import visible_bookings
from bookings.statistics import compteurs
from core.mvt import apply_service_error
from mills.geography import rechercher_huileries
from .activation import plan_activation_email
from .forms import LoginForm, PasswordChangeForm, ProfileForm, RegistrationForm
from .services import register_account, update_profile


def home(request):
    mills_count = rechercher_huileries().count()
    context = {
        "mills_count": mills_count,
        "is_authenticated": request.user.is_authenticated,
    }
    if request.user.is_authenticated:
        bookings = visible_bookings(request.user)
        context["stats"] = compteurs(utilisateur=request.user, bookings=bookings)
    return render(request, "home.html", context)


@require_http_methods(["GET", "POST"])
def login_view(request):
    if request.user.is_authenticated:
        return redirect("home")
    form = LoginForm(request.POST or None)
    if request.method == "POST" and form.is_valid():
        user = authenticate(
            request,
            username=form.cleaned_data["username"],
            password=form.cleaned_data["password"],
        )
        if user is None:
            form.add_error(None, _("Identifiants invalides ou compte inactif."))
        else:
            login(request, user)
            messages.success(request, _("Connexion réussie."))
            next_url = request.GET.get("next") or "home"
            return redirect(next_url)
    return render(request, "accounts/login.html", {"form": form})


@require_http_methods(["GET", "POST"])
def register_view(request):
    if request.user.is_authenticated:
        return redirect("home")
    form = RegistrationForm(request.POST or None)
    if request.method == "POST" and form.is_valid():
        data = form.cleaned_data
        try:
            user = register_account(
                username=data["username"],
                email=data["email"],
                password=data["password"],
                first_name=data.get("first_name", ""),
                last_name=data.get("last_name", ""),
                phone_number=data.get("phone_number", ""),
                role=data["role"],
                preferred_language=data["preferred_language"],
                is_active=False,
            )
            plan_activation_email(user, translation.get_language())
            messages.success(
                request,
                _("Compte créé. Consultez votre email pour activer votre compte."),
            )
            return redirect("login")
        except ValidationError as exc:
            apply_service_error(form, exc)
    return render(request, "accounts/register.html", {"form": form})


@login_required
@require_http_methods(["POST"])
def logout_view(request):
    logout(request)
    messages.info(request, _("Vous êtes déconnecté."))
    return redirect("home")


@login_required
@require_http_methods(["GET", "POST"])
def profile_view(request):
    form = ProfileForm(request.POST or None, instance=request.user)
    password_form = PasswordChangeForm(request.user, request.POST or None, prefix="pwd")
    active = "profile"
    if request.method == "POST":
        if "save_profile" in request.POST and form.is_valid():
            try:
                update_profile(
                    request.user,
                    email=form.cleaned_data["email"],
                    first_name=form.cleaned_data["first_name"],
                    last_name=form.cleaned_data["last_name"],
                    phone_number=form.cleaned_data["phone_number"],
                    preferred_language=form.cleaned_data["preferred_language"],
                )
                messages.success(request, _("Profil mis à jour."))
                return redirect("profile")
            except ValidationError as exc:
                apply_service_error(form, exc)
        elif "change_password" in request.POST:
            active = "password"
            password_form = PasswordChangeForm(request.user, request.POST, prefix="pwd")
            if password_form.is_valid():
                request.user.set_password(password_form.cleaned_data["new_password"])
                request.user.save(update_fields=["password"])
                update_session_auth_hash(request, request.user)
                messages.success(request, _("Mot de passe modifié."))
                return redirect("profile")
    return render(
        request,
        "accounts/profile.html",
        {"form": form, "password_form": password_form, "active": active},
    )


@login_required
def dashboard(request):
    bookings = visible_bookings(request.user).order_by("debut_prevu", "pk")[:10]
    stats = compteurs(utilisateur=request.user, bookings=visible_bookings(request.user))
    return render(
        request,
        "accounts/dashboard.html",
        {"bookings": bookings, "stats": stats, "user": request.user},
    )
