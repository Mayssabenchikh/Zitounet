"""Gestion des huileries sous les mêmes verrous que les réservations.

Les suppressions fonctionnelles désactivent les plages/membres ou annulent une
indisponibilité : les données et les liens historiques sont conservés.
"""

from datetime import datetime

from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from django.utils.translation import gettext as _

from accounts.permissions import (
    active_user, can_manage_members, can_manage_mill, can_report_breakdown, is_admin,
)
from bookings.models import Reservation
from bookings.notifications import notifier_incident_en_cours
from bookings.services import _change, _expire
from bookings.services import verifier_disponibilite_ligne as verifier_disponibilite_ligne
from core.validation import error, identifier
from .locking import lock_lines, lock_mill
from .models import Huilerie, HuilerieMembre, Indisponibilite, LigneTrituration, PlageOuverture


def _require(permitted):
    if not permitted:
        error("permission_denied", _("Vous n'êtes pas autorisé à effectuer cette action."))


def _text(value, limit=255, required=True):
    if not isinstance(value, str) or len(value.strip()) > limit or (required and not value.strip()):
        error("invalid_text", _("Le texte est vide, invalide ou trop long."))
    return value.strip()


def _integer(value, minimum=0):
    if type(value) is not int or not minimum <= value <= 2147483647:
        error("invalid_integer", _("Un nombre entier dans les limites autorisées est requis."))
    return value


def _boolean(value):
    if type(value) is not bool:
        error("invalid_boolean", _("Une valeur booléenne est requise."))
    return value


def _period(start, end, *, future_end=True):
    for value in (start, end):
        if not isinstance(value, datetime):
            error("invalid_datetime", _("Date invalide."))
        if timezone.is_naive(value):
            error("timezone_required", _("La date doit inclure un fuseau horaire."))
    if start >= end:
        error("invalid_period", _("La fin doit être postérieure au début."))
    if future_end and end <= timezone.now():
        error("past_period", _("La période doit se terminer dans le futur."))


def _fields(changes, allowed):
    if set(changes) - set(allowed):
        error("invalid_fields", _("Certains champs ne sont pas modifiables par cette action."))


def mettre_a_jour_photo_huilerie(*, auteur, huilerie_id, photo):
    """Remplace la photo d’une huilerie (JPEG/PNG/WebP, 2 Mo max)."""
    actor = active_user(auteur)
    allowed = {"image/jpeg", "image/png", "image/webp"}
    if photo is None:
        error("photo_required", _("Une photo est requise."))
    content_type = getattr(photo, "content_type", "") or ""
    if content_type not in allowed:
        error("invalid_photo", _("Formats acceptés : JPEG, PNG ou WebP."))
    size = getattr(photo, "size", 0) or 0
    if size <= 0 or size > 2 * 1024 * 1024:
        error("invalid_photo_size", _("La photo doit faire au maximum 2 Mo."))
    with transaction.atomic():
        mill = lock_mill(huilerie_id)
        _require(can_manage_mill(actor, mill) and mill.statut != Huilerie.Statut.ARCHIVEE)
        if mill.photo:
            mill.photo.delete(save=False)
        mill.photo = photo
        mill.save(update_fields=["photo"])
        return mill


def _owner(user_id):
    try:
        return get_user_model().objects.get(pk=identifier(user_id), role="proprietaire", is_active=True)
    except get_user_model().DoesNotExist:
        error("invalid_owner", _("Un propriétaire actif est requis."))


def _lock_all_lines(mill):
    return lock_lines(LigneTrituration.objects.filter(huilerie=mill).values_list("pk", flat=True))


def _covered(mill, booking, now):
    periods = PlageOuverture.objects.filter(huilerie=mill, active=True)
    if booking.statut == "en_cours":
        return periods.filter(statut="ouverte", debut__lte=now, fin__gt=now).exists() and not periods.filter(
            statut="fermee", debut__lte=now, fin__gt=now,
        ).exists()
    return periods.filter(
        statut="ouverte", debut__lte=booking.debut_prevu, fin__gte=booking.fin_prevue,
    ).exists() and not periods.filter(
        statut="fermee", debut__lt=booking.fin_prevue, fin__gt=booking.debut_prevu,
    ).exists()


