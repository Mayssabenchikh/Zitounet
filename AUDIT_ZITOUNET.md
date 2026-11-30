# Audit technique ZitouNet

Date de l'audit de référence et du suivi : 21 novembre 2026  
Périmètre initial : code présent dans `backend/`, `frontend/src/`, fichiers de configuration non secrets, migrations, tests et scripts. Aucun code source ni aucune base de données n'avait été modifié pendant l'audit initial ; les corrections autorisées dans la mission de finalisation sont consignées ci-dessous. Les contenus de `.env` n'ont pas été lus.

> Les constats et la matrice ci-dessous décrivent l'état de référence avant la
> mission de finalisation. Le suivi d'implémentation et les nouveaux résultats
> figurent à la fin de ce document.

## Résumé exécutif

Le projet possède une base full stack cohérente et plusieurs fonctions métier substantielles : sessions Django avec CSRF, permissions métier, réservations transactionnelles avec contrainte PostgreSQL anti-chevauchement, gestion des huileries et incidents, recherche géographique PostGIS et un client React qui consomme ces services. Les tests frontend exécutés passent.

Ce n'est toutefois pas une validation de fonctionnement en production. Après l'audit initial, la suite complète a été exécutée sur un cluster PostgreSQL/PostGIS temporaire et isolé ; la base configurée du projet reste inaccessible et n'a pas été modifiée. L'activation de compte, les emails SMTP métier, le classement par proximité et l'archivage logique ont été ajoutés. Le modèle ML n'est toujours pas utilisé pour les réservations, Gmail API/OAuth n'est pas intégré, et le catalogue de démonstration reste fictif.

| Statut global des 50 exigences | Nombre |
|---|---:|
| IMPLEMENTED | 25 |
| PARTIAL | 22 |
| MISSING | 2 |
| BROKEN | 0 |
| NOT VERIFIED | 1 |

Estimation indicative de couverture du code après suivi : **environ 72 %** (IMPLEMENTED = 1, PARTIAL = 0,5, les autres = 0, sur 50 exigences). Ce chiffre mesure la présence et le raccordement visibles dans le code, pas la disponibilité ni la fiabilité opérationnelle du service.

## Stack et architecture constatées

- Backend : Python, Django 5.2, Django REST Framework, PostgreSQL avec PostGIS, `psycopg`; configuration par variables d'environnement (`backend/config/settings.py`, `backend/requirements.txt`).
- Frontend : React 19, TypeScript 7, Vite 8, React Router, TanStack Query, i18next, Leaflet / React-Leaflet (`frontend/package.json`).
- Applications Django : `accounts`, `mills`, `bookings`, `predictions`, avec `core` pour validation, vues, erreurs et authentification.
- API montée sous `/api/` par `backend/config/urls.py`; interface publique React et espaces privés à routes protégées par session.
- Les modèles et migrations déclarent PostGIS et une contrainte d'exclusion PostgreSQL; le projet ne peut donc pas être validé complètement avec SQLite.
- Il existe un scénario de démonstration, créé uniquement par une commande explicite et marqué fictif (`backend/bookings/management/commands/seed_demo.py`). Il ne s'agit pas d'un chargement constaté de données réelles tunisiennes.

## Matrice des fonctionnalités

Les statuts décrivent l'état après le suivi de finalisation. Les tests DB-backed cités ont été exécutés sur PostgreSQL/PostGIS temporaire ; ils ne certifient ni la base configurée du projet ni son déploiement.

