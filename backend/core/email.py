"""Small email boundary shared by account and booking notifications."""

import logging
import threading

from django.conf import settings
from django.core.mail import EmailMultiAlternatives
from django.db import transaction


logger = logging.getLogger(__name__)


def send_email(*, subject, text_body, html_body, recipient):
    """Send one multipart email and keep provider failures out of user requests."""
    try:
        message = EmailMultiAlternatives(subject, text_body, to=[recipient])
        message.attach_alternative(html_body, "text/html")
        return message.send(fail_silently=False)
    except Exception as exc:
        # Do not put addresses, message content, tokens, or provider credentials in logs.
        logger.error("ZitouNet transactional email delivery failed (%s)", type(exc).__name__)
        return 0


def _async_delivery_enabled():
    """SMTP stays off the request thread; console/locmem stay synchronous for tests."""
    if not getattr(settings, "EMAIL_ASYNC", True):
        return False
    return "smtp" in str(getattr(settings, "EMAIL_BACKEND", "")).casefold()


def send_after_commit(callback):
    """Queue delivery after commit without blocking the HTTP response on SMTP."""

    def run():
        try:
            callback()
        except Exception as exc:
            logger.error("ZitouNet post-commit email task failed (%s)", type(exc).__name__)

    def schedule():
        if _async_delivery_enabled():
            threading.Thread(target=run, name="zitounet-email", daemon=True).start()
        else:
            run()

    transaction.on_commit(schedule, robust=True)
