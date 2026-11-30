"""Entraînement expérimental uniquement. Aucun import par les chemins de réservation."""

from dataclasses import asdict
from datetime import timedelta
import hashlib
import json
import math
import platform

from .models import EvaluationDuree


MIN_TOTAL, MIN_TRAIN, MIN_TEST, MIN_DAYS = 100, 60, 20, 30


def split_chronologique(rows):
    ordered = sorted(rows, key=lambda row: (row.decision, row.identifiant))
    if len(ordered) < MIN_TOTAL:
        return [], [], 0, "effectif_total"
    boundary = ordered[len(ordered) - max(MIN_TEST, math.ceil(len(ordered) * .2))].decision
    test = [row for row in ordered if row.decision >= boundary]
    # Une étiquette doit déjà être connue à la première décision de validation.
    before = [row for row in ordered if row.decision < boundary]
    train = [row for row in before if row.fin < boundary]
    purged = len(before) - len(train)
    if len(train) < MIN_TRAIN or len(test) < MIN_TEST:
        return train, test, purged, "effectif_partition"
    if ordered[-1].decision - ordered[0].decision < timedelta(days=MIN_DAYS):
        return train, test, purged, "periode_trop_courte"
    return train, test, purged, None


def empreinte(rows):
    payload = json.dumps([asdict(row) for row in sorted(rows, key=lambda r: (r.decision, r.identifiant))],
                         default=lambda value: value.isoformat(), sort_keys=True, allow_nan=False)
    return hashlib.sha256(payload.encode()).hexdigest()


def exporter_artefact(pipeline):
    vectorizer, scaler, regressor = pipeline.steps[0][1], pipeline.steps[1][1], pipeline.steps[2][1]
    return {"schema": 1, "features": vectorizer.get_feature_names_out().tolist(),
            "mean": scaler.mean_.tolist(), "scale": scaler.scale_.tolist(),
            "coef": regressor.coef_.tolist(), "intercept": float(regressor.intercept_)}


def predire_artefact(artifact, features):
    """Lecture numérique JSON ; aucun objet pickle/joblib exécutable."""
    if not isinstance(artifact, dict) or type(artifact.get("schema")) is not int or artifact["schema"] != 1:
        raise ValueError("Unsupported artifact")
    names = artifact.get("features")
    if not isinstance(names, list) or not 0 < len(names) <= 10000 or any(not isinstance(n, str) for n in names) or len(set(names)) != len(names):
        raise ValueError("Invalid features")
    arrays = [artifact.get(key) for key in ("mean", "scale", "coef")]
    if any(not isinstance(values, list) or len(values) != len(names) for values in arrays):
        raise ValueError("Invalid dimensions")
    intercept = artifact.get("intercept")
    if any(type(v) not in (int, float) or not math.isfinite(v) for values in [*arrays, [intercept]] for v in values):
        raise ValueError("Non-finite artifact")
    mean, scale, coef = arrays
    if any(value <= 0 for value in scale):
        raise ValueError("Invalid scale")
    encoded = {f"{key}={value}" if isinstance(value, str) else key: 1.0 if isinstance(value, str) else float(value)
               for key, value in features.items()}
    if any(not math.isfinite(value) for value in encoded.values()):
        raise ValueError("Non-finite input")
    prediction = intercept + sum((encoded.get(name, 0) - m) / s * c for name, m, s, c in zip(names, mean, scale, coef))
    if not math.isfinite(prediction):
        raise ValueError("Non-finite output")
    return prediction


def evaluer(rows, *, source, exclusions=None, seed=None):
    if source not in EvaluationDuree.Source.values:
        raise ValueError("Invalid source")
    train, test, purged, reason = split_chronologique(rows)
    report = {"schema": 1, "usage": "experimental_uniquement", "activation_autorisee": False,
              "total_eligible": len(rows), "exclusions": exclusions or {},
              "entrainement": len(train), "validation": len(test), "purge": purged,
              "seuils": {"total": MIN_TOTAL, "entrainement": MIN_TRAIN, "validation": MIN_TEST, "jours": MIN_DAYS},
              "raison": reason, "mae_minutes": None, "mae_reference_minutes": None,
              "mae_arrondie_minutes": None, "empreinte_sha256": empreinte(rows),
              "seed_simulation": seed, "cible": "duree_ecoulee_debut_fin_reels_minutes"}
    artifact = {}
    if not reason:
        import sklearn
        from sklearn.feature_extraction import DictVectorizer
        from sklearn.linear_model import Ridge
        from sklearn.metrics import mean_absolute_error
        from sklearn.pipeline import make_pipeline
        from sklearn.preprocessing import StandardScaler

        pipeline = make_pipeline(DictVectorizer(sparse=False), StandardScaler(), Ridge(alpha=10, solver="svd"))
        pipeline.fit([row.features for row in train], [row.minutes for row in train])
        predictions = pipeline.predict([row.features for row in test])
        actual = [row.minutes for row in test]
        rounded = [max(15, math.ceil(float(value) / 15) * 15) for value in predictions]
        report.update(mae_minutes=float(mean_absolute_error(actual, predictions)),
                      mae_reference_minutes=float(mean_absolute_error(actual, [row.reference for row in test])),
                      mae_arrondie_minutes=float(mean_absolute_error(actual, rounded)),
                      premiere_decision_validation=test[0].decision.isoformat(),
                      derniere_fin_entrainement=max(row.fin for row in train).isoformat(),
                      derniere_decision_validation=test[-1].decision.isoformat(),
                      python=platform.python_version(), sklearn=sklearn.__version__,
                      hyperparametres={"alpha": 10, "solver": "svd"})
        artifact = exporter_artefact(pipeline)
    # allow_nan=False vérifie aussi la sérialisation avant toute écriture en base.
    json.dumps({"rapport": report, "artefact": artifact}, allow_nan=False)
    return EvaluationDuree.objects.create(source=source, statut="insuffisant" if reason else "evalue",
                                          rapport=report, artefact=artifact)