| # | Fonctionnalité | Backend | API | Frontend | Tests | Statut global | Problèmes / limites constatés |
|---:|---|---|---|---|---|---|---|
| 1 | Inscription | Validation du mot de passe, création inactive, email normalisé | `POST /api/auth/inscription/` | Page `/inscription`, confirmation de vérification | Tests backend/frontend | IMPLEMENTED | L'activation nécessite que l'email configuré soit réellement délivré. |
| 2 | Activation de compte par email | Jeton signé, expirant et usage unique | `POST /api/auth/activation/`, renvoi `POST /api/auth/activation/renvoyer/` | Page `/activation-compte`; token retiré du fragment avant envoi | Tests backend/frontend | IMPLEMENTED | Livraison SMTP réelle non vérifiée. |
| 3 | Connexion | `LoginView`, `authenticate`, session Django, throttling | `POST /api/auth/connexion/` | Page `/connexion`; session actualisée | Frontend testé; backend non exécuté | IMPLEMENTED | Authentification par session, pas par JWT; dépend du cookie et du déploiement CSRF. |
| 4 | Déconnexion | `LogoutView`, invalidation de session | `POST /api/auth/deconnexion/` | Action de navigation appelle l'API | Frontend testé; backend non exécuté | IMPLEMENTED | Fonctionnement réel dépend de la configuration cookie/proxy. |
| 5 | Mot de passe oublié | `PasswordResetForm`, réponse non révélatrice, limitation de débit | `POST /api/auth/mot-de-passe-oublie/` | Page dédiée | Frontend testé; envoi non testé | PARTIAL | Backend console en DEBUG par défaut; email SMTP dépend de configuration. Aucun mail réel envoyé pendant cet audit. |
| 6 | Réinitialisation du mot de passe | Token Django temporisé, usage unique par invalidation du hash, validation Django | `POST /api/auth/reinitialiser-mot-de-passe/` | Formulaire dédié, token lu depuis URL | Frontend testé; backend non exécuté | IMPLEMENTED | Configuration SMTP et URL publique à confirmer sur déploiement. |
| 7 | Gestion des rôles | Rôles globaux sur `User`; rôles locaux de membre | Rôle choisi à l'inscription limité à agriculteur/propriétaire; attribution agent via membre | Pages/routes et affichage de rôle | Tests frontend | PARTIAL | Pas de workflow applicatif pour promouvoir un utilisateur au rôle global `agent` ou `admin`; l'admin Django reste une voie privilégiée. |
| 8 | Permissions et cloisonnement | Fonctions d'accès par huilerie, propriétaires, gestionnaires, agents, admin | Contrôles dans services et listes filtrées | Routes protégées; `safeReturn` limité | Tests backend présents mais non exécutés | PARTIAL | Le frontend ne remplace pas les contrôles API. La sécurité effective reste à valider sur DB/config réelles. |
| 9 | Dashboard agriculteur | Statistiques, réservations et notifications selon visibilité | Statistiques et réservations privées | Dashboard partagé à contenu adapté au rôle | Frontend testé | PARTIAL | Présent et raccordé, mais mêmes vues statistiques génériques; aucune exécution contre données réelles. |
| 10 | Dashboard propriétaire | Statistiques selon périmètre accessible | Même API de statistiques et gestion | Dashboard partagé, liens vers planning/gestion | Frontend testé | PARTIAL | Pas un espace distinct complet; richesse dépend des APIs de gestion. |
| 11 | Dashboard agent | Périmètre par appartenance locale/`operational_mills` | API de réservation/planning | Même composant dashboard partagé | Frontend testé | PARTIAL | Interface existe, mais pas un tableau de bord agent spécialisé et testé contre données. |
| 12 | Dashboard administrateur | Rôle admin/superuser, liste utilisateurs, statistiques, qualification ML | `GET /api/auth/utilisateurs/`, statistiques, prédiction | Page administration dédiée | Frontend testé | PARTIAL | Consultation d'utilisateurs présente; pas de gestion applicative complète des comptes/rôles. |
| 13 | Gestion des huileries | Création, édition, transfert, activation/suspension et archivage logique | `/api/gestion/huileries/` (GET/POST), `/<id>/` (GET/PATCH), `/<id>/archiver/`, transfert | Workspace avec confirmation explicite | Frontend/backend testés | IMPLEMENTED | Archivage irréversible depuis l’interface, historique conservé; aucune suppression physique. |
| 14 | Gestion des membres | Ajout, désactivation/retrait, contrôle d'appartenance | Membres list/create/remove | Workspace et actions de membre | Tests backend présents, non lancés | IMPLEMENTED | Le rôle est local à une huilerie, ce qui est distinct du rôle global de compte. |
| 15 | Gestion des lignes de trituration | CRUD partiel, activation, validation de capacité | Lignes list/create/detail/patch | Workspace de lignes | Tests backend présents, non lancés | IMPLEMENTED | Pas de suppression distincte; désactivation semble être le mécanisme prévu. |
| 16 | Gestion des capacités | Capacité positive et durée calculée depuis la ligne | Incluse dans API lignes/disponibilité | Saisie et affichage dans workspace | Tests backend présents, non lancés | IMPLEMENTED | Fiabilité sous concurrence non exercée dans cet environnement. |
| 17 | Gestion des horaires | Plages datées ouvertes/fermées, validations et conflits avec réservations | API de plages d'ouverture | Workspace planning | Tests backend présents, non lancés | PARTIAL | Plages date/heure ponctuelles, pas un calendrier hebdomadaire récurrent démontré. |
| 18 | Gestion des indisponibilités | Incidents, maintenance, résolution, annulation et impact réservation | API incidents et actions | Workspace incident | Tests backend présents, non lancés | PARTIAL | Gestion opérationnelle présente; les notifications externes/email ne le sont pas. |
| 19 | Gestion des pannes | Incident de ligne avec dates, motifs, résolution, replanification et accès restreint | Routes incidents | Formulaires/actions de gestion | Tests backend présents, non lancés | IMPLEMENTED | Non vérifié en exécution réelle; notification est interne à l'application. |
| 20 | Calcul de durée | `calculer_duree_trituration`, arrondi et tampon | Durée renvoyée par disponibilité/réservation | Durée et créneaux affichés | Tests de durée backend présents, non lancés | IMPLEMENTED | Calcul déterministe, pas IA. |
| 21 | Réservation | Création transactionnelle et vérification des conditions métier | `POST /api/reservations/` | Parcours de disponibilité puis réservation | Tests frontend; backend non lancé | IMPLEMENTED | La réservation DB ne peut pas être certifiée sur le PostgreSQL du projet dans cet audit. |
| 22 | Vérification des créneaux | Réutilise moteur réservation, plages, incidents et capacité | Disponibilité et calendrier par huilerie | Panneau disponibilité et calendrier | Tests backend présents, non lancés | IMPLEMENTED | Les propositions restent sujettes à concurrence; la création revalide, ce qui est approprié. |
| 23 | Prévention des conflits | `ExclusionConstraint` PostgreSQL, verrouillage et transactions | Erreur de conflit traitée côté API | Erreur API rendue dans l'interface | Tests de concurrence présents, non lancés | IMPLEMENTED | Migration `btree_gist` et contrainte existent; intégrité et concurrence non testées ici. |
| 24 | Confirmation de réservation | Transitions métier contrôlées et historisées | `POST .../confirmer/` | Action selon `actions_autorisees` | Tests backend présents, non lancés | IMPLEMENTED | Aucun email de confirmation. |
| 25 | Annulation | Transitions autorisées, motif et historique | `POST .../annuler/` | Action frontend | Tests backend/frontend présents, backend non lancé | IMPLEMENTED | Pas de notification email. |
| 26 | Refus | Transition métier avec motif et historique | `POST .../refuser/` | Action frontend | Tests backend présents, non lancés | IMPLEMENTED | Pas de notification email. |
| 27 | Replanification | Recherche de créneau et transition, journalisées | `a-replanifier`, `replanifier` | Actions planning/réservation | Tests backend présents, non lancés | IMPLEMENTED | Le parcours et les effets PostgreSQL n'ont pas été lancés ici. |
| 28 | Historique des réservations | Modèle et écriture des transitions | `GET /api/reservations/<id>/historique/` | Détail de réservation | Tests backend présents, non lancés | IMPLEMENTED | Aucun export ou audit externe observé. |
| 29 | Opération réelle de trituration | Démarrer/terminer, quantité et dates réelles, qualification | Actions réservation et liste opérations | Espace opérations | Tests backend présents, non lancés | IMPLEMENTED | « Réelle » signifie saisie utilisateur; aucune intégration capteur/automate. |
| 30 | Géolocalisation | Validation WGS84, stockage Point PostGIS | `PATCH /api/huileries/<id>/localisation/` | `navigator.geolocation`, saisie/interaction carte | Frontend testé; permission navigateur non testée | IMPLEMENTED | Autorisation navigateur, HTTPS et refus utilisateur dépendent du contexte d'exécution. |
| 31 | Carte des huileries en Tunisie | Catalogue PostGIS, coordonnées optionnelles | Liste active et recherche proche | Carte Leaflet/OSM avec marqueurs issus de l'API | Frontend testé | PARTIAL | Carte réelle mais inventaire et positions vérifiées non fournis par le code; scénario seed explicitement fictif. |
| 32 | Recherche des huileries | Filtre gouvernorat et rayon géographique | `/api/huileries/`, `/proches/` | Recherche, filtre et pagination | Frontend testé | IMPLEMENTED | Recherche par ville/zone libre absente; gouvernorat est le filtre textuel géographique. |
| 33 | Calcul des distances | `Distance` PostGIS, tri par proximité | Réponse de catalogue inclut distance pour recherche proche | Distance affichée sur résultat/recommandation | Tests backend présents, non lancés | IMPLEMENTED | Pas d'évaluation PostGIS réelle faute d'environnement. |
| 34 | Disponibilité des huileries | Vérifie chaque ligne via moteur commun | `POST /<id>/disponibilite/`, `/creneaux/` | Disponibilité et choix de créneau | Tests backend présents, non lancés | IMPLEMENTED | Valeur à l'instant de lecture; création revalide ensuite. |
| 35 | Recommandation de l'huilerie la plus proche | Trie par distance PostGIS parmi les créneaux compatibles | `POST /api/huileries/recommandations/` | `RecommendationPanel` et explication traduite | Tests backend isolés PostgreSQL/PostGIS | IMPLEMENTED | Classement géographique direct, pas par temps de trajet routier. |
| 36 | Recommandation après panne | Moteur peut exclure les lignes indisponibles et rechercher ailleurs | API recommandations publique; proposition interne propriétaire | Résultats alternatifs et sélection | Tests backend présents, non lancés | PARTIAL | Pas de bascule automatique depuis la panne; le propriétaire propose une alternative. Données réelles non vérifiées. |
| 37 | Recommandation après saturation | Recherche un prochain créneau compatible et classement | API recommandations | Panneau de recommandations | Tests backend présents, non lancés | PARTIAL | Pas de preuve d'un flux exhaustif de saturation au runtime; résultat limité au rayon et à l'attente demandés. |
| 38 | IA pour durée de trituration | Entraînement expérimental et évaluation historiques séparés; production déclarée formule | API d'état/qualification admin, aucune API de prédiction de production | État de prédiction admin | Tests présents, non lancés | MISSING | Aucun modèle entraîné n'est chargé dans le chemin utilisateur; l'estimation de production est la formule. |
| 39 | Fallback de prédiction | Formule déterministe active; artefact d'évaluation isolé | Pas de prédiction ML active | UI présente l'état du modèle | Tests présents, non lancés | PARTIAL | La formule est le seul moteur en production; il n'existe pas de bascule d'un modèle actif vers la formule. |
| 40 | Notifications | Modèle d'événements idempotents et notifications destinataires | Liste et marquage lu | Centre de notifications | Tests backend/frontend présents | PARTIAL | Notifications uniquement internes; elles ne remplacent pas email/push. |
| 41 | Emails | SMTP, templates texte/HTML et notifications d'activation, reset et événements métier après commit | Envois branchés sur inscription, réservation, transitions et incidents | Confirmation d'activation et erreurs métier | Tests avec backend email mémoire; SMTP réel non exécuté | PARTIAL | Identifiants fournisseur et délivrabilité réelle non vérifiés; envoi synchrone. |
| 42 | Gmail API | Aucune intégration Google/OAuth trouvée | Absente | Absente | Non applicable | MISSING | L'implémentation éventuelle est SMTP générique, pas Gmail API. |
| 43 | Internationalisation française | Ressources i18next et Django `locale/fr` | `Accept-Language` transmis | Toutes les surfaces principales utilisent i18n | 78 tests frontend passent | PARTIAL | Des textes français restent codés en dur; couverture complète des erreurs/états non établie. |
| 44 | Internationalisation anglaise | Ressources JSON et gettext anglais | Langue transmise | Sélecteur et traduction disponibles | Tests frontend passent | PARTIAL | Complétude de chaque écran et email non certifiée; certains libellés statiques restent. |
| 45 | Internationalisation arabe | Ressources JSON/gettext arabes, choix persistant | Langue transmise | Sélecteur et traduction disponibles | Tests frontend passent | PARTIAL | Couverture exhaustive non démontrée; arabe dans emails limité au flux reset selon langue de requête. |
| 46 | RTL arabe | `dir="rtl"`, adaptations CSS et contrôles de carte | Backend ne contrôle pas le layout | RTL global et ajustements Leaflet | Tests frontend passent | PARTIAL | Vérification visuelle réelle sur toutes les pages/appareils non effectuée. |
| 47 | Responsive design | Sans objet | Sans objet | CSS inclut breakpoints mobile/tablette et navigation responsive | TypeScript/tests passent; aucune inspection browser | PARTIAL | Présence responsive constatée; pas de test visuel navigateur multi-tailles exécuté. |
| 48 | Sécurité | Hash Django, activation signée, CSRF, session HTTPOnly/SameSite, throttling, validations et permissions | Contrôles d'accès dans services et endpoints | Pas de stockage JS du secret de session; erreurs réseau traitées | Suite PostgreSQL isolée et tests frontend | PARTIAL | La base configurée et le proxy de production ne sont pas vérifiés; le profil local reste DEBUG. |
| 49 | Gestion des erreurs | Handler DRF et erreurs métier stables | Codes/messages d'erreur | `ApiError`, états erreur/chargement et retry sur plusieurs vues | Frontend testé | PARTIAL | L'exhaustivité des états de toutes les pages et les erreurs réelles n'est pas vérifiée. |
| 50 | Consommation complète des API frontend | Endpoints listés ci-dessous | Contrat OpenAPI maison à `/api/schema/` | `api.ts` et `workspaceApi.ts`, appels depuis pages/workspaces | Tests UI et TypeScript passent | NOT VERIFIED | Le raccordement statique est visible, mais exhaustivité et compatibilité de toutes les réponses ne peuvent pas être confirmées sans runtime; quelques endpoints backend de détail/action ne sont pas nécessairement appelés. |

