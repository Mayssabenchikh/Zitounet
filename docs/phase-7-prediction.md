# PHASE 7 — Prédiction de durée et formule de référence

## Objectif

Préparer un modèle scikit-learn à partir des opérations terminées, conserver la
méthode et les paramètres de chaque estimation, puis mesurer son erreur face à
la formule existante. Les modèles expérimentaux ne doivent pas modifier les créneaux.

## Analyse de l'existant

La base locale contient une réservation historique de démonstration et **aucune
opération de trituration**. Il n'existe donc aucune durée réelle utilisable pour
entraîner ou évaluer un modèle réel. La réservation antérieure ne possède pas
de contexte d'estimation enregistré à l'époque : la migration laisse ce contexte
vide et son origine `non_verifiee`.

Le moteur calculait déjà `quantité / capacité × 60 + tampon`, avec arrondi au
quart d'heure supérieur. Cette formule reste la référence pour disponibilité,
réservation, recherche de créneaux et recommandations. Par exemple, 1 500 kg sur
une ligne de 1 000 kg/h, avec 15 minutes de tampon, donnent **105 minutes**.

## Explication

La MAE est la moyenne des écarts absolus entre durées estimées et mesurées,
exprimée en minutes. Une MAE de sept minutes sur une simulation ne démontre pas
une précision de sept minutes sur des opérations réelles.

