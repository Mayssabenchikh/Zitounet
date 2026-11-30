# Intégration full-stack — pages d'authentification et espaces métier

Le nouveau brief est traité après l'[audit backend et frontend](audit-fullstack.md).
Ce document décrit le résultat final ; les numéros ci-dessous sont ceux du
nouveau brief et ne remplacent pas les rapports historiques du projet.

## Phases 1 et 2 — audit

**Objectif.** Relever les routes réelles, leurs entrées, réponses et permissions,
puis vérifier les composants qui les consomment.

**Analyse.** Le backend fournissait déjà les services et API nécessaires. Le
contrat compte 57 opérations sur 47 chemins, plus son endpoint `/api/schema/`.
Le tableau exhaustif est dans `audit-fullstack.md`. Les éléments manquants
étaient surtout les pages d'authentification, les retours après connexion,
la fiche publique et un cadre de navigation par rôle.

**Vérification.** `manage.py check` ne signale aucun problème. La lecture de
`manage.py showmigrations --plan` montre toutes les migrations appliquées dans
la base locale. Aucune migration n'est créée, réécrite ou appliquée par cette
mission. Les scénarios d'écriture sont exécutés sur une autre base, temporaire.

## Phase 3 — architecture

**Objectif.** Séparer accès, pages et layout tout en réutilisant les services.

**Implémentation.** Les composants métier existants restent en place. Les
nouveaux modules sont `app/Access.tsx`, `features/auth/access.ts`,
`layouts/DashboardLayout.tsx`, `pages/auth/AuthPage.tsx`,
`pages/public/MillDetailsPage.tsx` et `components/LanguagePicker.tsx`.
`api.ts` reste le client fetch centralisé ; `workspaceApi.ts` regroupe les
fonctions typées des domaines de gestion, réservations, notifications et
statistiques. Les formulaires continuent d'utiliser TanStack Query.

Le proxy Vite prend sa cible dans `ZITOUNET_API_TARGET`. Les URL `/api/...` sont
relatives pour préserver le fonctionnement same-origin et CSRF. Aucun JWT,
nouvelle dépendance, CORS permissif ou nouveau serveur n'a été introduit.

## Phase 4 — authentification réelle

**Résultat.** `/connexion` et `/inscription` sont deux pages complètes, sans
dialogue ni popup. Le layout utilise le logo officiel et le paysage du kit,
avec deux colonnes sur desktop et une composition empilée sur mobile.

- Connexion par username, conformément à `LoginSerializer`.
- Affichage/masquage du mot de passe, autocomplete et erreurs serveur.
- Inscription avec prénom, nom, email, username, téléphone, mot de passe et
  confirmation. Les coordonnées facultatives correspondent au modèle existant.
- Rôles publics : agriculteur et propriétaire uniquement. Les tests Django
  rejettent aussi les champs de privilèges staff/superuser/is_administrator.
- Redirection seulement si la réponse contient un utilisateur authentifié.
  L'inscription établissant déjà une session côté Django, elle rejoint directement
  le bon espace. Un échec laisse le formulaire affiché et vide ses mots de passe.
- Aucun faux lien de récupération de mot de passe : le backend ne fournit pas
  ce processus. Le changement protégé existant est désormais exposé dans le profil.

**API consommées.** `/api/auth/session/`, `/connexion/`, `/inscription/`,
`/deconnexion/`, `/profil/`, `/mot-de-passe/` sous le préfixe `/api/auth/`.
Les écritures récupèrent le CSRF actuel et transmettent les cookies same-origin.

## Phase 5 — routing et redirections

| Route | Accès et comportement |
| --- | --- |
| `/` | Accueil public, y compris pour un utilisateur connecté |
| `/huileries` | Recherche, carte et recommandations publiques |
| `/huileries/:id` | Fiche d'une huilerie active ; 404 si absente |
| `/connexion`, `/inscription` | Pages dédiées ; compte déjà connecté vers retour autorisé ou espace personnel |
| `/app/agriculteur` | Agriculteur |
| `/app/proprietaire` | Propriétaire |
| `/app/agent` | Agent |
| `/app/admin` | Administrateur métier ou superutilisateur |
| `/tableau-de-bord` | Ancien lien conservé, redirige vers l'espace du compte |
| `/reservations`, `/reservations/:id` | Suivi limité aux données autorisées par Django |
| `/gestion`, `/gestion/:id` | Huileries du périmètre local et outils selon les permissions serveur |
| `/planning`, `/operations` | Planning et opérations du périmètre autorisé |
| `/notifications` | Notifications du destinataire connecté |
| `/statistiques` | Indicateurs de la période et du périmètre autorisé |
| `/administration` | Ancienne route conservée, réservée aux administrateurs |
| `/profil` | Profil et changement de mot de passe personnels |
| `/403` et route inconnue | Pages explicites avec liens de retour |

