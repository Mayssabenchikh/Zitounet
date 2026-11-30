# Phase 9 — Tests et qualité

## Objectif et état vérifié

Consolider les fonctions critiques et rendre leur vérification reproductible,
sur PostgreSQL/PostGIS et dans React. L'audit a retrouvé 238 tests backend et
49 tests frontend déjà écrits pendant les phases précédentes. Ils ont tous été
relancés avant de compléter la suite, sans recréer les modules métier.

La validation complète exécutée le **17 octobre 2026** réussit : **241 tests
backend**, dont le nouveau parcours Chrome, et **51 tests frontend**. TypeScript,
le build Vite, les catalogues et les contrôles Django passent également.
Aucune migration supplémentaire ni modification de la base de développement
n'a été nécessaire. Les fichiers `.env` existants sont conservés.

## Commande unique

Depuis la racine, avec les dépendances existantes installées :

```bash
.venv/bin/python scripts/check_quality.py --browser
```

Le script exécute successivement :

1. Compilation des trois catalogues Django.
2. `npm test` dans `frontend`.
3. `npm run build` dans `frontend`, incluant `tsc --noEmit`.
4. Suite Django complète dans une instance PostgreSQL/PostGIS temporaire.
5. Dans cette suite, parcours Chrome/Chromium avec Vite et Django temporaires.

La première commande en échec arrête la validation avec un code de retour non
nul. Rien n'est installé automatiquement. Le test navigateur nécessite Chrome
ou Chromium dans le `PATH` ; le pilote utilise Node et le protocole natif du
navigateur, sans ajouter de bibliothèque ou de service externe.

Sans navigateur :

```bash
.venv/bin/python scripts/check_quality.py
```

Ce mode exécute les 240 autres tests backend ; le test Chrome est explicitement
ignoré. Il ne remplace donc pas la validation complète avec `--browser`.

Commandes ciblées, depuis la racine :

```bash
.venv/bin/python scripts/test_postgres.py test bookings.tests.ConcurrencyTests --noinput -v 2
.venv/bin/python scripts/test_postgres.py test core.tests_quality accounts.tests_proxy --noinput -v 2
ZITOUNET_BROWSER_TESTS=1 .venv/bin/python scripts/test_postgres.py test accounts.tests_browser --noinput -v 2
```

Pour React seul, depuis `frontend` :

```bash
npm test
npm test -- src/Auth.test.tsx
```

## Pourquoi une base temporaire ?

Une contrainte d'exclusion GiST est une règle exécutée par PostgreSQL. Par
exemple, deux agriculteurs peuvent demander 1 500 kg sur la même ligne à la même
heure : une seule réservation doit aboutir, même si les demandes arrivent
ensemble. SQLite ne reproduit ni cette contrainte, ni les verrous utilisés par
les services, ni les calculs géographiques PostGIS.

`scripts/test_postgres.py` crée un cluster distinct dans un répertoire temporaire,
sans écoute TCP, et remplace les paramètres de connexion du processus Django.
Les migrations sont appliquées dans sa base de test. Le cluster est arrêté et
ses fichiers supprimés à la fin. La base définie dans `backend/.env` n'est pas
la cible des tests. Aucun serveur de développement déjà lancé n'est arrêté.

## Couverture des exigences de phase 9

| Fonction critique | Tests automatisés existants et complétés |
| --- | --- |
| Comptes, rôles, habilitations et sessions | `accounts/tests.py`, `mills/tests_management_api.py`, `Auth.test.tsx`, `Workspace.test.tsx` |
| Huileries et lignes | `mills/tests.py`, `mills/tests_management_api.py`, `Workspace.test.tsx` |
| Horaires et fermetures | `mills/tests.py`, `bookings/tests.py`, `mills/tests_recommendations.py` |
| Pannes, maintenance et réparation | `mills/tests.py`, y compris les courses avec réservation et réparation |
| Calcul des durées et formule de repli | `bookings/tests.py`, `predictions/tests.py` |
| Conflits et demandes simultanées | `bookings/tests.py` : threads et connexions distinctes, services et écritures SQL/ORM concurrentes |
| Transitions, historique et atomicité | `bookings/tests.py`, `bookings/tests_api.py`, `bookings/tests_reporting.py` |
| Expiration et libération d'un créneau | `bookings/tests.py`, `mills/tests_recommendations.py`, `mills/tests.py` |
| Recherche PostGIS et validation des coordonnées | `mills/tests_geography.py`, `mills/tests_coordinates.py` |
| Recommandations sans disponibilité inventée | `mills/tests_recommendations.py`, `App.test.tsx` |
| API, permissions privées et CSRF | `accounts/tests.py`, `bookings/tests_api.py`, `mills/tests_management_api.py`, `core/tests.py`, `accounts/tests_proxy.py` |
| Migrations et extensions réellement installées | Nouveau `core/tests_quality.py` |
| Parcours complet dans Chrome | Nouveaux `accounts/tests_browser.py` et `scripts/browser_journey.mjs` |
| Carte React, formulaires et parcours par rôle | `App.test.tsx`, `Auth.test.tsx`, `Workspace.test.tsx` |
| Accueil premium, traductions et RTL/LTR | `HomePage.test.tsx`, `i18n.test.ts`, parcours Chrome mobile |

