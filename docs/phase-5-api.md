# PHASE 5 — API authentifiée et demande de réservation

## Objectif

Exposer les services métier par une API testée, avec authentification, profil,
permissions et confidentialité, puis relier la demande de réservation React.

## Analyse de l'existant

Les phases 1 et 2 fournissaient les services, transactions, habilitations et
historiques. Les phases 3 et 4 exposaient seulement le catalogue public, le GPS,
la disponibilité et les recommandations. Les comptes étaient disponibles dans
Django Admin, sans API de connexion ni préférence linguistique persistée.

## Explication

Une vue HTTP reçoit une requête ; un serializer valide sa forme et convertit
les dates, quantités et identifiants. Un périmètre de lecture limite les objets
consultables. Le service reste responsable de la décision métier et de ses
verrous, puis le serializer de réponse choisit les champs renvoyés à React.

Par exemple, un agriculteur peut envoyer une ligne, 1 500 kg et une date, mais
ne choisit ni un autre agriculteur ni le statut `confirmee`. Son identité vient
de la session. Le service calcule la fin, vérifie le planning et écrit une
demande provisoire avec historique. Une autre requête concurrente sur le même
créneau est refusée par les règles et la contrainte PostgreSQL.

La session est identifiée par un cookie `HttpOnly`. Le jeton CSRF vérifie qu'une
écriture provient d'un client autorisé à utiliser cette session. Il est nécessaire
aussi pour la connexion et l'inscription anonymes. Aucun jeton d'authentification,
mot de passe ou profil n'est enregistré dans le stockage local du navigateur.

## Implémentation

- Session, connexion, inscription publique agriculteur/propriétaire, déconnexion,
  profil personnel, changement de mot de passe et annuaire administrateur.
- Migration additive `accounts.0002_user_preferred_language`, appliquée à la base
  locale après vérification de son plan : ajoute uniquement la préférence de
  langue, avec français par défaut pour les comptes existants.
- Cookies `HttpOnly`, `SameSite=Lax`, sécurisation HTTPS configurable, contrôle
  CSRF et messages de refus localisés. Limitation de base des tentatives.
- API de gestion des huileries, lignes, horaires, pannes/maintenances, membres et
  transferts, utilisant les services existants. Les désactivations remplacent
  les suppressions ; aucun endpoint DELETE destructif n'est exposé.
- Réservations, historique privé, transitions explicites et opérations réelles.
  La création utilise exclusivement l'agriculteur connecté. Le conflit renvoie 409.
- Listes filtrées et paginées dans les périmètres autorisés. Les actions révoquées
  perdent leurs droits ; un rôle global d'agent sans habilitation ne suffit pas.
- API des notifications existantes et premiers compteurs calculés sur les données
  autorisées. Les enrichissements de statistiques restent en phase 8.
- Documentation [API](api.md) et contrat OpenAPI sur `/api/schema/`. Les routes,
  verbes HTTP et signatures des gestionnaires sont vérifiés automatiquement.

### Parcours React

Le bouton de connexion ouvre un dialogue sans perdre le créneau sélectionné.
Après connexion ou inscription, le profil est reconnu et la préférence du compte
est appliquée. `/profil` permet de modifier ses coordonnées et sa langue.

Un agriculteur peut demander une ligne disponible. Le bouton affiche l'envoi
en cours et empêche le double clic pendant cette requête. Seule une réponse
serveur réussie affiche l'accusé d'enregistrement avec quantité, dates et échéance
de confirmation. Cet accusé reste visible après le rafraîchissement du planning.
Un conflit affiche l'erreur et actualise les disponibilités et recommandations.
Les écritures ne sont pas répétées automatiquement en cas d'erreur réseau.

`/reservations` consulte les réservations accessibles, avec pagination et annulation
de ses réservations autorisées. Les données privées sont isolées par identifiant
de compte et retirées du cache à la déconnexion. Les formulaires de gestion
propriétaire/agent complets et les tableaux de bord relèvent de la phase 6.

### Trois langues et proxy

Trois messages backend ont été ajoutés, soit 98 messages applicatifs dans chaque
catalogue `.po` / `.mo`. Le domaine frontend `auth.json` ajoute 34 clés par langue,
soit 121 clés au total. Le profil accepte `fr`, `ar`, `en`. Les tests contrôlent
la connexion en arabe RTL, le profil, les libellés, les en-têtes API et le stockage
de la seule langue dans `localStorage`.

Le proxy Vite utilisait `changeOrigin: true`, qui produisait une incohérence entre
le `Host` backend et l'`Origin` du navigateur pour les nouvelles écritures CSRF.
Il conserve maintenant le `Host` d'origine. Un test HTTP réel contrôle ce parcours,
sans désactiver la protection ni autoriser les origines étrangères.

## Fichiers créés ou modifiés

