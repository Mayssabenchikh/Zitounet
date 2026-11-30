# Frontend ZitouNet

Page `/huileries` : carte de Tunisie, recherche géographique et vérification des
créneaux, alternatives classées et sélection d'un horaire proposé sur la carte.
React/TypeScript, Vite, React Router, TanStack Query, React Leaflet,
react-i18next. Interface français/arabe RTL/anglais.
Connexion `/connexion` et inscription `/inscription` sont des pages complètes.
La fiche `/huileries/:id`, le profil `/profil` et les réservations privées
`/reservations` et `/reservations/:id` sont connectés aux API Django.
Les quatre espaces par rôle utilisent un layout partagé avec sidebar responsive ;
voir l'[audit](../docs/audit-fullstack.md) et le
[rapport d'intégration](../docs/integration-fullstack.md).
L'accueil `/`, les espaces métier, l'agenda et l'administration React sont
documentés dans le [rapport de phase 6](../docs/phase-6-interface.md).
La [refonte premium de l'accueil](../docs/refonte-premium.md) intègre le kit
`ZitouNet_Frontend_Assets_Premium` : Hero animé, carte connectée, illustrations,
navigation responsive et français/arabe RTL/anglais. Les captures sont disponibles
dans le rapport, avec les règles de repli vidéo et de provenance des visuels.

## Lancer dans l'environnement existant

Terminal backend, depuis `backend` :

```bash
../.venv/bin/python manage.py runserver
```

Autre terminal, depuis `frontend` :

```bash
npm run dev
```

Ouvrir l'adresse locale affichée par Vite, habituellement
`http://127.0.0.1:5173/huileries`. Le proxy `/api` cible Django sur le port 8000 ;
pour un autre port :

```bash
ZITOUNET_API_TARGET=http://127.0.0.1:8001 npm run dev
```

La géolocalisation navigateur est demandée uniquement au clic. Le choix sur la
carte ou la saisie des coordonnées fonctionne aussi sans autorisation GPS.
Les positions de recherche ne sont pas enregistrées dans le profil ou le
stockage navigateur ; seule la langue choisie est persistée.

## Nouvelle installation

Node.js `^20.19.0` ou `>=22.12.0`. Les versions sont fixées dans le fichier
`package-lock.json`. npm 11.6.2 a été utilisé temporairement pour contourner une
erreur interne de npm 10 dans cet environnement, sans remplacer npm système :

```bash
npx --yes npm@11.6.2 ci
```

## Vérifier et construire

```bash
npm test
npm run build
```

Dernière vérification : 69 tests DOM réussis ; TypeScript et build Vite réussis.
La commande `.venv/bin/python scripts/check_quality.py --browser`, depuis la
racine, ajoute la suite PostgreSQL/PostGIS et le parcours Chrome complet avec
des sessions séparées pour les quatre rôles et l'inscription. Voir la
[phase 9](../docs/phase-9-tests-qualite.md) et le
[rapport actuel](../docs/integration-fullstack.md).
Les tests API côté frontend utilisent des réponses fictives, isolées du code
de production. Le backend possède ses propres tests PostGIS et les échanges
réels via le proxy ont également été vérifiés. La refonte de l'accueil a été
contrôlée dans Chrome headless en FR/AR/EN sur desktop, et FR/AR sur mobile,
avec vérification du menu tablette, du poster vidéo et du défilement.

Les tuiles suivent les règles OpenStreetMap : attribution visible, cache normal,
pas de téléchargement en masse. L'URL est configurable via `VITE_TILE_URL` ;
le fournisseur doit autoriser l'usage prévu et son attribution doit être adaptée
si un autre fournisseur est choisi. Le chargement des tuiles nécessite Internet.

Les horaires sont saisis et affichés en `Africa/Tunis`. La consultation d'un
créneau ne crée aucune réservation. L'agriculteur connecté dispose d'un bouton
distinct « Demander ce créneau » : seul le succès du backend affiche une demande
en attente de confirmation par l'huilerie. Le parcours gère le conflit 409 et
actualise les disponibilités sans réessayer automatiquement une écriture.

Après une vérification sans ligne disponible, les autres huileries compatibles
sont recherchées automatiquement via `/api/huileries/recommandations/`. Le rayon
et le décalage maximal du début restent réglables. Le point de recherche validé
sert d'origine ; à défaut, l'origine est la position de l'huilerie initiale,
avec un message explicite. Sans position connue, la saisie d'un point est proposée.

Une alternative affiche la distance à vol d'oiseau, le créneau, la durée, le
décalage et le motif traduit. Sa sélection ajoute son marqueur à la carte et
préremplit la quantité et l'heure tunisienne, sans créer de réservation.
Le domaine `recommendations.json` existe en français, arabe et anglais ; les
tests couvrent le parcours et le changement RTL/LTR. Voir le
[rapport de phase 4](../docs/phase-4-recommandations.md).

## Sessions et profil

« Se connecter » rejoint `/connexion` et le lien d'inscription rejoint `/inscription`.
Les rôles publics restent agriculteur/propriétaire. Un visiteur souhaitant réserver
revient à la fiche publique avec sa quantité et son horaire après connexion.
`/reservations` et `/reservations/:id` consultent les réservations autorisées.
Depuis la fiche publique, la création réussie mène automatiquement au suivi individuel.
`/profil` modifie les coordonnées, la préférence linguistique et le mot de passe.
Les formulaires de gestion
propriétaire/agent sont accessibles dans `/gestion` selon les habilitations locales.

L'API utilise les cookies de session Django et un jeton CSRF récupéré avant chaque
écriture. Le proxy Vite conserve `Host` pour que le contrôle d'origine fonctionne.
Les profils, mots de passe et jetons ne sont pas persistés dans le stockage local.
Les requêtes privées sont isolées par compte et leurs données retirées du cache
à la déconnexion. Seule la langue d'affichage est conservée dans `localStorage`.

Le test backend `accounts.tests_proxy` lance un vrai proxy Vite temporaire vers
Django et vérifie connexion, CSRF, réservation et déconnexion dans PostgreSQL/PostGIS
isolé. Il est inclus dans la suite backend lorsque Node/Vite est installé. Les
tests DOM utilisent des réponses fictives et ne remplacent pas une inspection
visuelle dans un navigateur. Voir le [guide API](../docs/api.md) et le
[rapport de phase 5](../docs/phase-5-api.md).

## Espaces métier

- `/app/agriculteur`, `/app/proprietaire`, `/app/agent`, `/app/admin` : espaces propres aux rôles.
- `/tableau-de-bord` : alias vers l'espace du compte connecté.
- `/notifications`, `/statistiques` : pages privées dédiées, périmètres contrôlés par Django.
- `/gestion` et `/gestion/<id>` : fiche d'huilerie, GPS, lignes, horaires, incidents, équipe et transfert.
- `/reservations` : filtres, historique, confirmation/refus, replanification et opérations selon les droits.
- `/planning` : agenda journalier, en heure tunisienne, incluant les réservations traversant minuit.
- `/operations` : dates et quantités réellement enregistrées.
- `/administration` : annuaire et supervision pour administrateur ; lien vers Django Admin pour les comptes staff.

Le calendrier public d'une huilerie consulte `/api/huileries/<id>/creneaux/` après
une vérification. Il propose jusqu'à 12 créneaux sur 24 heures et permet de reprendre
l'horaire choisi pour le vérifier de nouveau. Il n'enregistre aucune réservation.

Les contrôles de gestion proviennent de `permissions` et `actions_autorisees`
renvoyés par Django, qui reste responsable de chaque autorisation et écriture.
Les nouvelles requêtes privées utilisent des clés contenant le compte courant ;
les changements de langue rechargent les données sans effacer les saisies ouvertes
de la même ressource. Le domaine `workspace.json` existe dans les trois langues.

Le proxy local relaie aussi `/admin` et `/static` vers Django pour la gestion
avancée. Les rôles système continuent d'être administrés dans l'interface Django
autorisée. Les indicateurs et notifications détaillés sont décrits dans la
[phase 8](../docs/phase-8-notifications-statistiques.md).

Dans `/administration`, « Estimation des durées » lit `/api/predictions/etat/` :
formule active, historique éligible, dernier bilan réel et dernière simulation
clairement séparés. Une métrique absente n'est pas affichée comme une erreur nulle.
Le domaine `predictions.json` est traduit dans les trois langues. Les modèles
expérimentaux ne changent pas les créneaux ; voir la [phase 7](../docs/phase-7-prediction.md).

Le panneau « Indicateurs de période » utilise `/api/indicateurs/` : dates tunisiennes,
données fictives exclues par défaut, occupation planifiée et comparaison des
mêmes opérations terminées. Les moyennes absentes restent non calculables.
Le domaine `insights.json` est disponible en français, arabe RTL et anglais.

Une réservation à replanifier peut demander une alternative par l'API privée.
La proposition arrive dans les notifications de l'agriculteur. Son lien ouvre
`/huileries?huilerie=…&quantite=…&debut=…`, consulte la fiche publique actuelle et
préremplit le formulaire sans réserver. Une notification peut être marquée lue
depuis le tableau de bord. Les emails ne sont pas ajoutés sans configuration SMTP.