Un accès privé sans session mène à `/connexion?next=...`. `safeReturn` accepte
seulement une liste de chemins internes autorisés pour le compte. Les URL
externes, chemins inconnus et dashboards interdits reviennent à son espace.
Les guards attendent la session avant de monter les composants privés. Une
visite directe d'un dashboard d'un autre rôle affiche une 403 sans requête de
ses données. Les habilitations locales restent distinctes des rôles globaux :
une page de gestion partagée laisse Django déterminer les ressources autorisées.

Un 401/403 sur une lecture privée provoque une vérification de session. Une
session réellement expirée retire les caches privés et rejoint la connexion.
Une panne de vérification affiche une erreur avec réessai. La déconnexion
réussie purge les caches et rejoint l'accueil ; un échec conserve une erreur
visible sans annoncer une sortie réussie.

## Phases 6 à 9 — quatre espaces connectés

**Agriculteur.** Compteurs personnels, prochain créneau confirmé issu de
`GET /api/reservations/` filtré, notifications, accès à la recherche et au suivi.
Le lien Recommandations explique le parcours et rejoint le moteur réel : aucune
carte d'alternative n'est fabriquée dans le dashboard.

**Propriétaire.** Compteurs de son périmètre, indicateurs, huileries, lignes,
horaires, pannes, équipe, réservations reçues et opérations. Les liens de sidebar
`/gestion?section=...` conservent la rubrique choisie jusqu'à la fiche de l'huilerie.
Les écritures réutilisent les formulaires existants et les API `/api/gestion/`.

**Agent.** Espace distinct, planning, réservations, opérations et incidents. Les
outils de chaque huilerie dépendent de `permissions` et les actions de réservation
de `actions_autorisees`. Le signalement d'une panne exige l'habilitation prévue
dans `HuilerieMembre`. Un gestionnaire local de rôle global agent conserve ses
outils autorisés ; aucun privilège général n'est déduit de son rôle agent.

**Administrateur.** Annuaire paginé, supervision des huileries et réservations,
indicateurs et état des prédictions. `is_administrator` vient du backend et tient
compte de `role == admin` ou de `is_superuser`. `is_staff` seul ne donne pas accès
à cet espace. Le lien Django Admin n'apparaît que si `can_access_admin` est vrai ;
les permissions Django continuent de s'appliquer à son arrivée. Les changements
de rôles système utilisent cette administration autorisée, sans seconde API
d'élévation des privilèges.

## Phase 10 — intégration des parcours

Le détail public consomme `GET /api/huileries/:id/` et réutilise
`AvailabilityPanel`, la carte, le calendrier et les recommandations existants.
Une sélection sur la carte peut servir de point de recherche des alternatives,
sans enregistrer cette position dans le profil ou le stockage navigateur.

Au clic Réserver sans connexion, la page Login reçoit l'identifiant de la
huilerie, la quantité et l'heure via un retour interne contrôlé. Après connexion,
ces champs sont restaurés ; l'utilisateur vérifie le créneau de nouveau avant
d'envoyer sa demande. Aucune réservation n'est déclenchée automatiquement.

Depuis la fiche publique, un POST réussi vers `/api/reservations/` ouvre
`/reservations/:id`, qui relit le détail privé et affiche le statut réel, son
historique et les actions permises. Une demande en attente reste présentée comme
provisoire. Le parcours historique depuis la recherche conserve son accusé
et un lien vers ce même suivi individuel. Un conflit ne produit aucun accusé.

Notifications, opérations, formulaires de gestion et indicateurs réutilisent
leurs API déjà connectées, listées dans l'audit. Pagination, erreurs, états
vides, annulation des requêtes et invalidation après écriture sont conservés.
Les données privées ne sont pas stockées dans localStorage.

## Phases 11 et 12 — présentation et langues

`DashboardLayout` fournit sidebar, état actif, identité du compte, déconnexion,
en-tête, notifications et choix de langue. Le tiroir mobile fonctionne aussi en
RTL et se ferme par Échap. Les anciennes navigations horizontales ne sont plus
affichées dans ce layout. `portal.css` complète les styles existants sans refaire
la homepage. Les tableaux restent dans leur conteneur de défilement.