def _interrupt_ongoing_operation(booking, *, now, reason):
    """Clôture l'opération ouverte sans effacer le début réel déjà enregistré."""
    from bookings.models import OperationTrituration

    try:
        operation = OperationTrituration.objects.select_for_update().get(reservation=booking)
    except OperationTrituration.DoesNotExist:
        return
    if operation.fin_reelle is not None:
        return
    if operation.debut_reel is None or now <= operation.debut_reel:
        return
    operation.fin_reelle = now
    note = _("Interrompue suite à une indisponibilité : %(motif)s") % {"motif": reason}
    operation.observation = f"{operation.observation}\n{note}".strip() if operation.observation else note
    operation.save(update_fields=["fin_reelle", "observation"])


def _impact(mill, actor, reason, *, line_ids=None, period=None, openings=False,
            ongoing=True, incident=None):
    """L'appelant détient déjà les verrous huilerie/lignes, avant les réservations.

    Les réservations futures passent à a_replanifier sans notifier l'agriculteur :
    les propositions sont générées après commit, puis le propriétaire valide.
    Une trituration déjà en cours touchée par une panne/indisponibilité est
    interrompue et passe aussi à a_replanifier (avec alerte agriculteur).
    """
    now = timezone.now()
    bookings = Reservation.objects.filter(
        ligne__huilerie=mill, statut__in=["en_attente", "confirmee", "en_retard", "en_cours"],
    ).filter(Q(fin_prevue__gt=now) | Q(statut="en_cours"))
    if line_ids is not None:
        bookings = bookings.filter(ligne_id__in=line_ids)
    if period:
        start, end = period
        overlap = Q(debut_prevu__lt=end, fin_prevue__gt=start)
        if start <= now < end:
            overlap |= Q(statut="en_cours")
        bookings = bookings.filter(overlap)
    impacted = []
    for booking in bookings.select_for_update(of=("self",)).order_by("pk"):
        if _expire(booking, now):
            continue
        if openings and _covered(mill, booking, now):
            continue
        if booking.statut == "en_cours":
            if not ongoing:
                continue
            if incident is not None:
                _interrupt_ongoing_operation(booking, now=now, reason=reason)
                notifier_incident_en_cours(booking, mill, reason, incident)
                _change(booking, "a_replanifier", actor, reason,
                        indisponibilite=incident, expire_le=None, notify=True)
                impacted.append(booking.pk)
            else:
                notifier_incident_en_cours(booking, mill, reason, incident)
        else:
            _change(booking, "a_replanifier", actor, reason,
                    indisponibilite=incident, expire_le=None, notify=False)
            impacted.append(booking.pk)
    if impacted:
        incident_id = incident.pk if incident is not None else None
        ids = list(impacted)

        def _after_commit():
            from bookings.replan_proposals import generer_propositions_impact
            generer_propositions_impact(ids, indisponibilite_id=incident_id)

        transaction.on_commit(_after_commit)
    return impacted


def creer_huilerie(*, auteur, nom, adresse, gouvernorat, telephone="",
                   tarif_trituration_tnd_kg=None):
    from .harvest import _money

    actor = active_user(auteur)
    _require(actor.role == "proprietaire")
    payload = {
        "proprietaire": actor, "nom": _text(nom, 150), "adresse": _text(adresse),
        "gouvernorat": _text(gouvernorat, 100), "telephone": _text(telephone, 20, required=False),
    }
    if tarif_trituration_tnd_kg is not None:
        payload["tarif_trituration_tnd_kg"] = _money(tarif_trituration_tnd_kg)
    return Huilerie.objects.create(**payload)


def modifier_huilerie(*, auteur, huilerie_id, **changes):
    from .harvest import _money

    actor = active_user(auteur)
    _fields(changes, {"nom", "adresse", "gouvernorat", "telephone", "statut", "tarif_trituration_tnd_kg"})
    with transaction.atomic():
        mill = lock_mill(huilerie_id)
        _require(can_manage_mill(actor, mill))
        old_status = mill.statut
        if old_status == Huilerie.Statut.ARCHIVEE:
            error("archived_mill", _("Une huilerie archivée ne peut plus être modifiée."))
        for name, value in changes.items():
            if name == "statut":
                if value not in Huilerie.Statut.values:
                    error("invalid_status", _("Statut invalide."))
                if value == Huilerie.Statut.ARCHIVEE:
                    error("use_archive_action", _("Utilisez l’action d’archivage pour conserver l’historique."))
            elif name == "tarif_trituration_tnd_kg":
                value = _money(value)
            else:
                value = _text(value, {"nom": 150, "adresse": 255, "gouvernorat": 100,
                                     "telephone": 20}[name], required=name != "telephone")
            setattr(mill, name, value)
        mill.save()
        if mill.statut != old_status and mill.statut != "active":
            _lock_all_lines(mill)
            _impact(mill, actor, _("Huilerie désactivée ou suspendue."))
        return mill