L'évaluation utilise les décisions les plus récentes comme validation. Les
observations utilisées pour apprendre doivent être terminées avant la première
décision de validation : une opération encore en cours à cette date ne pouvait
pas fournir sa durée réelle au modèle. Les décisions simultanées restent du
même côté de la séparation. L'encodage et la normalisation sont ajustés uniquement
sur l'entraînement, comme recommandé par la documentation scikit-learn sur
les [fuites de données](https://scikit-learn.org/stable/common_pitfalls.html)
et la [validation des séries temporelles](https://scikit-learn.org/stable/modules/cross_validation.html).

Le modèle prédit la durée écoulée entre démarrage et fin réels, hors attente
avant démarrage. La formule conserve son tampon : son erreur est mesurée sur
la même cible et les mêmes opérations. Avant une éventuelle utilisation pour
réserver, il faudra aussi vérifier que la mesure couvre réellement préparation,
nettoyage et occupation de ligne. Une moyenne d'erreurs ne garantit pas qu'un
créneau soit assez long pour chaque opération.

## Implémentation

### Conserver les informations disponibles lors de l'estimation

Les nouvelles réservations enregistrent `estimation_duree` à leur création,
confirmation et replanification : quantité estimée, capacité, tampon, durée,
ligne, huilerie, début prévu, instant de capture, méthode `formule`, version
`formule-v1` et `modele_version: null`. Au démarrage, une copie est conservée
sur l'opération. Modifier ensuite une capacité ne réécrit pas ce contexte.

Les anciens enregistrements ne sont pas complétés avec les paramètres actuels.
Un contexte absent, incohérent ou capturé après le démarrage exclut l'opération.
Les transactions, verrous et l'exclusion PostgreSQL des réservations sont conservés.

### Qualifier l'origine des observations

Trois origines sont distinguées : `non_verifiee`, `reelle` et `fictive`.
Une opération nouvellement démarrée reste non vérifiée, même si sa réservation
provient de l'interface habituelle. Un administrateur doit examiner les mesures
et qualifier explicitement son origine avec un motif. La date et l'auteur sont
conservés, ainsi qu'un journal de chaque décision.

Les nouvelles réservations de `seed_demo` sont marquées fictives. Une relance
identifie aussi comme fictive sa réservation déjà présente, sans recréer son
contexte historique. Une opération issue d'une réservation fictive reste fictive
et ne peut pas être requalifiée en réelle ou non vérifiée.

L'historique d'apprentissage retient uniquement les opérations terminées,
qualifiées réelles, avec quantité réelle positive, dates cohérentes déjà passées,
contexte valide et sans indisponibilité connue pendant le traitement ni
notification d'incident en cours. Les exclusions sont comptées par motif.
Les écritures ORM/SQL directes contournent ces services et leur journal.

### Modèle expérimental et rapport

Le pipeline utilise `DictVectorizer`, `StandardScaler` et une régression Ridge
avec `alpha=10`, solveur `svd`, fixés avant l'évaluation. Les entrées sont :

- quantité **estimée** à la décision ;
- capacité et tampon conservés ; durée de référence correspondante ;
- identifiants d'huilerie et de ligne, encodés comme catégories ;
- mois prévu en heure tunisienne, représenté par sinus et cosinus.

La quantité réelle sert uniquement à vérifier que la mesure existe. Elle n'est
jamais une entrée du modèle. Les identités des personnes, observations libres,
fin réelle et durée réelle ne sont pas des variables prédictives.

Les prérequis d'évaluation sont 100 observations éligibles, au moins 60 pour
l'entraînement après purge, 20 pour la validation et 30 jours entre les premières
et dernières décisions. Environ 20 % des observations les plus récentes sont
réservées à la validation. Ces seuils sont des prérequis techniques choisis pour
le prototype ; **ils ne prouvent pas une fiabilité métier**.

Chaque exécution conserve une version UUID, sa source réelle ou simulation,
les effectifs, exclusions, purge, seuils, empreinte SHA-256 du jeu, hyperparamètres,
versions Python/scikit-learn, dates de séparation et trois mesures : MAE brute,
MAE après arrondi au quart d'heure et MAE de la formule sur les mêmes cas.
Si l'historique est insuffisant, les métriques restent `null` et aucun artefact
n'est enregistré. Aucun zéro d'erreur artificiel n'est produit.

Les coefficients, catégories et paramètres de normalisation sont conservés en
JSON numérique. La fonction expérimentale `predire_artefact` restitue la prédiction
et refuse dimensions, échelles ou nombres invalides. Aucun fichier pickle/joblib
n'est chargé ; la documentation explique les risques des
[formats exécutables de persistance](https://scikit-learn.org/stable/model_persistence.html).
Cette fonction reste expérimentale, sans route publique d'inférence.

### Commandes

Depuis la racine, après installation des dépendances et migrations :

```bash
# Lire les opérations qualifiées et enregistrer un bilan réel, même insuffisant.
.venv/bin/python backend/manage.py entrainer_duree

# Générer 160 observations artificielles en mémoire et un rapport distinct.
# Ne crée aucune réservation ni opération métier.
.venv/bin/python backend/manage.py entrainer_duree --simulation --seed 42
```

Les rapports sont ajoutés à la base configurée, jamais activés. La simulation
utilise une relation artificielle reproductible ; changer la graine ne doit pas
servir à sélectionner un résultat flatteur. L'évaluation est une commande de
maintenance, sans entraînement coûteux déclenché par une requête web.

### API et interface

`GET /api/predictions/etat/` est réservé aux administrateurs. Il retourne la
méthode de production, les effectifs éligibles/exclus et les derniers rapports
réel et simulé séparément. Il ne retourne ni artefact ni observations individuelles.

`POST /api/predictions/operations/<id>/qualifier/` reçoit `origine_donnees` et
`motif`. L'autorisation administrateur, les champs stricts et le CSRF sont
revérifiés. L'auteur vient de la session. Le détail du contrat figure dans le
[guide API](api.md).

Sur `/administration`, le panneau « Estimation des durées » affiche la formule
active, les effectifs et les rapports sans mélanger les simulations aux données
réelles. Les métriques absentes sont décrites comme non mesurables. Le panneau
existe en français, arabe RTL et anglais et gère chargement, erreur et refus
d'accès. La qualification s'effectue actuellement par l'API administrateur.

Le raccordement manquant de l'accueil aux textes déjà présents a également été
complété : bouton « Comment ça marche », déplacement du focus et parcours des
six étapes de fabrication. Le titre français personnalisé a été conservé.

## Fichiers concernés

| Ensemble | Rôle |
| --- | --- |
| `backend/predictions/estimation.py` | Estimation de production déterministe et capture du contexte |
| `backend/predictions/dataset.py` | Qualification technique de l'historique et variables disponibles à la décision |
| `backend/predictions/training.py`, `simulation.py` | Séparation chronologique, pipeline, métriques, JSON et simulation en mémoire |
| `backend/predictions/models.py`, `services.py`, `api.py`, `serializers.py`, `urls.py` | Rapports, journal de qualification, permissions et API privée |
| `backend/predictions/management/commands/entrainer_duree.py` | Évaluation réelle ou simulation explicite |
| `backend/bookings/models.py`, `services.py`, `serializers.py`, `management/commands/seed_demo.py` | Contexte conservé et provenance des données métier |
| `backend/bookings/migrations/0005_operationtrituration_contexte_estimation_and_more.py`, `backend/predictions/migrations/0001_initial.py` | Champs et tables ajoutés sans réécriture des anciennes mesures |
| `backend/config/settings.py`, `urls.py`, `backend/core/api.py`, `schema.py`, `backend/requirements.txt` | Application, routage, erreurs, OpenAPI et dépendance scikit-learn |
| `frontend/src/PredictionStatus.tsx`, `Dashboard.tsx`, `workspaceApi.ts`, `types.ts`, `workspace.css` | Suivi administrateur et raccordement de l'accueil |
| `frontend/src/i18n.ts`, `locales/*/predictions.json`, `backend/locale/*` | Traductions français/arabe/anglais |
| `backend/predictions/tests.py`, `frontend/src/Workspace.test.tsx`, `i18n.test.ts` | Tests du module, de l'interface et des catalogues |

## Tests et vérifications

```bash
.venv/bin/python scripts/compile_translations.py
.venv/bin/python scripts/test_postgres.py test --noinput -v 1
# Depuis frontend :
npm test
npm run build
```

- **215 tests backend réussis**, dont 23 nouveaux tests du module : contexte
  conservé, données anciennes, provenance, autorisations, audit, CSRF, incidents,
  exclusion des mesures futures, traductions, purge et séparation chronologiques,
  normalisation sur l'entraînement uniquement, MAE comparée, aller-retour JSON,
  nombres invalides, simulation sans écriture métier et formule inchangée.
- **39 tests frontend réussis**, TypeScript et build Vite réussis : séparation
  réel/simulé, absence de fausse métrique, erreur serveur, arabe RTL et anglais.
- Le parcours HTTP réel Vite → Django → PostgreSQL/PostGIS est inclus et passe.
- Les migrations additives ont été inspectées puis appliquées à la base locale.
  `check`, `makemigrations --check --dry-run` et `migrate --check` passent.
- Les catalogues couvrent 110 messages backend et 319 clés frontend par langue.
- Aucune inspection visuelle complète dans un navigateur n'a été réalisée.

## Résultat dans la base locale

La réservation existante et les zéro opérations sont conservées. La contrainte
PostgreSQL `booking_line_no_overlap` reste présente. Deux nouveaux rapports
distincts ont été enregistrés :

| Source | Résultat | Mesures |
| --- | --- | --- |
| Historique réel | Insuffisant : 0 observation éligible | MAE absente, aucun modèle entraîné |
| Simulation, graine 42 | 160 observations artificielles : 127 entraînement, 32 validation, 1 purgée | MAE modèle **7,05 min**, formule **6,49 min**, modèle arrondi **9,51 min** |

Le modèle simulé fait donc moins bien que la formule sur cette simulation.
Aucune recherche de paramètres n'a été faite pour améliorer artificiellement
ce résultat. Les créneaux utilisent toujours `formule-v1`, sans modèle actif.

L'environnement testé est Python 3.12.3, scikit-learn 1.9.1, NumPy 2.5.4,
SciPy 1.18.1, joblib 1.6.0, threadpoolctl 3.7.0, cloudpickle 3.1.2 et narwhals
2.27.1. La dépendance directe scikit-learn est fixée dans `requirements.txt`.

## Prochaine étape

La phase 8 complète les notifications internes et les statistiques réelles.
La collecte de durées et la qualification peuvent commencer dès maintenant.
Une activation future du modèle exige des observations représentatives, une
validation métier des mesures et des sous-estimations, des contrôles par huilerie,
ligne et saison, puis une validation sur des opérations futures. Cette phase ne
fournit aucun mécanisme d'activation automatique : un bon score isolé ne suffit pas.
