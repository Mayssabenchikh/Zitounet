"""Estimation litres / paiement avant réservation (indicatif marché Tunisie)."""

from decimal import Decimal, ROUND_HALF_UP

from django.shortcuts import get_object_or_404
from django.utils.translation import gettext as _

from core.validation import error, identifier
from .models import Huilerie, HuilerieTypeOlive, TypeOlive


def _pct(value):
    try:
        pct = Decimal(str(value))
    except Exception:
        error("invalid_yield", _("Rendement invalide."))
    if not pct.is_finite() or pct <= 0 or pct >= 100:
        error("invalid_yield", _("Le rendement doit être compris entre 0 et 100 %."))
    return pct.quantize(Decimal("0.01"))


def _money(value):
    try:
        amount = Decimal(str(value))
    except Exception:
        error("invalid_tariff", _("Tarif invalide."))
    if not amount.is_finite() or amount <= 0:
        error("invalid_tariff", _("Le tarif doit être positif."))
    return amount.quantize(Decimal("0.001"))


def _kg(value):
    try:
        quantity = Decimal(str(value))
    except Exception:
        error("invalid_quantity", _("Quantité invalide."))
    if not quantity.is_finite() or quantity <= 0:
        error("invalid_quantity", _("La quantité doit être positive."))
    return quantity.quantize(Decimal("0.01"))


def rendement_effectif(*, huilerie: Huilerie, type_olive: TypeOlive) -> Decimal:
    override = HuilerieTypeOlive.objects.filter(huilerie=huilerie, type_olive=type_olive).first()
    if override is not None:
        return _pct(override.rendement_huile_pct)
    return _pct(type_olive.rendement_huile_pct)


def estimer_recolte(*, huilerie_id, type_olive_id, quantite_kg):
    mill = get_object_or_404(Huilerie.objects.filter(statut=Huilerie.Statut.ACTIVE), pk=identifier(huilerie_id))
    variety = get_object_or_404(TypeOlive.objects.filter(actif=True), pk=identifier(type_olive_id))
    quantity = _kg(quantite_kg)
    yield_pct = rendement_effectif(huilerie=mill, type_olive=variety)
    tariff = _money(mill.tarif_trituration_tnd_kg)
    litres = (quantity * yield_pct / Decimal("100")).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    payment = (quantity * tariff).quantize(Decimal("0.001"), rounding=ROUND_HALF_UP)
    return {
        "huilerie_id": mill.pk,
        "type_olive_id": variety.pk,
        "type_olive_code": variety.code,
        "type_olive_nom": variety.nom_fr,
        "quantite_kg": str(quantity),
        "rendement_huile_pct": str(yield_pct),
        "litres_estimes": str(litres),
        "tarif_tnd_kg": str(tariff),
        "paiement_estime_tnd": str(payment),
        "indicatif": True,
    }


def snapshot_estimation(*, mill: Huilerie, type_olive: TypeOlive, quantite_kg):
    quantity = _kg(quantite_kg)
    yield_pct = rendement_effectif(huilerie=mill, type_olive=type_olive)
    tariff = _money(mill.tarif_trituration_tnd_kg)
    litres = (quantity * yield_pct / Decimal("100")).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    payment = (quantity * tariff).quantize(Decimal("0.001"), rounding=ROUND_HALF_UP)
    return {
        "type_olive": type_olive,
        "rendement_huile_pct_applique": yield_pct,
        "litres_estimes": litres,
        "tarif_tnd_kg_applique": tariff,
        "paiement_estime_tnd": payment,
    }