- `backend/accounts/models.py`, `backend/accounts/migrations/0002_user_preferred_language.py` : préférence de langue.
- `backend/accounts/serializers.py`, `backend/accounts/services.py`, `backend/accounts/api.py`, `backend/accounts/urls.py` : comptes et sessions.
- `backend/accounts/admin.py` : rôle, email et langue accessibles à la création d'un compte administré.
- `backend/accounts/tests.py`, `backend/accounts/tests_proxy.py` : sécurité des comptes et vrai HTTP via Vite.
- `backend/core/serializers.py`, `backend/core/views.py`, `backend/core/authentication.py`, `backend/core/api.py` : validation stricte, pagination, cache privé et erreurs.
- `backend/core/schema.py`, `backend/core/tests.py` : contrat OpenAPI et vérification des routes.
- `backend/mills/access.py`, `backend/mills/management_serializers.py`, `backend/mills/management_api.py`, `backend/mills/management_urls.py`, `backend/mills/tests_management_api.py` : gestion et habilitations.
- `backend/bookings/access.py`, `backend/bookings/serializers.py`, `backend/bookings/api.py`, `backend/bookings/urls.py`, `backend/bookings/tests_api.py` : réservations privées et opérations.
- `backend/config/settings.py`, `backend/config/urls.py`, `backend/.env.example` : branchement et sécurité configurable.
- `backend/locale/fr/LC_MESSAGES/django.po`, `backend/locale/fr/LC_MESSAGES/django.mo`.
- `backend/locale/ar/LC_MESSAGES/django.po`, `backend/locale/ar/LC_MESSAGES/django.mo`.
- `backend/locale/en/LC_MESSAGES/django.po`, `backend/locale/en/LC_MESSAGES/django.mo`.
- `frontend/src/Auth.tsx`, `frontend/src/AccountPages.tsx`, `frontend/src/BookingRequest.tsx` : connexion, profil, demandes et consultation privée.
- `frontend/src/App.tsx`, `frontend/src/AvailabilityPanel.tsx`, `frontend/src/api.ts`, `frontend/src/types.ts`, `frontend/src/styles.css` : intégration au parcours existant.
- `frontend/src/i18n.ts`, `frontend/src/locales/fr/auth.json`, `frontend/src/locales/ar/auth.json`, `frontend/src/locales/en/auth.json` : traductions.
- `frontend/src/Auth.test.tsx`, `frontend/src/App.test.tsx`, `frontend/src/i18n.test.ts`, `frontend/src/test/setup.ts`, `frontend/vite.config.ts` : tests et proxy.
- `README.md`, `frontend/README.md`, `docs/api.md`, `docs/phase-5-api.md` : documentation.

## Tests exécutés et résultats

```bash
# Depuis la racine : base PostgreSQL/PostGIS temporaire
.venv/bin/python scripts/test_postgres.py test accounts bookings.tests_api mills.tests_management_api --noinput -v 1
.venv/bin/python scripts/test_postgres.py test accounts.tests_proxy --noinput -v 2
.venv/bin/python scripts/test_postgres.py test --noinput -v 1
.venv/bin/python backend/manage.py check
.venv/bin/python backend/manage.py makemigrations --check --dry-run

# Base locale : plan contrôlé puis seul ajout de champ appliqué
.venv/bin/python backend/manage.py migrate --plan
.venv/bin/python backend/manage.py migrate --noinput

# Depuis frontend
npm test
npm run build
```

Résultats finaux : **182 tests backend réussis**, dont le véritable parcours HTTP
Vite → Django → PostgreSQL/PostGIS, **22 tests frontend réussis**, TypeScript et
build Vite réussis. Le modèle et les migrations sont cohérents. La migration de
langue est appliquée à la base locale. Les tests n'utilisent ni ne recréent cette
base : ils démarrent une instance privée temporaire et la nettoient ensuite.

Le test HTTP valide session anonyme, refus sans CSRF, connexion, refus d'origine
étrangère, demande provisoire, conflit 409 et déconnexion. Il crée seulement des
données dans la base de test et arrête ses serveurs temporaires. Il est ignoré
si Node/Vite n'est pas installé ; il a bien été exécuté dans cet environnement.

Les tests DOM ne constituent pas une inspection visuelle dans un navigateur.
Le rendu responsive et les interactions tactiles devront encore être examinés
au cours d'une démonstration navigateur.

## Résultat et prochaine étape

Le parcours agriculteur peut maintenant aller du choix d'un créneau à une demande
enregistrée, avec session, contrôles serveur et consultation privée. Les services
de gestion sont accessibles par API avec leurs permissions locales et leurs effets
sur les réservations et notifications.

Prochaine étape : phase 6, compléter les écrans propriétaire, agent et administrateur,
les formulaires de gestion, le calendrier et les tableaux de bord connectés.