Les tests de migrations comparent l'état des modèles à celui des migrations
livrées et vérifient leur application complète. La comparaison désactive la
traduction des libellés comme la commande Django de génération des migrations.
Un autre contrôle lit les extensions `postgis`, `btree_gist` et la contrainte
validée `booking_line_no_overlap` directement dans le catalogue PostgreSQL.

## Nouveau parcours Chrome

Le navigateur possède trois contextes séparés, chacun avec ses propres cookies
et son propre stockage : deux agriculteurs et un propriétaire. Les comptes et
le mot de passe aléatoire sont créés uniquement dans la base temporaire.

Le test utilise les véritables composants React et les véritables API :

1. Connexion des deux agriculteurs par le formulaire.
2. Consultation de la même huilerie et vérification du même créneau futur.
3. Envoi concurrent des deux demandes depuis les interfaces : une réponse 201,
   une réponse 409, une seule écriture tentée par interface, sans réessai automatique.
4. Vérification que le perdant n'a ni faux accusé ni réservation privée de l'autre.
5. Connexion du propriétaire et confirmation de la demande gagnante.
6. Consultation de la confirmation et de l'historique par l'agriculteur.
7. Annulation par l'agriculteur et consultation du résultat par le propriétaire.
8. Refus de la page administrateur pour l'agriculteur, puis déconnexion effective.
9. Accueil à 390 × 844 en arabe RTL, anglais puis français LTR, sans débordement
   horizontal et avec poster seul en mode de réduction des mouvements.
10. Vérification en base : une seule réservation annulée et trois événements
    d'historique avec les bons auteurs. Aucune exception JavaScript observée.

Le gagnant de la course peut être l'un ou l'autre agriculteur : le test vérifie
la règle métier, pas l'ordre d'exécution du système. Les dates sont calculées
à partir de l'heure courante pour ne pas dépendre d'une date fixe périmée.

Le profil Chrome et le proxy Vite sont temporaires. Le pilote ferme le navigateur
dans son nettoyage ; le test arrête aussi son groupe de processus en cas de
dépassement du délai. Les tuiles OSM distantes sont bloquées uniquement dans ce
parcours pour que son succès ne dépende pas d'Internet. Leur rendu n'est donc
pas validé par ce test ; les contrôles de carte et les API restent réels.

## Deux régressions corrigées

### Accès direct à l'administration React

Le proxy Vite associait tout chemin commençant par `/admin` à Django. Un accès
direct à `/administration` était transmis au backend et ne chargeait pas React.
Les clés de proxy délimitent maintenant les segments d'URL : `/admin/` continue
vers Django, tandis que `/administration` sert l'application React.

Le test HTTP vérifie les deux destinations. Chrome vérifie aussi que la page
React applique le refus d'accès à un agriculteur.

### Calendrier resté périmé après une demande

Après une création ou un conflit 409, les disponibilités se rechargeaient, mais
un calendrier déjà ouvert pouvait conserver le créneau occupé dans son cache.
`BookingRequest.tsx` invalide maintenant aussi les requêtes `slots` dans ces deux
cas. Deux tests React ont d'abord reproduit l'échec puis vérifié la correction :
le calendrier se recharge, l'ancien créneau disparaît, aucun second POST n'est
envoyé et un accusé n'apparaît qu'après une réponse 201.

## Fichiers créés ou modifiés

- `backend/core/tests_quality.py` : contrats de base et de migrations.
- `backend/core/test_support.py` : cycle de vie partagé du proxy Vite éphémère.
- `backend/accounts/tests_browser.py` : scénario navigateur et assertions PostgreSQL.
- `backend/accounts/tests_proxy.py` : serveur partagé et régression `/administration`.
- `scripts/browser_journey.mjs` : pilote Chrome natif et actions dans React.
- `scripts/check_quality.py` : commande de validation unique.
- `frontend/vite.config.ts` : délimitation des routes de proxy.
- `frontend/src/BookingRequest.tsx` : actualisation du calendrier après création ou conflit.
- `frontend/src/Auth.test.tsx` : deux cas de régression du calendrier.
- `README.md`, `frontend/README.md`, ce rapport : commandes, résultats et limites.

## Langues et limites

Aucun nouveau texte d'interface n'a été ajouté : les corrections réutilisent les
messages FR/AR/EN existants. Les tests de parité des traductions passent et le
nouveau scénario Chrome vérifie le basculement RTL/LTR sur mobile.

Ces tests donnent des preuves ciblées sur les règles métier et les parcours
principaux. Ils ne constituent pas un test de charge, un audit de sécurité
exhaustif, ni une certification d'accessibilité ou une validation Safari/Firefox.
Les captures de la refonte restent dans `docs/previews/` ; elles ne remplacent
pas les assertions de cette phase.

La phase suivante est la **phase 10 — documentation et finalisation** : guides
d'installation/utilisateur, architecture et préparation du déploiement.