Le domaine `portal.json` ajoute **42 clés par langue**, soit **463 clés dans dix
domaines** pour chacune des langues FR/AR/EN. La langue d'affichage choisie reste
prioritaire pendant la navigation et la connexion ; la préférence du profil
reste enregistrée et son changement explicite continue de s'appliquer.
Les champs saisis ne disparaissent pas au changement de langue.

## Phases 13 et 14 — preuves et commandes

Résultat final du 17 octobre 2026 : **243 tests backend et 69 tests frontend
réussis**, TypeScript et build Vite validés. Les quatre rôles, l'inscription et
le suivi individuel ont été exécutés dans Chrome. Aucune exception JavaScript
n'a été observée par le pilote ; les captures ont été inspectées.

```bash
.venv/bin/python backend/manage.py check
.venv/bin/python backend/manage.py showmigrations --plan
ZITOUNET_CAPTURE_PREVIEWS=1 .venv/bin/python scripts/check_quality.py --browser
```

Le dernier script compile les traductions, lance les tests React, TypeScript,
le build puis Django sur un cluster PostgreSQL/PostGIS temporaire. Les tests
existants de permissions, concurrence, calendrier, recommandations et opérations
restent inclus. Aucun script lint n'existe dans `package.json` ; aucune réussite
de lint n'est annoncée.

Le scénario Chrome utilise les vraies API avec des sessions séparées. Il couvre
connexion et rafraîchissement des quatre espaces, deux demandes concurrentes,
conflit 409, confidentialité, confirmation puis annulation, création de ligne,
déclaration de panne, démarrage et fin de trituration à quantité réelle, annuaire
administrateur, inscription publique, demande depuis la fiche publique et suivi
individuel, déconnexion, menus mobiles et basculement FR/AR/EN. Les assertions
Django vérifient aussi les écritures réalisées dans la base temporaire.

Les tests React supplémentaires couvrent les retours malveillants, le chargement
de session sans fuite privée, les échecs d'authentification et de déconnexion,
l'expiration effective, la confirmation du mot de passe et son changement CSRF.
Les tests Django ajoutés distinguent staff/superuser/admin et refusent les
tentatives d'inscription avec des champs de privilège arbitraires.

Les captures ci-dessous montrent **des comptes et données de test temporaires**.
Les tuiles OSM externes sont bloquées dans le test Chrome afin d'éviter une
dépendance réseau. Il ne s'agit pas d'une validation de Safari/Firefox, d'un test
de charge ou d'une certification de sécurité/accessibilité.

## Fichiers modifiés

- `docs/audit-fullstack.md`, `docs/integration-fullstack.md`, `docs/api.md`, `README.md`, `frontend/README.md`.
- `frontend/src/App.tsx`, `Auth.tsx`, `Dashboard.tsx`, `AccountPages.tsx`, `BookingsWorkspace.tsx`, `MillWorkspace.tsx`.
- `frontend/src/api.ts`, `workspace.tsx`, `BookingRequest.tsx`, `AvailabilityPanel.tsx`, `MillFinder.tsx`.
- `frontend/src/app/Access.tsx`, `features/auth/access.ts`, `layouts/DashboardLayout.tsx`.
- `frontend/src/pages/auth/AuthPage.tsx`, `pages/public/MillDetailsPage.tsx`, `components/LanguagePicker.tsx`, `portal.css`.
- `frontend/src/i18n.ts`, `locales/fr/portal.json`, `locales/ar/portal.json`, `locales/en/portal.json`.
- `frontend/src/Auth.test.tsx`, `Portal.test.tsx`, `i18n.test.ts`.
- `backend/accounts/tests.py`, `backend/accounts/tests_browser.py`, `scripts/browser_journey.mjs`.
- `docs/previews/portal/*.png` : aperçus opt-in des seuls scénarios isolés.

Les fichiers métier backend, migrations, dépendances, logo et `.env` n'ont pas
été modifiés pour cette intégration.

## Aperçus

- [Connexion desktop](previews/portal/connexion-desktop.png)
- [Inscription desktop](previews/portal/inscription-desktop.png)
- [Connexion arabe sur mobile](previews/portal/connexion-mobile-ar.png)
- [Dashboard agriculteur](previews/portal/dashboard-agriculteur.png)
- [Dashboard propriétaire](previews/portal/dashboard-proprietaire.png)
- [Dashboard agent](previews/portal/dashboard-agent.png)
- [Dashboard administrateur](previews/portal/dashboard-admin.png)
- [Dashboard agriculteur arabe sur mobile](previews/portal/dashboard-agriculteur-mobile-ar.png)