## Inventaire des endpoints backend et consommation frontend

Préfixes ci-dessous : `/api/auth/`, `/api/huileries/`, `/api/gestion/`, `/api/predictions/` et `/api/` selon le montage dans `backend/config/urls.py`. Sauf routes publiques de lecture/recherche et session, l'authentification par défaut DRF exige une session. Les écritures protégées exigent CSRF. Les règles exactes par objet sont dans les services métier.

| Endpoint(s) | Méthodes observées | Accès / rôle principal | Utilisation frontend |
|---|---|---|---|
| `/api/schema/` | GET | Public | Pas d'appel UI identifié; contrat consultable. |
| `/api/auth/session/` | GET | Public | `getSession`, initialisation/renouvellement de session (`Auth.tsx`). |
| `/api/auth/connexion/`, `/inscription/` | POST | Public, throttling et CSRF | Pages `AuthPage.tsx`. |
| `/api/auth/deconnexion/` | POST | Session | Navigation compte `Auth.tsx`. |
| `/api/auth/profil/` | GET, PATCH | Session utilisateur | Page profil (`AccountPages.tsx`). |
| `/api/auth/mot-de-passe/` | POST | Session utilisateur | Formulaire profil. |
| `/api/auth/mot-de-passe-oublie/`, `/reinitialiser-mot-de-passe/` | POST | Public, throttling et CSRF | `PasswordResetPage.tsx`. |
| `/api/auth/activation/`, `/activation/renvoyer/` | POST | Public, throttling et CSRF | Page `/activation-compte`; jeton dans le fragment URL. |
| `/api/auth/utilisateurs/` | GET paginé | Admin/superuser | Écran administration. |
| `/api/huileries/` | GET paginé | Public, huileries actives | `findMills`, carte et liste `MillFinder.tsx`. |
| `/api/huileries/proches/` | POST paginé | Public, recherche géographique | `findMills`, géolocalisation/carte. |
| `/api/huileries/recommandations/` | POST | Public, recherche sans mutation | `findRecommendations`, `RecommendationPanel.tsx`. |
| `/api/huileries/<id>/` | GET | Public, huilerie active | `getPublicMill`, détail public. |
| `/api/huileries/<id>/localisation/` | PATCH | Session + propriétaire/gestionnaire/admin | `savePosition`, workspace. |
| `/api/huileries/<id>/disponibilite/`, `/creneaux/` | POST | Public, recherche en lecture | `checkAvailability`, `getSlotCalendar`, `AvailabilityPanel.tsx` / calendrier. |
| `/api/gestion/huileries/` | GET paginé, POST | Membres opérationnels; création contrôlée | `getManagedMills`, `saveMill`, workspace. |
| `/api/gestion/huileries/<id>/` | GET, PATCH | Périmètre opérationnel; mutation selon permission | `getManagedMill`, `saveMill`. |
| `/api/gestion/huileries/<id>/archiver/` | POST | Propriétaire/gestionnaire autorisé | `archiveMill` après confirmation explicite dans le workspace. |
| `/api/gestion/huileries/<id>/transferer/` | POST | Propriétaire/admin selon service | `transferMill`. |
| `/api/gestion/huileries/<id>/lignes/` | GET paginé, POST | Gestion de l'huilerie | `getLines`, `saveLine`. |
| `/api/gestion/lignes/<id>/` | GET, PATCH | Huilerie opérationnelle; modification gestionnaire | `saveLine`; GET utilisé selon workspace. |
| `/api/gestion/huileries/<id>/horaires/` | GET paginé, POST | Gestion de l'huilerie | `getOpenings`, `saveOpening`. |
| `/api/gestion/horaires/<id>/` | GET, PATCH | Gestion de l'huilerie | `saveOpening`. |
| `/api/gestion/huileries/<id>/membres/` | GET paginé, POST | Propriétaire/gestionnaire/admin | `getMembers`, `saveMember`. |
| `/api/gestion/huileries/<id>/membres/<user_id>/retirer/` | POST | Gestion des membres | `revokeMember`. |
| `/api/gestion/lignes/<id>/incidents/` | GET paginé, POST | Agent autorisé à signaler; gestionnaire pour administration | `getIncidents`, `createIncident`. |
| `/api/gestion/incidents/<id>/` | GET, PATCH | Gestion de l'incident | Appels workspace selon action. |
| `/api/gestion/incidents/<id>/{prolonger,resoudre,annuler}/` | POST | Gestionnaire/propriétaire/admin selon service | `changeIncident`. |
| `/api/reservations/` | GET paginé, POST | Session; lecture limitée à ses réservations ou huileries opérées; création agriculteur | `getBookings`, `filteredBookings`, `createBooking`. |
| `/api/reservations/<id>/` | GET | Même périmètre objet | `getBooking`. |
| `/api/reservations/<id>/historique/` | GET paginé | Même périmètre objet | `getHistory`. |
| `/api/reservations/<id>/alternatives/` | POST | Opérateur de réservation, contrôlé par service | `proposeAlternative`. |
| `/api/reservations/<id>/{confirmer,refuser,annuler,a-replanifier,replanifier,demarrer,terminer}/` | POST | Transitions métier et permissions par rôle/objet | `bookingAction`, `cancelBooking`, vues réservation/planning/opérations. |
| `/api/operations/` | GET paginé | Réservations visibles selon rôle | `getOperations`. |
| `/api/operations/<id>/` | GET | Périmètre opérationnel | Aucun appel dédié identifié dans `workspaceApi.ts`; fonction d'affichage à confirmer. |
| `/api/notifications/` | GET paginé | Session, destinataire courant | `getNotifications`. |
| `/api/notifications/<id>/lire/` | POST | Destinataire courant seulement | `readNotification`. |
| `/api/statistiques/`, `/api/indicateurs/` | GET | Session, périmètre selon utilisateur et filtres | `getStatistics`, `getIndicators`, dashboards. |
| `/api/predictions/etat/` | GET | Admin | `getPredictionStatus`, panneau administration. |
| `/api/predictions/operations/<id>/qualifier/` | POST | Admin | Qualification d'opération; usage UI à contrôler dans le panneau. |

