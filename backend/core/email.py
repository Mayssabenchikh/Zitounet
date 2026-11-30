"""Small email boundary shared by account and booking notifications."""

import logging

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


def send_after_commit(callback):
    """Run delivery only after the surrounding business transaction commits."""
    transaction.on_commit(callback, robust=True)
