# PHASE 4 — Moteur de recommandation connecté au planning

## Objectif

Proposer des huileries proches disposant d'un créneau compatible avec une
quantité d'olives et une heure souhaitée, avec un classement compréhensible.

## Analyse de l'existant

La phase 3 fournissait les positions PostGIS, la recherche par rayon, la carte
React et la vérification d'un horaire précis. Le moteur de réservation validait
déjà la quantité, la durée, les horaires, les incidents et les conflits, sous
verrous PostgreSQL. Il ne cherchait pas le prochain créneau et ne classait pas
les alternatives. Les API d'authentification et de création de réservation
depuis React appartiennent à la phase 5.

## Explication

Un algorithme multicritère applique plusieurs règles dans un ordre explicite.
Ici, seules les huileries ayant un créneau vérifié entrent dans le classement.
Le tri est lexicographique : chaque critère départage les égalités du précédent.

| Priorité | Critère |
| --- | --- |
| 1 | Distance géographique PostGIS la plus faible, avant arrondi d'affichage |
| 2 | Début possible le plus tôt, donc décalage minimal par rapport à la demande |
| 3 | Durée de trituration la plus courte |
| 4 | Capacité de ligne la plus élevée |
| 5 | Identifiants stables pour départager les égalités restantes |

Exemple fictif : pour 1 500 kg, une ligne à 1 000 kg/h avec 15 minutes de
préparation demande 105 minutes. Une ligne à 2 000 kg/h demande 60 minutes,
après arrondi au quart d'heure supérieur. Parmi les huileries compatibles,
celle située à 1 km passe avant celle à 4 km même si son prochain début est
plus tardif, dans la limite d'attente demandée. À distance égale, le début le
plus tôt passe en premier.

Le décalage mesure la différence avec l'heure demandée, pas une file d'attente
observée sur place. La distance est à vol d'oiseau, sans calcul de trajet routier.
Ce moteur est un algorithme déterministe : il n'utilise aucun modèle entraîné
et ne prétend pas prédire une disponibilité future.

```mermaid
flowchart TD
    A[Position, quantité, date, rayon et décalage maximal] --> B[Huileries actives proches avec PostGIS]
    B --> C[Lignes actives et calcul de durée]
    C --> D[Recherche du premier intervalle libre dans les ouvertures]
    D --> E[Vérification par les règles de réservation sous verrous]
    E --> F[Une proposition par huilerie et classement]
    F --> G[Carte et formulaire prérempli]
```

## Implémentation

`chercher_prochain_creneau` explore les plages ouvertes dans l'ordre. Si une
fermeture, une indisponibilité ou une réservation bloque le rendez-vous, il
avance jusqu'à la fin de cet obstacle. Il évite ainsi de tester chaque minute.
Les intervalles sont de la forme `[début, fin[` : deux rendez-vous contigus
restent possibles. Une seule plage ouverte doit couvrir toute la durée.

Les demandes provisoires échues sont expirées avec leur historique avant la
recherche de conflits. Les incidents annulés sont ignorés ; une panne résolue
ne bloque que jusqu'à sa fin effective. Une opération encore `en_cours` dont
la fin prévue est passée bloque la ligne tant que sa fin réelle n'est pas
enregistrée. Cette dernière règle s'applique également à la création et à la
vérification ponctuelle des réservations.

Le candidat final est revalidé par `_availability`, utilisé par la création de
réservation. Chaque recherche de ligne utilise une transaction et respecte
l'ordre de verrouillage huilerie → ligne → réservations. Les propositions ne
sont pas conservées sous verrou après leur calcul : elles peuvent devenir
obsolètes et la demande de réservation doit vérifier de nouveau les règles.
La contrainte d'exclusion PostgreSQL reste la protection finale des écritures.

`RecommendationService` conserve le meilleur créneau de chaque huilerie, exclut
l'huilerie initiale si elle est fournie, trie les résultats et retourne jusqu'à
5 propositions par défaut. Il ne crée ni réservation, ni nouveau modèle.
La recherche peut cependant expirer une ancienne demande échue, comme les
services de disponibilité existants.

Sans résultat, la réponse propose des modifications de recherche : augmenter
le rayon, autoriser davantage de décalage ou changer la date. Aucune disponibilité
n'est attribuée à ces suggestions avant leur nouvelle vérification.

### API publique

`POST /api/huileries/recommandations/`, avec `Accept-Language: fr`, `ar` ou `en`.
Exemple de corps pour une date future à adapter :

```json
{
  "longitude": 10.76,
  "latitude": 34.74,
  "quantite_kg": "1500",
  "debut_prevu": "2027-01-15T09:00:00+01:00",
  "rayon_km": 50,
  "attente_max_minutes": 180,
  "huilerie_initiale_id": 1,
  "limite": 5
}
```

Les coordonnées sont obligatoires. Le rayon est strictement positif et limité
à 500 km. Le décalage maximal vaut de 0 à 10 080 minutes, et limite **le début**
du créneau ; la fin peut être plus tardive si l'ouverture le permet. La limite
de résultats vaut de 1 à 20. La date exige un fuseau explicite et doit être
future. La quantité suit exactement les règles des réservations.

