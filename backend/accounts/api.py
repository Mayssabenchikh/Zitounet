from django.contrib.auth import authenticate, get_user_model, login, logout, update_session_auth_hash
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
from core.views import PrivateAPIView, paginated
from .permissions import is_admin
from .serializers import LoginSerializer, PasswordSerializer, ProfileInputSerializer, ProfileSerializer, RegistrationSerializer
from .services import register_account, update_profile
from .serializers import PasswordResetConfirmSerializer, PasswordResetRequestSerializer
from .password_reset import confirm_password_reset, request_password_reset
from .activation import activate_account, plan_activation_email, request_activation
from .serializers import ActivationConfirmSerializer, ActivationRequestSerializer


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
        login(request, user)
        request.user = user
        return Response(session_data(request))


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
        request.user.save(update_fields=["password"])
        update_session_auth_hash(request, request.user)
        return Response(session_data(request))


class AdminUserListView(PrivateAPIView):
    def get(self, request):
        if not is_admin(request.user):
            error("permission_denied", _("Vous n'êtes pas autorisé à effectuer cette action."))
        return paginated(request, get_user_model().objects.order_by("pk"), ProfileSerializer)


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