def archiver_huilerie(*, auteur, huilerie_id):
    """Soft-archive a mill, preserving records and safely replanning future bookings."""
    actor = active_user(auteur)
    with transaction.atomic():
        mill = lock_mill(huilerie_id)
        _require(can_manage_mill(actor, mill))
        if mill.statut == Huilerie.Statut.ARCHIVEE:
            return mill
        _lock_all_lines(mill)
        mill.statut = Huilerie.Statut.ARCHIVEE
        mill.archivee_le = timezone.now()
        mill.save(update_fields=["statut", "archivee_le"])
        _impact(mill, actor, _("Huilerie archivée ; les demandes futures doivent être replanifiées."))
        return mill


def transferer_huilerie(*, auteur, huilerie_id, proprietaire_id):
    actor = active_user(auteur)
    with transaction.atomic():
        mill = lock_mill(huilerie_id)
        _require(can_manage_members(actor, mill))
        if mill.statut == Huilerie.Statut.ARCHIVEE:
            error("archived_mill", _("Une huilerie archivée ne peut plus être modifiée."))
        owner = _owner(proprietaire_id)
        mill.proprietaire = owner
        mill.save(update_fields=["proprietaire"])
        HuilerieMembre.objects.filter(huilerie=mill, utilisateur=owner).update(active=False)
        return mill


def habiliter_membre(*, auteur, huilerie_id, utilisateur_id, role_local, peut_signaler_panne=False):
    actor = active_user(auteur)
    _boolean(peut_signaler_panne)
    if role_local not in HuilerieMembre.RoleLocal.values:
        error("invalid_role", _("Rôle local invalide."))
    with transaction.atomic():
        mill = lock_mill(huilerie_id)
        _require(can_manage_members(actor, mill))
        try:
            member = get_user_model().objects.get(pk=identifier(utilisateur_id), is_active=True)
        except get_user_model().DoesNotExist:
            error("inactive_user", _("Ce compte utilisateur est inactif ou introuvable."))
        if member.pk == mill.proprietaire_id or member.role not in {"agent", "proprietaire"}:
            error("invalid_member", _("Ce compte ne peut pas être habilité comme membre de l'huilerie."))
        membership, _created = HuilerieMembre.objects.update_or_create(
            huilerie=mill, utilisateur=member,
            defaults={"role_local": role_local, "active": True,
                      "peut_signaler_panne": peut_signaler_panne},
        )
        return membership


def creer_compte_agent(*, auteur, username, email, password, first_name="", last_name="", phone_number=""):
    """Le propriétaire ou l'administrateur crée un compte agent actif (hors fiche huilerie)."""
    from accounts.services import register_account

    actor = active_user(auteur)
    _require(is_admin(actor) or actor.role == "proprietaire")
    return register_account(
        username=_text(username, 150),
        email=email,
        password=password,
        first_name=_text(first_name, 150, required=False),
        last_name=_text(last_name, 150, required=False),
        phone_number=_text(phone_number, 20, required=False),
        role="agent",
        is_active=True,
    )


def _active_agent(*, auteur, agent_id):
    actor = active_user(auteur)
    _require(is_admin(actor) or actor.role == "proprietaire")
    try:
        return get_user_model().objects.select_for_update().get(
            pk=identifier(agent_id), role="agent", is_active=True,
        )
    except get_user_model().DoesNotExist:
        error("agent_not_found", _("Compte agent introuvable."))


def consulter_compte_agent(*, auteur, agent_id):
    actor = active_user(auteur)
    _require(is_admin(actor) or actor.role == "proprietaire")
    try:
        return get_user_model().objects.get(pk=identifier(agent_id), role="agent", is_active=True)
    except get_user_model().DoesNotExist:
        error("agent_not_found", _("Compte agent introuvable."))


