from django.contrib.auth import authenticate, get_user_model, logout, update_session_auth_hash
from django.middleware.csrf import get_token
from django.utils import translation
from django.utils.decorators import method_decorator
from django.utils.translation import gettext as _
from django.views.decorators.csrf import csrf_protect
from rest_framework.exceptions import AuthenticationFailed
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle

from core.serializers import InputSerializer
from core.validation import error
from core.views import PrivateAPIView, paginated, validated
from .permissions import is_admin
from .serializers import (
    ActivationConfirmSerializer, ActivationRequestSerializer, AdminCreateUserSerializer,
    AdminUpdateUserSerializer, LoginOTPResendSerializer, LoginOTPVerifySerializer,
    LoginSerializer, PasswordResetConfirmSerializer, PasswordResetRequestSerializer,
    PasswordSerializer, ProfileInputSerializer, ProfileSerializer, RegistrationSerializer,
)
from .services import (
    create_user_as_admin, deactivate_user_as_admin, delete_user_as_admin, get_user_as_admin,
    reactivate_user_as_admin, register_account, update_profile, update_user_as_admin,
)
from .password_reset import confirm_password_reset, request_password_reset
from .activation import activate_account, plan_activation_email, request_activation
from .otp import resend_login_otp, start_login_otp, verify_login_otp


def session_data(request):
    return {"user": ProfileSerializer(request.user).data if request.user.is_authenticated else None,
            "csrfToken": get_token(request)}


class SessionView(PrivateAPIView):
    permission_classes = [AllowAny]

    def get(self, request):
        return Response(session_data(request))


@method_decorator(csrf_protect, name="dispatch")
class LoginView(PrivateAPIView):
    permission_classes = [AllowAny]
    authentication_classes = []
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "login"

    def post(self, request):
        data = LoginSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        user = authenticate(request=request, **data.validated_data)
        if user is None:
            raise AuthenticationFailed(_("Identifiants invalides ou compte inactif."), code="invalid_credentials")
        # Étape 1 : mot de passe OK → envoi OTP email (pas encore de session).
        payload = start_login_otp(request=request, user=user)
        payload["csrfToken"] = get_token(request)
        return Response(payload)


@method_decorator(csrf_protect, name="dispatch")
class LoginOTPVerifyView(PrivateAPIView):
    permission_classes = [AllowAny]
    authentication_classes = []
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "login_otp"

    def post(self, request):
        data = LoginOTPVerifySerializer(data=request.data)
        data.is_valid(raise_exception=True)
        verify_login_otp(
            request=request,
            challenge_token=data.validated_data["challenge"],
            code=data.validated_data["code"],
        )
        return Response(session_data(request))


@method_decorator(csrf_protect, name="dispatch")
class LoginOTPResendView(PrivateAPIView):
    permission_classes = [AllowAny]
    authentication_classes = []
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "login_otp_resend"

    def post(self, request):
        data = LoginOTPResendSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        payload = resend_login_otp(challenge_token=data.validated_data["challenge"])
        payload["csrfToken"] = get_token(request)
        return Response(payload)


@method_decorator(csrf_protect, name="dispatch")
class RegisterView(PrivateAPIView):
    permission_classes = [AllowAny]
    authentication_classes = []
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "register"

    def post(self, request):
        data = RegistrationSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        user = register_account(**data.validated_data, is_active=False)
        plan_activation_email(user, translation.get_language())
        return Response({"message": _("Compte créé. Consultez votre email pour activer votre compte.")}, status=201)


@method_decorator(csrf_protect, name="dispatch")
class ActivationRequestView(PrivateAPIView):
    permission_classes = [AllowAny]
    authentication_classes = []
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "activation_request"

    def post(self, request):
        data = ActivationRequestSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        return Response(request_activation(data.validated_data["email"], translation.get_language()))


@method_decorator(csrf_protect, name="dispatch")
class ActivationConfirmView(PrivateAPIView):
    permission_classes = [AllowAny]
    authentication_classes = []
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "activation_confirm"

    def post(self, request):
        data = ActivationConfirmSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        return Response(activate_account(data.validated_data["token"]))