Les routes de login/reset sont publiquement appelables, avec throttling défini dans `settings.py`. Les routes de recherche publique sont des lectures; leurs POST transportent les paramètres dans le corps. Les vues publiques de recherche désactivent l'authentification par session, évitant qu'un CSRF soit demandé pour ces recherches.

## Authentification, rôles et dashboards

- Le compte dérive d'`AbstractUser`; email Django unique, mot de passe via `create_user`, validateurs Django. Inscription limite les rôles à `agriculteur` et `proprietaire` (`accounts/serializers.py`). Aucun état « email vérifié » ni token d'activation n'existe.
- Connexion par session Django, `SessionAuthentication`, CSRF sur mutations, cookies HTTPOnly et SameSite; secure dépend de `DJANGO_DEBUG`/`DJANGO_SECURE_COOKIES` (`config/settings.py`, `core/authentication.py`). Aucun token n'est stocké dans `localStorage`.
- Mot de passe oublié : lien signé Django, expiration `PASSWORD_RESET_TIMEOUT`, réponse uniforme pour éviter l'énumération, throttling. En DEBUG, backend email console par défaut. Pas de flux de confirmation de compte.
- Le rôle global se trouve dans `User.role`; rôles locaux gestionnaire/agent dans `HuilerieMembre`. Un utilisateur ne peut pas transmettre `role` via PATCH profil (`ProfileInputSerializer` ne l'inclut pas). L'admin Django et la configuration de comptes privilégiés restent à protéger en exploitation.
- `RequireAuth`, `dashboardPath`, `dashboardRole` dirigent chaque rôle vers `/app/<role>`. Les quatre routes existent; seul admin a une page d'administration dédiée, les trois autres partagent `DashboardPage` et affichent des libellés/actions adaptés. Les routes générales privées ne sont pas toutes limitées par rôle dans le routeur React; l'API doit et semble appliquer le contrôle autoritatif.
- Absence d'activation de compte, possibilité d'inscription propriétaire sans validation, et absence de gestion applicative des rôles globaux constituent les écarts fonctionnels principaux.

## Réservation, disponibilité et opérations

- `bookings/services.py` porte la formule, la création, l'expiration, la validation des créneaux et les transitions. Quantité, dates futures, horaires, panne/indisponibilité et disponibilité sont validés côté serveur.
- Les migrations définissent `booking_line_no_overlap` par `ExclusionConstraint` sur l'intervalle timestamptz et la ligne; migration `0001_enable_btree_gist.py`. Des transactions/verrous `select_for_update` et une conversion des erreurs d'intégrité sont présents. Les tests source couvrent notamment concurrence et transitions, mais ils n'ont pas été exécutés ici.
- Les réservations temporaires ont un délai configurable et une commande `expirer_reservations`; le service tente aussi d'expirer les holds sur accès réservation. Aucun planificateur/scheduler externe n'est présent dans le code inspecté, donc l'expiration périodique autonome dépend du déploiement.
- Confirmation, refus, annulation, replanification et début/fin d'opération sont des transitions distinctes avec historique. Quantité et heures réelles de l'opération sont enregistrables; aucune lecture automatique d'équipement n'est intégrée.
- La contrainte PostgreSQL est une bonne protection, mais ne peut être tenue pour opérationnelle avant vérification migrations + tests de concurrence sur PostgreSQL/PostGIS compatible.

## Carte, géolocalisation et recommandations

- Carte : React-Leaflet + tuiles OpenStreetMap configurables, centre initial en Tunisie; marqueurs construits à partir des réponses backend. Les huileries sans coordonnées ne sont pas marquées. Les coordonnées sont des `PointField` WGS84 PostGIS et peuvent être gérées par utilisateur autorisé.
- Le navigateur demande la géolocalisation explicitement; recherche par rayon et gouvernorat est implémentée. Pas de recherche texte par ville/zone et pas de permission de position silencieuse.
- La recherche de proximité calcule les distances via PostGIS. La disponibilité partage le moteur de réservation, et les recommandations cherchent des créneaux par ligne active avec les contraintes de temps/capacité/ouverture/indisponibilité.
- Le classement est explicitement `attente_distance_duree_capacite`; une recommandation avec disponibilité immédiate peut donc passer avant une huilerie plus proche. « La plus proche » n'est pas un critère dominant.
- En cas d'incident, le backend peut notifier les réservations affectées et des alternatives peuvent être proposées; ce n'est pas une recommandation automatique déclenchée pour l'agriculteur avec redirection atomique. Les données réelles des huileries ne sont pas incluses dans le code. La commande de démo localise une huilerie fictive à Sfax seulement si `--localiser` est donné.

## IA / durée de trituration

1. **Production observée :** formule déterministe `ceil(quantité / capacité × 60) + tampon` dans `bookings.services.calculer_duree_trituration`.
2. **Code ML expérimental :** entraînement Ridge, extraction de données qualifiées, split chronologique, mesure MAE et stockage d'artefact numérique dans `predictions/training.py` et `predictions/dataset.py`.
3. **Modèle entraîné utilisé par les réservations :** non. `predictions/estimation.py` retourne `methode=formule`, `modele_version=None`; la fonction d'entraînement précise qu'elle n'est pas importée par les chemins de réservation; l'état API dit `production: formule`.
4. **Fonctionnalité IA opérationnelle :** non. Le script d'entraînement permet une évaluation expérimentale mais ne met pas un modèle en service. La formule n'est pas un fallback d'un modèle actif, elle est l'unique méthode active.

## Emails et notifications

- Le système de notifications persiste des événements internes avec clé d'idempotence et permet de marquer comme lus. Il alimente les pages notifications/dashboards.
- L'email actuellement prouvé dans le code concerne la réinitialisation de mot de passe, avec template texte, URL frontend de confiance et token Django.
- Configuration présente pour backend SMTP; valeurs par défaut en développement dirigent vers console. Aucun appel Gmail API, OAuth ou template email de confirmation/réservation n'a été repéré. Aucun message réel n'a été envoyé.
- Le comportement en échec SMTP n'a pas été exécuté. En production, l'envoi, les identifiants, TLS et la politique de reprise doivent être validés sans exposer les secrets.

## Internationalisation, UX et qualité frontend

- i18next contient des ressources JSON fr/en/ar pour common, mills, bookings, recommendations, auth, workspace, predictions, insights, landing et portal. La langue est choisie depuis localStorage ou navigateur, persistée et envoyée à l'API via `Accept-Language`.
- L'arabe applique `document.documentElement.dir = 'rtl'`; CSS et position de contrôle Leaflet incluent adaptations RTL. Les pages auth/login/register sont des pages complètes, non des popups.
- Le code contient des états loading/error/retry et plusieurs médias CSS responsive; le dashboard et les vues publiques utilisent des données d'API plutôt qu'un tableau statique universel. Les ressources démo restent explicitement fictives.
- La couverture exhaustive des traductions, des erreurs, des emails, du RTL et des tailles réelles n'a pas été vérifiée visuellement. Des libellés de code et textes statiques demeurent; les tests i18n sont ciblés, pas une preuve exhaustive.
- Le frontend possède sept fichiers de test exécutés; la compilation TypeScript a passé. La compilation Vite complète n'a pas été lancée car elle écrit son artefact `dist`, alors que le périmètre demandé n'autorisait la création que du rapport.

## Bugs, risques et lacunes techniques documentés

| Priorité | Problème | Localisation / preuve de code | Conséquence |
|---|---|---|---|
| P1 | Délivrabilité des emails non vérifiée | `core/email.py`, configuration SMTP, activation et notifications métier après commit | Le code envoie les événements, mais les identifiants et la délivrabilité du fournisseur n'ont pas été testés. Gmail API/OAuth reste absent. |
| P1 | IA absente du calcul réellement servi | `predictions/estimation.py` marque `formule-v1`; `predictions/services.py` déclare production formule; `bookings/services.py` appelle le calcul déterministe | La promesse d'estimation intelligente n'est pas satisfaite. |
| P1 | Suppression physique d'huilerie absente par choix de conservation | `mills/management_urls.py` expose l’action `archiver/`; réservations et historiques sont reliés à l’enregistrement | L’archivage logique retire l’huilerie du catalogue et replanifie ses demandes futures; aucune ligne historique n’est supprimée. |
| P1 | Aucune donnée d'huileries réelles embarquée | Modèle catalogue vide par construction; `seed_demo.py` crée des comptes/lieu explicitement fictifs | Carte réellement alimentée dépend d'un import/exploitation non présent; ne pas confondre marqueurs démo et établissements vérifiés. |
| P1 | PostgreSQL non disponible pour les vérifications d'intégration | `pg_isready` ne trouve aucun serveur sur `/var/run/postgresql:5432`; `showmigrations --plan` échoue à la connexion | État des migrations appliquées, PostGIS, contrainte anti-chevauchement et concurrence non certifié; aucune base n'a été modifiée. |
| P2 | Recherche géographique limitée | `mills/geography.py` filtre gouvernorat/rayon; pas de champ ville séparé | La recherche par ville/zone demandée n'est pas disponible en filtre structuré. |
| P2 | Expiration planifiée dépend du déploiement | commande `bookings/management/commands/expirer_reservations.py`; pas de scheduler repéré | Les holds peuvent expirer à la prochaine opération, mais nettoyage périodique autonome non garanti si la commande n'est pas planifiée. |
| P2 | Interfaces de rôle partiellement communes | `frontend/src/App.tsx` envoie trois rôles vers `DashboardPage` | Les écrans agent/propriétaire existent comme vues adaptées, mais ne forment pas des dashboards complets séparés. |
| P3 | Vérification responsive/RTL visuelle incomplète | CSS avec breakpoints et règles RTL, sans parcours browser exécuté pendant cet audit | Régressions visuelles spécifiques à certains tableaux, écrans et directions restent possibles. |

Aucun défaut BROKEN n'est retenu sur la seule base de l'inspection statique; plusieurs fonctions critiques restent PARTIAL ou NOT VERIFIED faute de runtime, sans les présenter comme validées.

## Vérifications et commandes exécutées

| Commande | Résultat | Portée / limite |
|---|---|---|
| `python manage.py check` | Non exécutée : `python: command not found` | Le lanceur `python` manque. |
| `python3 manage.py check` (Python système) | Échec avant initialisation Django : `ModuleNotFoundError: No module named 'django'` | Le virtualenv `.venv` a ensuite été trouvé; résultats de suivi ci-dessous remplacent cette tentative initiale. |
| `npm test -- --run` dans `frontend/` | **PASS** — 7 fichiers, 78 tests | Tests Vitest/JSDOM; ne testent pas le navigateur/OS réel. |
| `npx tsc --noEmit` dans `frontend/` | **PASS** | Vérification TypeScript sans création de fichiers. |
| Tests Django/PostgreSQL | **261 passés, 1 ignoré** en DB isolée | La base configurée du projet n'a pas été utilisée; migrations et tests ont utilisé le cluster temporaire. |
| `npm run build` | **PASS** dans le suivi de mission | Build Vite produit sous `frontend/dist`; TypeScript passe aussi sans émission séparément. |
| `git status` | Impossible | Le dossier courant n'est pas reconnu comme dépôt Git (`fatal: not a git repository`). État de modifications préalable non vérifiable par Git. |

### Suivi de vérification backend — Phase 1

Le virtualenv du projet a été localisé dans `.venv/` (Python 3.12.3; Django 5.2.18, DRF 3.18.3, psycopg 3.3.6, django-environ 0.14.0). Le premier contrôle fait avec le Python système n'avait pas Django; ce suivi utilise explicitement le Python du virtualenv.

| Vérification complémentaire | Résultat | Portée / limite |
|---|---|---|
| `../.venv/bin/python manage.py check` depuis `backend/` | **PASS** — aucun problème système | Vérifie chargement apps/settings, pas la disponibilité des API contre PostgreSQL. |
| `../.venv/bin/python manage.py makemigrations --check --dry-run` | **No changes detected**; avertissement de connexion | Cohérence statique modèles/migrations confirmée. L'historique appliqué en base n'a pas pu être contrôlé, car PostgreSQL local ne répond pas. |
| Tests backend sans accès base : durée, contrat OpenAPI, coordonnées, intervalles, chronologie prédiction, i18n | **PASS** — 20 tests | Le runner confirme qu'aucune base n'a été configurée pour ces classes (`Skipping setup of unused database(s): default`). ORM, API DB, PostGIS et concurrence ne sont pas couverts. |
| `pg_isready` | **Unavailable** — `/var/run/postgresql:5432 - no response` | Aucun serveur PostgreSQL local accessible. Version PostgreSQL, PostGIS installé, extensions, index, migrations appliquées et anti-chevauchement runtime restent inconnus. |
| `../.venv/bin/python manage.py showmigrations --plan` | **NOT RUN** — `OperationalError` de connexion | La commande doit lire `django_migrations`; elle n'a pas pu établir la connexion. Aucune migration n'a été appliquée. |
| `../.venv/bin/python manage.py check --deploy` | **PASS avec 6 avertissements** | HSTS absent, SSL redirect absent, clé de déploiement signalée trop faible, cookies secure non activés et `DEBUG=True`. C'est le profil de développement observé; ne pas activer HSTS ou redirection sans confirmer le TLS/proxy. La valeur de clé n'est pas reproduite ici. |

La base est configurée en backend PostGIS et en hôte local selon les settings chargés, mais son nom n'a pas été publié et l'historique réel n'est pas vérifiable. Aucun test Django nécessitant une base n'a été lancé : aucune base de test distincte n'est explicitement configurée et le serveur cible n'est pas disponible. Aucun test n'a créé ou supprimé une base, et aucune donnée n'a été modifiée.

Le contrôle statique additionnel n'a pas mis en évidence de correction backend sûre à appliquer sans confirmation des règles de déploiement ou des données existantes. Le service d'inscription normalise l'email en minuscules et les champs de rôle du profil sont en lecture seule; aucun contournement API de rôle n'a été démontré. Les permissions métier et l'intégrité PostgreSQL ne sont toutefois pas certifiées sans la suite DB. Aucun fichier source n'a été modifié durant cette phase.

#### Bilan Phase 1

**Corrections source : aucune.** Il n'y a pas eu de défaut reproductible dans les vérifications sans base qui justifie une modification. Les problèmes opérationnels les plus importants (permissions sur objets réels, transitions, historique, migrations appliquées, conflit PostgreSQL, PostGIS et concurrence) nécessitent le serveur absent. Modifier le code sans pouvoir reproduire puis retester ces cas risquerait de masquer ou d'introduire un défaut. Le rapport initial contenait une suspicion excessive sur une course d'email; elle a été retirée, car les chemins API normalisent l'email avant écriture et la contrainte unique protège le stockage identique.

| Contrôle Phase 1 | Résultat | Commentaire |
|---|---|---|
| Django check | PASS | `manage.py check`, aucun problème. |
| Migration check | PASS partiel | Aucun changement de modèle détecté; avertissement car lecture de l'historique DB impossible. |
| Tests backend | PASS partiel | 20 tests sans DB; suite complète non exécutée. |
| Tests sécurité | NOT RUN | Les tests API/auth ORM nécessitent une DB. `check --deploy` donne 6 avertissements de profil de développement. |
| Tests permissions | NOT RUN | Les tests présents sont DB-backed; revue statique faite, pas d'accès objet vérifié à l'exécution. |
| Tests réservations | NOT RUN | Les tests de création/transitions/expiration nécessitent PostgreSQL. |
| Tests concurrence PostgreSQL | NOT RUN | Aucun serveur PostgreSQL accessible. |
| Tests PostGIS | NOT RUN | Extension et requêtes géographiques non exécutées. |

Scores de fiabilité provisoires (lecture du code + preuves d'exécution disponibles, sur 10; ils ne constituent pas une certification) :

| Domaine | Score | Motif principal |
|---|---:|---|
| Sécurité | 6/10 | Bonnes protections applicatives; profil `check --deploy` à durcir/configurer avant production et pas de validation dynamique. |
| Authentification | 7/10 | Session, CSRF, throttling et reset conçus; activation email absente, endpoints DB non testés. |
| Permissions | 6/10 | Cloisonnement explicite dans les services et listes; aucun test ORM/API des permissions exécuté ici. |
| Réservations | 6/10 | Transactions, verrous et contrainte déclarés; moteur métier conséquent, mais tests PostgreSQL non exécutés. |
| PostgreSQL/PostGIS | 2/10 | Configuration et migrations présentes, serveur/extension/état appliqué inconnus. |
| API | 7/10 | Contrat/routes résolus par les tests OpenAPI et checks; intégration API↔DB non exécutée. |
| Tests | 5/10 | 20 tests unitaires sans DB passent; tests les plus critiques attendent PostgreSQL. |
| Performance | 5/10 | Pagination et plusieurs `select_related` présents; profilage absent et calcul des actions par réservation peut entraîner des requêtes répétées. |

Avant la Phase 2, la condition de reprise est une base PostgreSQL/PostGIS de test explicitement isolée et accessible. Il faudra alors exécuter la suite complète et corriger les défauts qu'elle établit; aucun résultat ci-dessus ne certifie l'intégrité runtime de la réservation.

## Fonctionnalités manquantes (constat synthétique)

- Gmail API/OAuth.
- Modèle ML entraîné, chargé et utilisé pour les estimations en réservation.
- Suppression physique d'huilerie (l’archivage logique est disponible).
- Emails pour confirmation/refus/annulation/replanification/panne.
- Source de données réelles et vérifiées des huileries incluse dans le projet.
- Filtre structuré par ville/zone.
- Recommandation automatique déclenchée directement par indisponibilité et classement principalement par proximité.
- Gestion applicative complète des rôles globaux et séparation complète des dashboards par rôle.

## Plan de correction priorisé

Ce plan reflète les écarts identifiés pendant l'audit initial. Plusieurs sujets ont
depuis été traités dans le suivi de mission ajouté à la fin de ce document ; les
éléments non résolus restent des pistes de travail et ne doivent pas être lus
comme l'état courant du code.

### P0 — Critique

| Sujet | Fichiers | Travail à réaliser | Dépendances | Risque | Test à réaliser ensuite |
|---|---|---|---|---|---|
| Garantir que les droits restent côté serveur et vérifier les migrations/règles de réservation sur PostgreSQL | `accounts/permissions.py`, `mills/access.py`, `bookings/services.py`, migrations `bookings/` | Dans un environnement de test isolé Postgres/PostGIS, vérifier les transitions, cloisonnement par huilerie, contrainte d'exclusion et concurrence; corriger uniquement les écarts démontrés | Base CI dédiée, extension PostGIS et btree_gist | Les tests de verrouillage exigent une configuration DB fidèle | Suite Django complète + tests de concurrence sur PostgreSQL, tests API cross-tenant |

### P1 — Priorité élevée

| Sujet | Fichiers | Travail à réaliser | Dépendances | Risque | Test à réaliser ensuite |
|---|---|---|---|---|---|
| Activation des emails | `accounts/models.py`, `accounts/serializers.py`, `accounts/services.py`, `accounts/api.py`, `accounts/urls.py`, frontend auth | Ajouter un cycle non actif → token expirant → activation; conserver la réponse non révélatrice sur le reset et ne jamais accepter un rôle privilégié à l'inscription | Migration DB, domaine email et URL frontend | Comptes existants et délivrabilité | Tests de token expiré/usage unique, adresse déjà utilisée, course concurrente, compte inactif |
| Exécution backend reproductible | `backend/requirements.txt`, documentation de déploiement | Installer les dépendances dans l'environnement projet et configurer Postgres/PostGIS dédié sans réutiliser une DB production | Environnement Python compatible, PostgreSQL/PostGIS | Mauvaise configuration peut toucher la mauvaise DB; isoler explicitement | `manage.py check`, `makemigrations --check --dry-run`, tests Django complets sur DB de test |
| Alertes email des événements métier | `bookings/notifications.py`, `config/settings.py`, templates `bookings/`, configuration runtime | Ajouter email transactionnel après commit avec reprise/idempotence, templates localisés et échecs observables; choisir SMTP ou Gmail selon décision produit | Fournisseur mail, domaine expéditeur, secrets runtime | Envoi en double ou exposition d'adresse, délivrabilité | Backend email en mémoire, tests d'événements, idempotence et échec fournisseur |
| Source catalogue réelle et vérifiée | `mills/models.py`, import de données à définir, écran gestion | Définir provenance, processus d'import/validation et coordonnées vérifiées; distinguer visiblement établissements démo | Source autorisée, gouvernance des données | Coordonnées erronées induisent déplacement/réservation impossible | Validation de schéma, géocodage contrôlé, tests filtre rayon et marqueurs |
| Contrat de suppression d'huilerie | `mills/management_api.py`, `mills/management_urls.py`, `mills/services.py`, workspace frontend | Décider suppression logique ou archivage; protéger réservations/historique et implémenter action autorisée | Règles de conservation métier | Perte d'historique ou référence cassée si suppression physique | Tests propriétaire/non propriétaire/admin, données liées et API/UI |
| Clarifier produit IA versus formule | `predictions/`, `bookings/services.py`, `frontend/src/PredictionStatus.tsx` | Soit assumer et nommer l'estimation déterministe; soit définir seuils d'éligibilité, déploiement/versionnage, chargement contrôlé, fallback et monitoring avant d'activer ML | Volume de données opérationnelles qualifiées; décision métier | Prédictions fausses si activation sans données représentatives | Split temporel, comparaison à la baseline, seuil d'acceptation, tests fallback/version |

### P2 — Priorité moyenne

| Sujet | Fichiers | Travail à réaliser | Dépendances | Risque | Test à réaliser ensuite |
|---|---|---|---|---|---|
| Rendre le classement de recommandation conforme à « la plus proche » | `mills/recommendations.py`, `RecommendationPanel.tsx`, traductions | Définir priorité entre distance, attente, capacité; refléter le classement et les motifs dans l'interface | Décision produit sur compromis distance/heure | Classement proche peut recommander une attente longue | Tests d'ordre avec mêmes/différents créneaux, distance, capacité, panne et saturation |
| Déclencher le parcours d'alternative après incident | `mills/services.py`, `bookings/alternatives.py`, notifications, workspace | Rendre visibles aux agriculteurs les alternatives compatibles, permettre sélection et revalidation lors de l'acceptation | Parcours de consentement et règles d'annulation | Replanifier sans accord ou libérer le mauvais créneau | Tests incident→notification→proposition→acceptation/refus et conflits concurrents |
| Structurer la recherche ville/zone et couvrir géographie | `mills/models.py`, serializers/geography, `MillFinder.tsx` | Ajouter champs/normalisation ou stratégie géographique et filtre UI | Dataset avec zones vérifiées | Données ambiguës / noms incohérents | Tests de gouvernorat, ville, rayon et absence de coordonnées |
| Garantir l'expiration des holds en production | commande `expirer_reservations.py`, configuration déploiement | Ajouter et documenter un scheduler périodique ou tâche durable | Cron/worker d'environnement | Commande oubliée ou exécutions multiples | Test idempotence, réservation confirmée non expirée, métrique des holds expirés |
| Compléter gestion rôles et espaces | `accounts/api.py`, serializers/permissions, `Dashboard.tsx`, `App.tsx` | Définir workflow admin audité pour rôle global; affiner routes/actions et dashboards agent/propriétaire | Matrice d'autorisation produit | Attribution incorrecte de privilèges | Tests par rôle sur toutes les routes frontend/API, redirections et rôles inconnus |
| Clore couverture i18n et UX | `frontend/src/locales/{fr,en,ar}`, `frontend/src`, templates email, CSS | Détecter clés manquantes/textes codés en dur; inspection RTL et responsive des vues complexes | Navigateur et tailles cibles | Régression de contenu/layout lors de traduction | Comparaison clés JSON, tests RTL, capture de pages fr/en/ar sur mobile/tablette/desktop |

### P3 — Amélioration

| Sujet | Fichiers | Travail à réaliser | Dépendances | Risque | Test à réaliser ensuite |
|---|---|---|---|---|---|
| Observabilité et contrat API | `core/api.py`, `core/schema.py`, scripts de vérification | Ajouter vérification de contrat automatisée et journalisation sans données personnelles/secrets | Environnement de staging | Logs trop détaillés peuvent exposer des informations | Tests de schéma, erreurs uniformes et revue des logs |
| Qualité frontend et parcours navigateur | `scripts/browser_journey.mjs`, pages principales | Exécuter parcours réels auth→recherche→réservation→gestion dans un staging et traiter les écarts observés | Backend de staging et données de test | Parcours dépendants de services externes | Parcours navigateur multi-rôle et multi-langue, contrôle responsive |

## Conclusion aux 13 questions

1. **Backend réellement fonctionnel ?** `manage.py check` passe et 261 tests passent sur un PostgreSQL/PostGIS isolé (1 test ignoré). La base cible locale reste arrêtée et sa configuration n'a pas été testée.
2. **Toutes les API correctement connectées au frontend ?** Les flux principaux et les nouvelles actions d'activation/archivage sont raccordés et testés. L'exhaustivité totale du contrat runtime reste à confirmer en staging.
3. **Frontend réel ou simulé ?** Le frontend utilise de vraies API pour ses listes, réservations, gestion et stats. Un scénario de démonstration fictif existe; les données de production réelles ne sont pas incluses dans le code audité.
4. **Rôles bien gérés ?** Partiellement : rôle global et rôles locaux avec contrôles backend; le workflow applicatif complet de gestion des rôles globaux reste absent.
5. **Redirections correctes ?** Le code redirige vers le dashboard correspondant et filtre les retours; tests frontend passent. Tous les scénarios backend/roles n'ont pas été exécutés.
6. **Réservation fiable ?** Validation, transactions/verrous et contrainte d'exclusion ont passé la suite sur PostgreSQL/PostGIS temporaire. Il reste à contrôler l'état de migration de la base cible et le comportement sur le déploiement réel.
7. **Carte avec de vraies données ?** Carte et marqueurs sont reliés au catalogue API; disponibilité d'un catalogue vérifié et réel n'est pas démontrée. Les données seed sont fictives.
8. **Recommandation de l'huilerie la plus proche opérationnelle ?** Le moteur vérifie les créneaux et classe maintenant par distance PostGIS, puis heure et durée. Les tests isolés passent; les distances sont géographiques, pas des temps de trajet.
9. **IA implémentée ?** Code d'entraînement expérimental existe; aucun modèle utilisé en production. La durée en réservation est calculée par formule déterministe.
10. **Gmail et emails fonctionnels ?** Activation, réinitialisation et emails métier sont raccordés à SMTP et testés avec le backend mémoire. Gmail API/OAuth et la délivrabilité SMTP réelle ne sont pas vérifiés.
11. **Trois langues correctement implémentées ?** Ressources fr/en/ar, sélection/persistance et RTL présentes; couverture complète du produit non démontrée.
12. **Fonction la plus urgente ?** Vérifier l'historique de migrations de la base cible après confirmation qu'il s'agit bien d'une base de développement, puis configurer et valider le fournisseur email avant une mise en service.
13. **Que faire en premier ?** Un administrateur peut démarrer le cluster local, après quoi il faut vérifier la cible sans partager `.env`, lire `showmigrations --plan` et `pg_isready`, puis tester le proxy, TLS et SMTP en staging. Ne pas appliquer de migration à la base cible sans sauvegarde et confirmation explicite de son rôle.

## Suivi de la mission de finalisation — 21 novembre 2026

### Changements réellement appliqués

- L'inscription crée maintenant un compte inactif. Un jeton Django signé, expirant
  après `ACCOUNT_ACTIVATION_TIMEOUT` (24 h par défaut), active le compte une seule
  fois. Le renvoi a une réponse générique et un rate limit ; l'activation ne crée
  pas de session. La page React de renvoi/activation est traduite FR/EN/AR et
  retire le jeton du fragment avant l'appel API.
- L'email est centralisé dans `core.email`, multipart texte/HTML et déclenché
  après commit. Les templates couvrent activation, réinitialisation et les
  notifications raccordées aux demandes, transitions, incidents et opérations.
  Les erreurs de livraison ne font pas échouer les transactions métier et les
  logs n'incluent ni destinataire, ni contenu, ni texte d'exception fournisseur.
  L'envoi reste synchrone avec un délai SMTP maximal de 10 s ; aucun worker durable
  n'est configuré.
- L'unicité de l'email est désormais insensible à la casse au niveau PostgreSQL.
  La migration vérifie les collisions historiques avant d'ajouter la contrainte
  et s'arrête avec un message d'action sans révéler les adresses dupliquées.
- Les recommandations classent maintenant les huileries par distance PostGIS
  parmi celles ayant un créneau compatible, puis par début, durée et capacité.
  L'explication a été actualisée dans l'interface et en français, anglais et arabe.
- La configuration de production exige une clé longue et des hôtes explicites.
  Redirection HTTPS, cookies sécurisés et HSTS sont configurables ; HSTS reste
  désactivé par défaut jusqu'à validation du domaine/proxy. Les pages métier sont
  découpées à la demande ; le build ne dépasse plus le seuil de chunk Vite.
- Les ressources i18n Django ont été complétées. Le README, le guide email, le
  guide de déploiement et les règles de provenance des huileries ont été mis à jour.

### Données et limites métier

Des sources du catalogue officiel tunisien ont été repérées :
[Sousse](https://catalog.data.gov.tn/fr/dataset/liste-des-huileries-au-gouvernorat-de-sousse),
[Médenine, campagne 2025–2026](https://catalog.data.gov.tn/dataset/liste-des-huileries-et-systeme-de-transformation-pour-la-campagne-agricole-gouvernorat-de-medenine)
et [statistiques de Monastir](https://catalog.data.gov.tn/fr/dataset/evolution-de-nombre-des-huileries).
Elles sont par gouvernorat, avec formats et granularités variables. Aucun jeu
n'a été importé : le modèle opérationnel exige un propriétaire et des coordonnées
pour la carte, et la création de ces champs par approximation inventerait une
relation ou une position. La procédure et les limites sont documentées dans
`docs/catalogue-huileries.md`.

Le modèle ML n'a pas été activé : il reste expérimental et les données métier
disponibles n'ont pas permis de mesurer un jeu réel qualifié. La réservation
utilise toujours la formule déterministe ; aucune métrique de simulation n'est
présentée comme qualité réelle. L'API Gmail/OAuth n'est pas intégrée ; le chemin
disponible est SMTP, non validé avec des identifiants fournisseur réels.
L'archivage logique est implémenté : il retire l'huilerie du catalogue public,
conserve les données et place les réservations futures affectées à replanifier.
La suppression physique reste absente par choix de conservation de l'historique.

### PostgreSQL et périmètre vérifié

- PostgreSQL 16.15 et PostGIS 3.4.2 sont installés. Le cluster local `16/main`
  était arrêté. `pg_lsclusters` le confirme ; le journal indique un arrêt propre,
  sans raison d'échec. `pg_ctlcluster` sans privilège n'a rien modifié ; la
  commande `sudo -n` échoue car un mot de passe est requis. Aucun `.env` n'a été lu.
- Toutes les migrations, dont `accounts.0003_case_insensitive_email_unique` et
  `mills.0006_huilerie_archivage_logique`, ont été appliquées à un cluster
  PostgreSQL/PostGIS temporaire
  sous `/tmp`, indépendant de la base du projet. Le cluster local et sa base
  applicative n'ont reçu aucune écriture. L'historique réel des migrations de
  cette base reste inconnu.
- `manage.py check` passe. `makemigrations --check --dry-run` dit **No changes
  detected**, avec avertissement de connexion à la base locale indisponible.
- `check --deploy` sur la configuration de développement produit 6 avertissements
  attendus (DEBUG, clé de développement, cookies, SSL redirect et HSTS). Le même
  contrôle avec un environnement production éphémère contenant une clé aléatoire,
  hôte et options TLS/HSTS explicites passe sans avertissement ; cela ne valide
  pas un proxy ni un domaine de production réel.

### Vérifications après changements

| Vérification | Résultat | Portée |
|---|---|---|
| `manage.py check` | **PASS** | Chargement Django et configuration courante. |
| `makemigrations --check --dry-run` | **PASS** — aucune migration manquante | Historique de la DB locale non vérifié. |
| Tests backend via `scripts/test_postgres.py test --noinput -v 1` | **261 passés, 1 ignoré** | Cluster temporaire PostgreSQL/PostGIS ; comprend permissions, concurrence, migrations, activation, emails, archivage logique, recommandations et contraintes. |
| `npm test -- --run` | **78 passés** | Tests Vitest/JSDOM, dont le parcours de confirmation d’archivage. |
| `npx tsc --noEmit` / compilation TypeScript du build | **PASS** | Vérification de types sans émission avant le build Vite. |
| `npm run build` | **PASS** | Build Vite sans avertissement de taille de chunk. |
| `check --deploy` — configuration locale | **6 avertissements** | Profil développement, pas un défaut caché. |
| `check --deploy` — variables production de test | **PASS** | Configuration en mémoire ; aucun secret de déploiement ni accès réseau. |

Une commande de tests Django a d'abord été lancée directement sans le script
isolé ; elle a échoué pendant la connexion avant la création de la base de test.
Le cluster étant arrêté, aucune base ni donnée n'a été créée ou modifiée. Les
exécutions complètes ont ensuite utilisé uniquement le script isolé.

Le parcours frontend d’archivage a révélé que la fiche et la liste n’utilisaient
pas les clés visées par l’invalidation initiale. La mutation invalide maintenant
les requêtes privées actives ; le test de parcours confirme le rechargement du
statut et le masquage des actions de gestion après archivage.

### Blocage restant pour la base locale

Pour démarrer le cluster local et permettre les contrôles **en lecture seule**
de PostGIS et de l'historique appliqué, un utilisateur autorisé doit exécuter :

```bash
sudo pg_ctlcluster 16 main start
```

Après cela, vérifier d'abord la cible dans `backend/.env` localement sans en
partager le contenu, puis exécuter `pg_isready` et `../.venv/bin/python
manage.py showmigrations --plan` depuis `backend/`. Ne pas lancer `migrate` ni
la suite Django contre la base configurée avant d'avoir confirmé que cette cible
est une base de développement et qu'une sauvegarde existe.

