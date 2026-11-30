from django.utils.translation import gettext as _
from rest_framework.authentication import SessionAuthentication
from rest_framework.exceptions import PermissionDenied


class LocalizedSessionAuthentication(SessionAuthentication):
    def enforce_csrf(self, request):
        try:
            super().enforce_csrf(request)
        except PermissionDenied as exc:
            raise PermissionDenied(
                _("La vérification de sécurité a échoué. Rechargez la session et réessayez."),
                code="csrf_failed",
            ) from exc