class LogoutView(PrivateAPIView):
    def post(self, request):
        data = InputSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        logout(request)
        return Response(session_data(request))


class ProfileView(PrivateAPIView):
    def get(self, request):
        return Response(ProfileSerializer(request.user).data)

    def patch(self, request):
        data = ProfileInputSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        return Response(ProfileSerializer(update_profile(request.user, **data.validated_data)).data)


class PasswordView(PrivateAPIView):
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "login"

    def post(self, request):
        data = PasswordSerializer(data=request.data, context={"request": request})
        data.is_valid(raise_exception=True)
        if not request.user.check_password(data.validated_data["current_password"]):
            error("invalid_credentials", _("Identifiants invalides ou compte inactif."))
        request.user.set_password(data.validated_data["new_password"])
        request.user.must_change_password = False
        request.user.save(update_fields=["password", "must_change_password"])
        update_session_auth_hash(request, request.user)
        return Response(session_data(request))


class AdminUserListView(PrivateAPIView):
    def get(self, request):
        if not is_admin(request.user):
            error("permission_denied", _("Vous n'êtes pas autorisé à effectuer cette action."))
        archives = str(request.query_params.get("archives", "")).lower() in {"1", "true", "yes"}
        users = (
            get_user_model().objects
            .filter(is_active=not archives)
            .exclude(pk=request.user.pk)
            .order_by("username", "pk")
        )
        return paginated(request, users, ProfileSerializer)

    def post(self, request):
        if not is_admin(request.user):
            error("permission_denied", _("Vous n'êtes pas autorisé à effectuer cette action."))
        user = create_user_as_admin(auteur=request.user, **validated(AdminCreateUserSerializer, request))
        return Response(ProfileSerializer(user).data, status=201)


class AdminUserDetailView(PrivateAPIView):
    def get(self, request, pk):
        if not is_admin(request.user):
            error("permission_denied", _("Vous n'êtes pas autorisé à effectuer cette action."))
        return Response(ProfileSerializer(get_user_as_admin(auteur=request.user, user_id=pk)).data)

    def patch(self, request, pk):
        if not is_admin(request.user):
            error("permission_denied", _("Vous n'êtes pas autorisé à effectuer cette action."))
        user = update_user_as_admin(
            auteur=request.user, user_id=pk, **validated(AdminUpdateUserSerializer, request, partial=True),
        )
        return Response(ProfileSerializer(user).data)


class AdminUserDeactivateView(PrivateAPIView):
    http_method_names = ["post", "options"]

    def post(self, request, pk):
        if not is_admin(request.user):
            error("permission_denied", _("Vous n'êtes pas autorisé à effectuer cette action."))
        validated(InputSerializer, request)
        user = deactivate_user_as_admin(auteur=request.user, user_id=pk)
        return Response(ProfileSerializer(user).data)


class AdminUserReactivateView(PrivateAPIView):
    http_method_names = ["post", "options"]

    def post(self, request, pk):
        if not is_admin(request.user):
            error("permission_denied", _("Vous n'êtes pas autorisé à effectuer cette action."))
        validated(InputSerializer, request)
        user = reactivate_user_as_admin(auteur=request.user, user_id=pk)
        return Response(ProfileSerializer(user).data)


class AdminUserDeleteView(PrivateAPIView):
    http_method_names = ["post", "options"]

    def post(self, request, pk):
        if not is_admin(request.user):
            error("permission_denied", _("Vous n'êtes pas autorisé à effectuer cette action."))
        validated(InputSerializer, request)
        delete_user_as_admin(auteur=request.user, user_id=pk)
        return Response(status=204)


@method_decorator(csrf_protect, name="dispatch")
class PasswordResetRequestView(PrivateAPIView):
    permission_classes = [AllowAny]
    authentication_classes = []
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "password_reset"

    def post(self, request):
        data = PasswordResetRequestSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        return Response(request_password_reset(**data.validated_data))


@method_decorator(csrf_protect, name="dispatch")
class PasswordResetConfirmView(PrivateAPIView):
    permission_classes = [AllowAny]
    authentication_classes = []
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "password_reset_confirm"

    def post(self, request):
        data = PasswordResetConfirmSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        return Response(confirm_password_reset(**data.validated_data))