La réponse contient `recommandations`, `suggestions`, `classement` et `verifie_le`
(fin de la recherche). Chaque proposition fournit l'huilerie publique, la ligne,
sa capacité, le tampon, le créneau, la durée, le décalage arrondi au supérieur,
le rang et un motif traduit accompagné d'un code stable. Elle n'expose aucune
réservation privée ou identité d'agriculteur/propriétaire.
`Cache-Control: no-store` est appliqué à la réponse réussie ; la position reste
dans le corps POST et n'est pas persistée par le service.

### Interface et langues

Après une vérification sans ligne disponible, les alternatives sont recherchées
automatiquement. Un bouton permet aussi de consulter les alternatives si le
créneau initial est libre. Le rayon et le décalage restent modifiables.

Le point de recherche validé sert d'origine. Sans ce point, la position de
l'huilerie initiale est utilisée avec une explication visible. Si aucune de ces
positions n'existe, l'interface invite à choisir un point ; aucune origine n'est
inventée. Les alternatives ne sont pas limitées au gouvernorat ou à la page de
catalogue courante : leur sélection ajoute le marqueur nécessaire à la carte.

Le bouton d'une proposition centre sa localisation sur la carte et préremplit
la quantité et l'horaire dans le formulaire de vérification. Les secondes et
millisecondes éventuelles sont conservées à la conversion en heure tunisienne.
La création de réservation depuis React sera raccordée à l'API authentifiée
de la phase 5 ; ce bouton ne présente jamais une demande comme enregistrée.

22 clés ont été ajoutées dans le domaine `recommendations` pour chacune des
trois langues, soit 87 clés frontend par langue. Cinq messages backend ont été
ajoutés et les catalogues `.po` / `.mo` compilés, soit 95 messages par langue.
Les noms propres restent inchangés. Les tests DOM contrôlent le passage arabe
RTL → anglais LTR, les libellés, la saisie de date LTR et `Accept-Language`.

## Fichiers créés ou modifiés

- `backend/bookings/services.py` : recherche de créneaux et contrôle des dépassements.
- `backend/mills/recommendations.py` : service et classement.
- `backend/mills/serializers.py` : validation de la requête.
- `backend/mills/api.py` et `backend/mills/urls.py` : endpoint public.
- `backend/mills/tests_recommendations.py` : 22 tests PostgreSQL/PostGIS et API.
- `backend/locale/fr/LC_MESSAGES/django.po` et `backend/locale/fr/LC_MESSAGES/django.mo`.
- `backend/locale/ar/LC_MESSAGES/django.po` et `backend/locale/ar/LC_MESSAGES/django.mo`.
- `backend/locale/en/LC_MESSAGES/django.po` et `backend/locale/en/LC_MESSAGES/django.mo`.
- `frontend/src/RecommendationPanel.tsx` : alternatives et modifications des critères.
- `frontend/src/AvailabilityPanel.tsx` et `frontend/src/App.tsx` : parcours et sélection sur carte.
- `frontend/src/api.ts`, `frontend/src/types.ts` : échanges et contrats TypeScript.
- `frontend/src/format.ts` : conversion sans perte de secondes/millisecondes.
- `frontend/src/i18n.ts` et `frontend/src/styles.css` : traductions et présentation.
- `frontend/src/locales/fr/recommendations.json`.
- `frontend/src/locales/ar/recommendations.json`.
- `frontend/src/locales/en/recommendations.json`.
- `frontend/src/App.test.tsx` et `frontend/src/i18n.test.ts` : parcours, langues et conversions.
- `README.md`, `frontend/README.md`, `docs/phase-4-recommandations.md` : guides.

## Tests et résultats

```bash
# Depuis la racine
.venv/bin/python scripts/test_postgres.py test mills.tests_recommendations --noinput -v 1
.venv/bin/python scripts/test_postgres.py test --noinput -v 1
.venv/bin/python backend/manage.py check
.venv/bin/python backend/manage.py makemigrations --check --dry-run

# Depuis frontend
npm test
npm run build
```

Résultats : **147 tests backend réussis**, dont 22 nouveaux, **16 tests frontend
réussis**, vérification TypeScript et build Vite réussis. Django ne signale
aucune erreur et aucune migration à créer. Les tests backend utilisent une
instance PostgreSQL/PostGIS temporaire, indépendante de la base existante.

Les cas couverts incluent conflits et contiguïté, horizon exact, ouvertures
insuffisantes, obstacles cumulés, réparation/annulation de panne, expiration
idempotente, ligne inactive, opération en dépassement, tri déterministe,
validation même sans candidat, confidentialité et motifs localisés. Le parcours
React vérifie les alternatives automatiques, l'élargissement explicite,
l'absence de GPS, la sélection sur carte, le préremplissage et le RTL/LTR.
Une proposition devenue occupée est refusée lors d'une nouvelle création.

Les tests frontend simulent les réponses HTTP ; les tests API interrogent le
véritable PostgreSQL/PostGIS via Django. Aucune inspection visuelle dans un
navigateur réel n'a été effectuée pour cette phase.

## Résultat et prochaine étape

Le moteur de recommandation et sa consultation multilingue sont opérationnels.
La recherche synchrone examine les lignes actives du rayon : une mesure de
performance sur un catalogue représentatif restera nécessaire avant une mise
en production. Le nombre de résultats retournés ne limite pas cette exploration.

Prochaine étape : phase 5, API d'authentification, profils et gestion métier
avec permissions, puis branchement de la demande de réservation depuis React.
