"""Authentification par nom d'utilisateur ou adresse email."""

from django.contrib.auth import get_user_model
from django.contrib.auth.backends import ModelBackend


class EmailOrUsernameBackend(ModelBackend):
    def authenticate(self, request, username=None, password=None, **kwargs):
        User = get_user_model()
        if username is None:
            username = kwargs.get(User.USERNAME_FIELD)
        if not username or password is None:
            return None

        user = self._find_user(username)
        if user is None:
            # Même coût relatif qu'un échec de mot de passe.
            User().set_password(password)
            return None
        if user.check_password(password) and self.user_can_authenticate(user):
            return user
        return None

    def _find_user(self, identifier):
        User = get_user_model()
        identifier = identifier.strip()
        try:
            return User.objects.get(username__iexact=identifier)
        except User.DoesNotExist:
            pass
        except User.MultipleObjectsReturned:
            return None
        matches = list(User.objects.filter(email__iexact=identifier)[:2])
        if len(matches) == 1:
            return matches[0]
        return None
