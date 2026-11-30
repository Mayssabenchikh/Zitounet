# ZitouNet 

Plateforme académique de réservation de créneaux de trituration dans les huileries
tunisiennes. Le projet est en cours de développement : audit et moteur métier de
réservation, gestion des huileries, carte géographique et moteur de recommandation
réalisés. L'API authentifiée et le parcours React permettent maintenant de créer
un compte, demander un créneau, consulter ses réservations et modifier son profil.
Les espaces de gestion des huileries, le suivi des opérations, le planning
journalier et la supervision administrateur sont maintenant connectés.
Le module de prédiction de durée est préparé et évalué séparément sur simulation.
La formule reste active, faute d'historique réel suffisant. Les notifications
internes et les emails transactionnels après commit couvrent les événements
actuellement raccordés. L'envoi réel dépend d'une configuration SMTP valide.
L'accueil bénéficie d'une [refonte premium](docs/refonte-premium.md) utilisant
le kit fourni, avec paysage animé, carte connectée et interface FR/AR/EN responsive.
Les pages complètes `/connexion` et `/inscription`, les fiches publiques et les
quatre espaces par rôle sont intégrés aux sessions et API Django existantes.
Le lien « Mot de passe oublié ? » permet la réinitialisation par email ; voir la
[configuration Gmail et SMTP](docs/mot-de-passe-oublie.md).
Voir l'[audit full-stack](docs/audit-fullstack.md) et le
[rapport d'intégration](docs/integration-fullstack.md).

## Architecture MVT (présentation académique)

Le backend Django respecte l’architecture **Model – View – Template** pour les
parcours HTML : modèles métier, vues dans `views.py`, formulaires dans `forms.py`,
templates héritant de `templates/base.html`. L’API REST (`/api/…`) et la SPA React
restent disponibles pour l’interface riche ; **React n’est pas le « T » de MVT**.

Voir [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) pour la structure, les rôles MVT,
les URLs et le parcours d’une requête.

Démonstration HTML (sans Vite) :

```bash
cd backend
../.venv/bin/python manage.py runserver
```

Puis ouvrir `http://127.0.0.1:8000/` (accueil, `/connexion/`, `/huileries/`, `/reservations/`).

## Documentation

- [Architecture MVT](docs/ARCHITECTURE.md)
- [Phase 0 : audit de l'existant](docs/audit-phase-0.md)
- [Phase 1 : réservations, permissions, expiration et i18n](docs/phase-1-reservations.md)
- [Phase 2 : gestion des huileries, horaires, pannes et notifications](docs/phase-2-huileries.md)
- [Phase 3 : localisation PostGIS et carte multilingue](docs/phase-3-localisation.md)
- [Phase 4 : recommandations et créneaux compatibles](docs/phase-4-recommandations.md)
- [Phase 5 : API authentifiée et demandes de réservation](docs/phase-5-api.md)
- [Phase 6 : espaces métier React et calendrier](docs/phase-6-interface.md)
- [Phase 7 : prédiction expérimentale et formule de référence](docs/phase-7-prediction.md)
- [Phase 8 : notifications internes et statistiques](docs/phase-8-notifications-statistiques.md)
- [Phase 9 : tests reproductibles et parcours Chrome](docs/phase-9-tests-qualite.md)
- [Refonte premium : composition, assets et aperçus](docs/refonte-premium.md)
- [Audit full-stack : inventaire des API, rôles et écrans](docs/audit-fullstack.md)
- [Intégration full-stack : authentification, routing et dashboards](docs/integration-fullstack.md)
- [Guide API : routes, permissions et CSRF](docs/api.md)
- [Mot de passe oublié : parcours et configuration Gmail](docs/mot-de-passe-oublie.md)
- [Catalogue : sources et règles d'import des huileries](docs/catalogue-huileries.md)
- [Configuration de déploiement PostgreSQL et HTTPS](docs/deploiement.md)
- [Installation géographique : commandes et historique](docs/phase-3-prerequis.md)

## Lancement local existant

Python 3.12, Django 5.2 et PostgreSQL 16. L'environnement `.venv` se trouve à la
racine. Les paramètres locaux restent dans `backend/.env`, ignoré par Git.
`backend/.env.example` décrit les variables sans secret réel ; ne pas copier
ce fichier par-dessus un `.env` déjà configuré.

```bash
cd backend
../.venv/bin/python manage.py check
../.venv/bin/python manage.py migrate
../.venv/bin/python manage.py runserver
```

Administration Django : `/admin/`. Catalogue et recherche : `/api/huileries/`.
Contrat OpenAPI : `/api/schema/`. La migration additive de langue préférée
`accounts.0002_user_preferred_language` est appliquée dans la base locale.
Le fichier `backend/requirements.txt` fixe les dépendances effectivement utilisées.
Sur un nouvel environnement seulement : `python -m pip install -r backend/requirements.txt`.
PostgreSQL 16 et PostGIS 3.4.2 sont installés. Le cluster système peut être
arrêté ; vérifier son état avec `pg_lsclusters` avant le lancement. Les tests
utilisent le cluster PostgreSQL/PostGIS temporaire décrit plus bas. GDAL et GEOS
sont installés. GNU gettext reste absent ;
le compilateur Python fourni traite les catalogues actuels. Les scripts de test
n'effectuent aucune installation système.

Dans un deuxième terminal :

```bash
cd frontend
npm run dev
```

Ouvrir l'adresse imprimée par Vite, généralement `http://127.0.0.1:5173/` pour
l'accueil, puis `/huileries` pour la carte.
Voir le [guide frontend](frontend/README.md) pour une nouvelle installation,
les tests et la configuration du proxy Django.

## Vérification indépendante de la base existante

Depuis la racine, sans arrêter le serveur PostgreSQL local :

```bash
.venv/bin/python scripts/check_quality.py --browser
```

Cette commande compile les traductions, teste React, construit le frontend puis
lance Django sur PostgreSQL/PostGIS temporaire, avec un parcours Chrome réel.
Sans Chrome/Chromium, omettre `--browser` : seul le test navigateur sera ignoré.
Aucune installation n'est effectuée automatiquement. Voir la
[phase 9](docs/phase-9-tests-qualite.md) pour les prérequis, tests ciblés et limites.

Pour la suite backend seule :

```bash
.venv/bin/python scripts/compile_translations.py
.venv/bin/python scripts/test_postgres.py test --noinput -v 1
```

Le script utilise une instance PostgreSQL temporaire privée et la nettoie après
exécution. Ne pas remplacer ces tests par SQLite : les exclusions GiST et les
verrous PostgreSQL font partie des règles à vérifier.

Dernière suite complète avec navigateur (18 octobre 2026) : **254 tests backend réussis**, dont concurrence de créations,
contrainte d'exclusion avec écritures simultanées, transitions, permissions,
expiration, gestion des horaires/pannes/réparations, notifications privées et
traductions français/arabe/anglais, distances et recherches PostGIS, permissions
GPS, CSRF, API de la carte, recommandations, calendrier, API privées, qualification
de l'historique, évaluation chronologique des durées, indicateurs et propositions
privées d'huilerie, récupération du mot de passe, cohérence des migrations et parcours Chrome. **76 tests frontend
réussis**, compilation TypeScript et build Vite réussis. Un test HTTP réel
Vite/Django/PostGIS vérifie connexion, CSRF, demande, conflit, déconnexion et
accès à la page de connexion de l'administration Django.
Il s'exécute si Node et les dépendances frontend sont installés ; sinon ce seul
test est ignoré, sans installation automatique.
Le parcours Chrome utilise des sessions séparées pour les quatre rôles et l'inscription,
avec gestion de ligne, panne, démarrage/fin d'opération et suivi individuel. Il vérifie les demandes
concurrentes, le conflit 409, la confidentialité, la confirmation et l'annulation,
puis le basculement FR/AR/EN sur mobile. La phase 9 corrige aussi l'accès direct
à `/administration` via Vite et l'actualisation du calendrier après une demande.
L'accueil premium a été contrôlé dans Chrome headless : desktop FR/AR/EN,
mobile FR/AR, menu tablette, pause vidéo et réduction des mouvements.
Les [captures et limites de vérification](docs/refonte-premium.md) sont documentées.

## Commandes métier

Depuis `backend` :

```bash
# Idempotente, à planifier chaque minute pour le fonctionnement permanent.
../.venv/bin/python manage.py expirer_reservations

# Exemple fictif, choisir une date future ; crée des données dans la base configurée.
../.venv/bin/python manage.py seed_demo --date 2027-01-15 --localiser

# Évaluation expérimentale de l'historique réel ; conserve un bilan si insuffisant.
../.venv/bin/python manage.py entrainer_duree

# Rapport fictif distinct ; aucune réservation ni opération créée.
../.venv/bin/python manage.py entrainer_duree --simulation --seed 42
```

Le délai provisoire est configurable avec `BOOKING_HOLD_MINUTES` (30 par défaut).
Aucun cron n'est installé automatiquement. Une tentative de réservation libère
aussi les demandes échues de sa ligne avant de vérifier les conflits.

Les noms `[DÉMO]` désignent des données fictives. La commande peut être relancée
avec la même date sans dupliquer son scénario ; elle ne remplace pas les comptes
ou paramètres existants et ne crée pas de mot de passe partagé.
L'option `--localiser` ajoute un point fictif à Sfax. Un scénario localisé pour
le **17 octobre 2026** a été créé dans la base de développement et vérifié sans doublon.

## Langues et fuseau horaire

Français par défaut, arabe et anglais via `Accept-Language`, fuseau `Africa/Tunis`.
Les catalogues `.po` / `.mo` couvrent 134 messages métier et libellés. Le frontend
contient 475 clés par langue dans les domaines `common`, `mills`, `bookings`,
`recommendations`, `auth`, `workspace`, `predictions`, `insights`, `landing` et `portal`.
Le choix de langue est conservé ; le RTL/LTR, les contrôles Leaflet, les erreurs
API et les conversions d'heure tunisienne sont testés. Les noms propres restent
les contenus saisis en base.
Le profil contient une langue préférée modifiable sur `/profil`. Le choix
d'affichage du sélecteur reste prioritaire pendant la connexion et la navigation.
Un changement explicite de la préférence sur le profil applique la langue choisie.

## Gestion des huileries

`mills.services` expose la création/modification des huileries, lignes et horaires,
les habilitations locales et le cycle des pannes/maintenances. Les réservations
affectées passent à replanifier avec historique et notification interne. Les
opérations déjà commencées restent enregistrées, et leurs incidents sont signalés.
Les réparations ne reconfirment pas automatiquement les anciennes réservations.
Un propriétaire peut archiver une huilerie depuis sa fiche. L’archivage la retire
du catalogue public, conserve ses lignes, réservations et historique, puis place
les réservations futures en attente ou confirmées à replanifier. Une opération en
cours reste accessible à sa clôture. L’archivage est une action explicite et
irréversible depuis l’interface ; aucune suppression physique n’est proposée.

Ces fonctions sont accessibles par l'API privée `/api/gestion/`, avec contrôle
des rôles et des habilitations locales. Les formulaires de gestion sont accessibles
sur `/gestion` : fiche, GPS, lignes, horaires, pannes, équipe et transfert selon
les permissions. Les écritures directes par ORM/SQL contournent les
services et leur historique ; utiliser les services pour toute action métier.

## Recommandations

`POST /api/huileries/recommandations/` reçoit une position, une quantité, une date
avec fuseau, un rayon et un décalage maximal du début. L'huilerie initiale peut
être exclue. Seuls les créneaux vérifiés sur des lignes actives sont proposés.
Le classement privilégie l'huilerie la plus proche parmi celles qui ont un
créneau compatible, puis le début, la durée et la capacité. La distance
géographique ne représente pas un temps de trajet routier.

Depuis `/huileries`, consulter une huilerie et vérifier un créneau : les alternatives
s'affichent automatiquement si aucune ligne ne convient. Leur sélection centre
la carte et préremplit le formulaire. Sans résultat, il est possible d'élargir
explicitement le rayon ou le décalage. Une proposition ne réserve pas le créneau ;
le bouton « Demander ce créneau » crée une demande provisoire pour l'agriculteur
connecté, uniquement après validation du backend.
Voir la [documentation de phase 4](docs/phase-4-recommandations.md) pour le contrat,
les règles, les tests et les limites.

## Comptes et réservations depuis React

« Se connecter » rejoint `/connexion` et l'inscription se trouve sur `/inscription`.
Ces pages complètes réutilisent les sessions Django, sans dialogue flottant.
`/huileries/<id>` expose une fiche publique avec vérification des créneaux.
Un visiteur souhaitant réserver revient à cette fiche après connexion avec
sa quantité et son horaire, puis vérifie de nouveau le créneau.
Les inscriptions publiques créent un compte agriculteur ou propriétaire inactif
jusqu'à la confirmation de l'adresse email. Le lien est disponible 24 heures par
défaut ; `/activation-compte` permet aussi de demander un nouvel envoi. Les agents
et administrateurs sont créés par un administrateur autorisé.
Les comptes fictifs de `seed_demo` conservent leurs mots de passe inutilisables.

Un agriculteur peut demander un créneau après vérification. L'accusé indique
une demande **en attente de confirmation**, sa quantité, son horaire et son
échéance ; l'huilerie doit ensuite confirmer via l'API autorisée. `/reservations`
permet de consulter les réservations accessibles et d'annuler les siennes lorsque
le statut l'autorise. `/reservations/<id>` affiche le suivi individuel ; la demande
depuis une fiche publique y mène automatiquement. `/profil` modifie ses coordonnées,
sa langue et permet de changer son mot de passe via l'API protégée.

Les sessions utilisent des cookies `HttpOnly` et une protection CSRF, sans jeton
d'authentification dans le stockage navigateur. Le proxy Vite conserve `Host`
pour permettre ce contrôle. Voir le [guide API](docs/api.md) pour les cookies
HTTPS, les limites de tentatives et les autorisations de chaque endpoint.

## Espaces métier et planning

Après connexion, le compte rejoint `/app/agriculteur`, `/app/proprietaire`,
`/app/agent` ou `/app/admin`. `/tableau-de-bord` reste un alias vers cet espace.
Le layout fournit sidebar, liens par rôle, notifications et choix de langue.
L'accueil public reste accessible aux comptes connectés.
Propriétaire et membres locaux accèdent aux huileries autorisées dans `/gestion`.
Les outils affichés dépendent des habilitations renvoyées par le backend.

Depuis `/reservations`, un gestionnaire peut confirmer, refuser ou demander une
replanification ; l'agent habilité peut démarrer puis terminer une trituration
avec sa quantité réelle. Les dates réelles sont enregistrées sur le serveur.
L'historique est consultable dans chaque fiche. `/operations` affiche les opérations
enregistrées. `/planning` affiche les réservations chevauchant la journée tunisienne
choisie, y compris celles commencées la veille.

Dans la fiche publique d'une huilerie, après vérification, le calendrier propose
jusqu'à 12 créneaux réellement vérifiés sur les 24 heures suivantes. Leur sélection
relance la vérification ; elle n'enregistre pas de réservation.

`/administration` est réservé aux administrateurs : annuaire paginé et supervision.
Les comptes staff peuvent rejoindre la gestion avancée Django via le lien dédié.
Le proxy local relaie `/api`, `/admin` et `/static` vers Django. Voir le
[guide de phase 6](docs/phase-6-interface.md) pour les parcours, fichiers et limites.

## Estimation et prédiction des durées

Les créneaux conservent la formule `quantité / capacité × 60 + tampon`, arrondie
au quart d'heure supérieur. Les nouvelles réservations et opérations conservent
ses paramètres et sa version pour préparer une évaluation honnête de l'historique.
Les mesures réelles doivent être qualifiées par un administrateur ; les données
fictives et non vérifiées sont exclues de l'apprentissage réel.

`/administration` présente les derniers bilans réel et simulé séparément.
La base locale ne contient aucune opération terminée : aucune performance réelle
n'est annoncée. Une simulation reproductible est enregistrée à titre expérimental
et ne change pas les créneaux. Voir le [rapport de phase 7](docs/phase-7-prediction.md)
pour les métriques, les commandes, les fichiers et les conditions de validation future.

## Notifications et statistiques

`/tableau-de-bord` affiche les notifications privées de confirmation, refus,
annulation, replanification, panne et proposition d'une autre huilerie.
Pour une réservation à replanifier, son agriculteur ou un gestionnaire peut
rechercher une alternative et l'enregistrer dans les notifications de l'agriculteur.
Le lien préremplit la fiche du créneau, qui doit être vérifié avant réservation.

Le tableau de bord et `/administration` présentent des indicateurs par période :
réservations, annulations, quantité traitée, moyennes de durée prévue et réelle,
occupation planifiée et pannes dans le périmètre autorisé. Les données fictives
sont exclues par défaut et les origines non vérifiées sont indiquées. Une moyenne
absente ou une occupation sans plage disponible reste non calculable.

Le scénario de démonstration existant a été identifié comme fictif sans créer
de nouvelle donnée métier. Aucune opération n'est ajoutée pour remplir les compteurs.
Voir la [phase 8](docs/phase-8-notifications-statistiques.md) et le [guide API](docs/api.md)
pour les définitions et limites. Les emails multipart sont envoyés après commit
pour les événements actuellement connectés ; l'absence ou l'échec SMTP n'annule
pas la transaction métier et est consigné sans donnée de destinataire dans les
logs. L'envoi réel n'est pas certifié sans identifiants fournisseur valides.