def modifier_compte_agent(*, auteur, agent_id, **changes):
    """Met à jour le profil d’un agent ; mot de passe optionnel."""
    from accounts.services import _email_available, unique_account
    from django.contrib.auth.password_validation import validate_password

    allowed = {"username", "email", "first_name", "last_name", "phone_number", "password"}
    unknown = set(changes) - allowed
    if unknown:
        error("invalid_fields", _("Champs non autorisés."))
    with unique_account():
        with transaction.atomic():
            agent = _active_agent(auteur=auteur, agent_id=agent_id)
            updates = []
            if "username" in changes:
                agent.username = _text(changes["username"], 150)
                updates.append("username")
            if "email" in changes:
                agent.email = _email_available(changes["email"], agent.pk)
                updates.append("email")
            if "first_name" in changes:
                agent.first_name = _text(changes["first_name"], 150, required=False)
                updates.append("first_name")
            if "last_name" in changes:
                agent.last_name = _text(changes["last_name"], 150, required=False)
                updates.append("last_name")
            if "phone_number" in changes:
                agent.phone_number = _text(changes["phone_number"], 20, required=False)
                updates.append("phone_number")
            if changes.get("password"):
                validate_password(changes["password"], agent)
                agent.set_password(changes["password"])
                updates.append("password")
            if updates:
                agent.save(update_fields=updates)
            return agent


def desactiver_compte_agent(*, auteur, agent_id):
    """Désactive un compte agent et retire ses habilitations actives (données conservées)."""
    with transaction.atomic():
        agent = _active_agent(auteur=auteur, agent_id=agent_id)
        agent.is_active = False
        agent.save(update_fields=["is_active"])
        HuilerieMembre.objects.filter(utilisateur=agent, active=True).update(active=False)
        return agent


def revoquer_membre(*, auteur, huilerie_id, utilisateur_id):
    actor = active_user(auteur)
    with transaction.atomic():
        mill = lock_mill(huilerie_id)
        _require(can_manage_members(actor, mill))
        try:
            membership = HuilerieMembre.objects.get(huilerie=mill, utilisateur_id=identifier(utilisateur_id))
        except HuilerieMembre.DoesNotExist:
            error("member_not_found", _("Membre de l'huilerie introuvable."))
        membership.active = False
        membership.save(update_fields=["active"])
        return membership


def creer_ligne(*, auteur, huilerie_id, nom, capacite_kg_h, tampon_minutes=15):
    actor = active_user(auteur)
    with transaction.atomic():
        mill = lock_mill(huilerie_id)
        _require(can_manage_mill(actor, mill))
        return LigneTrituration.objects.create(
            huilerie=mill, nom=_text(nom, 100), capacite_kg_h=_integer(capacite_kg_h, 1),
            tampon_minutes=_integer(tampon_minutes),
        )


def modifier_ligne(*, auteur, ligne_id, **changes):
    actor = active_user(auteur)
    _fields(changes, {"nom", "capacite_kg_h", "tampon_minutes", "active"})
    line_id = identifier(ligne_id)
    with transaction.atomic():
        line = lock_lines([line_id])[line_id]
        _require(can_manage_mill(actor, line.huilerie))
        recalcul = any(name in changes and getattr(line, name) != changes[name]
                       for name in ("capacite_kg_h", "tampon_minutes"))
        deactivated = changes.get("active") is False and line.active
        for name, value in changes.items():
            if name == "nom":
                value = _text(value, 100)
            elif name == "active":
                value = _boolean(value)
                if value and not line.active and Indisponibilite.objects.a_linstant(timezone.now()).filter(ligne=line).exists():
                    error("unresolved_breakdown", _("Résolvez les indisponibilités en cours avant de réactiver la ligne."))
            else:
                value = _integer(value, 1 if name == "capacite_kg_h" else 0)
            setattr(line, name, value)
        line.save()
        if deactivated or recalcul:
            _impact(line.huilerie, actor, _("Paramètres ou activation de la ligne modifiés."),
                    line_ids=[line.pk], ongoing=deactivated)
        return line


def definir_plage_ouverture(*, auteur, huilerie_id, debut, fin, statut="ouverte", motif=""):
    actor = active_user(auteur)
    _period(debut, fin)
    if statut not in PlageOuverture.Statut.values:
        error("invalid_status", _("Statut invalide."))
    reason = _text(motif, required=statut == "fermee")
    with transaction.atomic():
        mill = lock_mill(huilerie_id)
        _require(can_manage_mill(actor, mill))
        _lock_all_lines(mill)
        period = PlageOuverture.objects.create(
            huilerie=mill, debut=debut, fin=fin, statut=statut, motif=reason,
        )
        if statut == "fermee":
            _impact(mill, actor, reason, period=(debut, fin), openings=True)
        return period


def _locked_period(period_id):
    try:
        snapshot = PlageOuverture.objects.get(pk=identifier(period_id))
    except PlageOuverture.DoesNotExist:
        error("opening_not_found", _("Plage d'ouverture introuvable."))
    mill = lock_mill(snapshot.huilerie_id)
    _lock_all_lines(mill)
    return mill, PlageOuverture.objects.select_for_update().get(pk=snapshot.pk)


def modifier_plage_ouverture(*, auteur, plage_id, **changes):
    actor = active_user(auteur)
    _fields(changes, {"debut", "fin", "statut", "motif", "active"})
    with transaction.atomic():
        mill, period = _locked_period(plage_id)
        _require(can_manage_mill(actor, mill))
        for name, value in changes.items():
            setattr(period, name, value)
        _period(period.debut, period.fin, future_end=period.active)
        _boolean(period.active)
        if period.statut not in PlageOuverture.Statut.values:
            error("invalid_status", _("Statut invalide."))
        period.motif = _text(period.motif, required=period.active and period.statut == "fermee")
        period.save()
        _impact(mill, actor, period.motif or _("Horaires d'ouverture modifiés."), openings=True)
        return period


def retirer_plage_ouverture(*, auteur, plage_id):
    return modifier_plage_ouverture(auteur=auteur, plage_id=plage_id, active=False)


def declarer_indisponibilite(*, auteur, ligne_id, debut, fin, motif, nature="panne"):
    actor = active_user(auteur)
    _period(debut, fin)
    reason = _text(motif)
    if nature not in Indisponibilite.Nature.values:
        error("invalid_incident_type", _("Nature d'indisponibilité invalide."))
    line_id = identifier(ligne_id)
    with transaction.atomic():
        line = lock_lines([line_id])[line_id]
        _require(can_report_breakdown(actor, line.huilerie) if nature == "panne"
                 else can_manage_mill(actor, line.huilerie))
        incident = Indisponibilite.objects.create(
            ligne=line, debut=debut, fin=fin, motif=reason, nature=nature, declaree_par=actor,
        )
        _impact(line.huilerie, actor, reason, line_ids=[line.pk], period=(debut, fin), incident=incident)
        return incident


def _locked_incident(incident_id):
    try:
        snapshot = Indisponibilite.objects.get(pk=identifier(incident_id))
    except Indisponibilite.DoesNotExist:
        error("incident_not_found", _("Indisponibilité introuvable."))
    line = lock_lines([snapshot.ligne_id])[snapshot.ligne_id]
    return line, Indisponibilite.objects.select_for_update().get(pk=snapshot.pk)


def prolonger_indisponibilite(*, auteur, indisponibilite_id, fin):
    actor = active_user(auteur)
    with transaction.atomic():
        line, incident = _locked_incident(indisponibilite_id)
        _require(can_manage_mill(actor, line.huilerie))
        _period(incident.fin, fin)
        if incident.annulee or incident.resolue_le:
            error("incident_closed", _("Cette indisponibilité est déjà clôturée."))
        old_end = incident.fin
        incident.fin = fin
        incident.save(update_fields=["fin"])
        _impact(line.huilerie, actor, incident.motif, line_ids=[line.pk],
                period=(old_end, fin), incident=incident)
        return incident


def resoudre_indisponibilite(*, auteur, indisponibilite_id, resolution):
    actor = active_user(auteur)
    reason = _text(resolution)
    with transaction.atomic():
        line, incident = _locked_incident(indisponibilite_id)
        _require(can_manage_mill(actor, line.huilerie))
        if incident.annulee or incident.resolue_le:
            error("incident_closed", _("Cette indisponibilité est déjà clôturée."))
        now = timezone.now()
        if now <= incident.debut:
            error("incident_not_started", _("Une indisponibilité future doit être annulée, pas résolue."))
        incident.resolue_le = now
        incident.cloturee_par = actor
        incident.resolution = reason
        incident.save(update_fields=["resolue_le", "cloturee_par", "resolution"])
        return incident


def annuler_indisponibilite(*, auteur, indisponibilite_id, motif):
    actor = active_user(auteur)
    reason = _text(motif)
    with transaction.atomic():
        line, incident = _locked_incident(indisponibilite_id)
        _require(can_manage_mill(actor, line.huilerie))
        if incident.resolue_le:
            error("incident_closed", _("Cette indisponibilité est déjà clôturée."))
        if incident.debut <= timezone.now():
            error("incident_already_started", _("Une indisponibilité commencée doit être résolue, pas annulée."))
        if not incident.annulee:
            incident.annulee = True
            incident.cloturee_par = actor
            incident.resolution = reason
            incident.save(update_fields=["annulee", "cloturee_par", "resolution"])
        return incident
