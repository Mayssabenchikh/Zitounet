# PHASE 6 — Espaces métier React et calendrier

## Objectif

Compléter les écrans publics et les espaces agriculteur, propriétaire, agent et
administrateur en les reliant aux API réelles, avec français, arabe RTL et anglais.

## Analyse de l'existant

La phase 5 fournissait la connexion/inscription en dialogue, le profil, la carte,
la demande de réservation et une liste privée avec annulation. Les API de gestion
étaient disponibles, mais leurs formulaires et les actions de suivi n'existaient
pas dans React. Le rôle global d'un utilisateur ne suffisait pas pour connaître
ses droits locaux dans une huilerie.

## Explication

L'interface affiche les contrôles correspondant aux droits renvoyés par Django.
Par exemple, un compte globalement `agent` peut être gestionnaire d'une huilerie
et simple opérateur d'une autre. Le backend décrit donc les droits de chaque
huilerie, puis les actions possibles pour chaque réservation.

Ces informations facilitent l'affichage, sans remplacer la sécurité : le service
revérifie les habilitations, le statut et le planning à chaque écriture. Un bouton
visible ne garantit pas qu'une situation n'a pas changé entre son affichage et
le clic. Les erreurs serveur restent visibles et aucun succès n'est simulé.

Le calendrier utilise aussi le moteur existant. Un espace vide dans un planning
de réservations ne suffit pas à prouver une disponibilité : une fermeture, une
panne, la quantité ou la durée de préparation peut empêcher ce créneau.

## Implémentation et parcours disponibles

| Adresse React | Fonctionnement |
| --- | --- |
| `/` | Accueil public, présentation du parcours et accès à la recherche/connexion |
| `/huileries` | Carte, recherche, disponibilité, alternatives et demande de réservation ; calendrier de suggestions sur 24 heures |
| `/tableau-de-bord` | Compteurs réels du périmètre, liens métier et notifications internes existantes |
| `/gestion` | Huileries accessibles et création par propriétaire/administrateur |
| `/gestion/<id>` | Fiche, GPS, lignes, horaires, incidents et équipe selon habilitation |
| `/agents` | Création et liste des comptes agents (propriétaire / administrateur, sidebar) |
| `/reservations` | Filtres, historique et actions autorisées sur les réservations |
| `/planning` | Agenda de la journée en heure tunisienne, avec pagination |
| `/operations` | Dates et quantités réellement enregistrées lors de la trituration |
| `/administration` | Compteurs globaux pour administrateur, annuaire paginé et liens de supervision |
| `/profil` | Coordonnées, langue et identifiant du compte à communiquer pour une habilitation |

La connexion et l'inscription restent accessibles dans le dialogue de la barre
principale ; il conserve le contexte du créneau choisi.

### Propriétaire et gestionnaire local

La fiche d'huilerie permet de modifier nom, adresse, gouvernorat, téléphone,
statut et position GPS. Lignes et horaires disposent de formulaires de création
et de modification. La désactivation utilise `active: false` et conserve les
données historiques. Les messages expliquent les effets possibles sur les
réservations concernées.

Les incidents peuvent être déclarés, prolongés, résolus après leur début ou
annulés s'ils sont futurs. Les gestionnaires disposent des types panne,
maintenance et autre indisponibilité. Un agent habilité à signaler une panne ne
dispose que du type panne et n'obtient pas les outils de gestion.

Seuls propriétaire et administrateur accèdent à l'équipe.
La création de compte agent se fait hors fiche huilerie, via `/agents` (sidebar).
L'onglet Équipe rattache ensuite un agent existant par **username**. La liste
affiche le username, le rôle local, l'activation et l'autorisation de signalement.

### Réservations et agents

Les boutons renvoyés par le backend permettent confirmation, refus avec motif,
demande de replanification, annulation, replanification, démarrage et fin.
Le formulaire de replanification change l'horaire sur la même ligne. La recherche
publique permet aussi de consulter des alternatives ; elle reste distincte de
cette modification d'une réservation existante.

La fin demande une quantité réelle et une observation facultative. Les dates
réelles de démarrage et de fin sont fixées par Django ; l'interface n'en propose
pas la saisie. L'historique est chargé à son ouverture et reste paginé.

Les filtres de statut et de dates interrogent le backend. Le planning utilise
`fin_apres` et `debut_avant` pour inclure une réservation commencée la veille mais
qui traverse minuit. Les bornes sont converties depuis `Africa/Tunis`, quel que
soit le fuseau du navigateur. Les résultats restent dans le périmètre autorisé.

### Administration et premiers indicateurs

L'administration React expose l'annuaire paginé et la supervision des huileries
et réservations. Les modifications avancées des comptes et privilèges utilisent
l'administration Django existante ; le lien n'est affiché qu'à un compte staff.
Le proxy Vite relaie désormais `/admin` et `/static` en plus de `/api`, pour que
ce lien atteigne réellement Django en développement.

Les tableaux de bord montrent les compteurs disponibles en phase 5 : réservations,
confirmations, demandes en attente, opérations terminées, quantité réellement
traitée et huileries actives du périmètre. Les notifications actuelles peuvent
être marquées lues. Aucune courbe ou donnée statistique fictive n'est ajoutée.
Les nouveaux événements de notification et indicateurs détaillés restent en phase 8.

### Calendrier de suggestions disponibles

Après vérification d'un créneau dans `/huileries`, « Voir les créneaux disponibles »
cherche jusqu'à 12 propositions pour les 24 heures suivantes et la même quantité.
Chaque proposition respecte une ouverture complète, les fermetures, incidents,
réservations bloquantes et dépassements d'opération déjà détectés par les services.
Les suggestions successives d'une même ligne ne se chevauchent pas.

Le nouveau POST public `/api/huileries/<id>/creneaux/` accepte `quantite_kg`,
`debut_prevu`, `fin` et `limite` facultative. La période doit être positive, future
à son début et limitée à sept jours ; la limite de résultats va de 1 à 20.
Les dates exigent un fuseau. Aucune proposition ne finit après la borne `fin`.
La réponse contient `huilerie_id`, `creneaux`, `debut`, `fin`, `verifie_le`, sans
identité ni réservation privée, avec `Cache-Control: no-store`.

Sélectionner une suggestion préremplit l'horaire et relance sa vérification.
Cette consultation ne crée aucune réservation. La liste est limitée et ne
prétend pas représenter toutes les possibilités du planning.

### Langues, formulaires et confidentialité

163 clés ont été ajoutées par langue dans `workspace.json`, soit **284 clés
frontend par langue**. Un message backend a été ajouté et compilé, soit **99
messages applicatifs par catalogue**. Les dates et nombres sont localisés.
Les statuts conservent leurs codes techniques et obtiennent des libellés traduits.

Les formulaires utilisent des libellés associés, les groupes d'actions et tableaux
restent accessibles au clavier, et les propriétés CSS logiques suivent le RTL.
Coordonnées, identifiants et saisies de dates gardent une direction LTR quand
nécessaire. Le changement de langue conserve les champs en cours de saisie d'une
même ressource, tout en rechargeant les données traduites du serveur.

Les nouvelles requêtes privées sont indexées par compte et langue. Elles sont
retirées du cache à la déconnexion ; une réponse d'erreur masque les anciennes
données au lieu de maintenir un écran privé devenu inaccessible. Les écritures
utilisent le jeton CSRF actuel et ne sont pas répétées automatiquement.

## Fichiers créés ou modifiés

- `frontend/src/Dashboard.tsx` : accueil, tableaux de bord, notifications et administration.
- `frontend/src/MillWorkspace.tsx` : formulaires de gestion des huileries et ressources locales.
- `frontend/src/BookingsWorkspace.tsx` : réservations, actions, agenda et opérations.
- `frontend/src/SlotCalendar.tsx` : consultation des suggestions de créneaux.
- `frontend/src/workspace.tsx` : formulaires, pagination, états de chargement/erreur et requêtes privées.
- `frontend/src/workspaceApi.ts` : appels API métier typés.
- `frontend/src/workspace.css` : présentation responsive et RTL compatible.
- `frontend/src/App.tsx`, `frontend/src/Auth.tsx`, `frontend/src/AccountPages.tsx`, `frontend/src/AvailabilityPanel.tsx`, `frontend/src/main.tsx` : routes, navigation, profil et calendrier.
- `frontend/src/api.ts`, `frontend/src/types.ts`, `frontend/src/i18n.ts` : contrats et traductions.
- `frontend/src/locales/fr/workspace.json`, `frontend/src/locales/ar/workspace.json`, `frontend/src/locales/en/workspace.json`.
- `frontend/src/Workspace.test.tsx`, `frontend/src/Auth.test.tsx`, `frontend/src/i18n.test.ts` : parcours et langues.
- `frontend/vite.config.ts` : proxy d'administration et fichiers statiques.
- `backend/accounts/serializers.py` : capacités administrateur/staff en lecture seule.
- `backend/bookings/presentation.py`, `backend/bookings/serializers.py`, `backend/bookings/api.py` : actions autorisées et filtre de chevauchement journalier.
- `backend/mills/calendar.py`, `backend/mills/serializers.py`, `backend/mills/api.py`, `backend/mills/urls.py` : recherche de créneaux.
- `backend/mills/management_serializers.py`, `backend/mills/management_api.py`, `backend/core/views.py` : habilitations dans les réponses privées.
- `backend/core/schema.py` : endpoint et filtre documentés dans OpenAPI.
- `backend/mills/tests_workspace.py`, `backend/accounts/tests_proxy.py` : garanties métier, permissions et proxy.
- `backend/locale/fr/LC_MESSAGES/django.po`, `backend/locale/fr/LC_MESSAGES/django.mo`.
- `backend/locale/ar/LC_MESSAGES/django.po`, `backend/locale/ar/LC_MESSAGES/django.mo`.
- `backend/locale/en/LC_MESSAGES/django.po`, `backend/locale/en/LC_MESSAGES/django.mo`.
- `README.md`, `frontend/README.md`, `docs/api.md`, `docs/phase-6-interface.md` : documentation.

## Tests exécutés et résultats

```bash
# Racine : PostgreSQL/PostGIS privé temporaire
.venv/bin/python scripts/test_postgres.py test mills.tests_workspace --noinput -v 1
.venv/bin/python scripts/test_postgres.py test --noinput -v 1
.venv/bin/python backend/manage.py makemigrations --check --dry-run

# Depuis frontend
npm test
npm run build
```

**192 tests backend réussis**, **35 tests frontend réussis**, TypeScript et build
Vite réussis. Aucune migration supplémentaire n'est nécessaire. Les dix nouveaux
tests backend vérifient droits locaux, actions selon statut, demandes échues,
superutilisateur, chevauchement de minuit, calendrier, bornes, incidents et
confidentialité. Les treize nouveaux tests DOM couvrent notamment gestion de
ligne, panne autorisée, fermeture refusée puis corrigée, révocation, langues,
confirmation, quantité réelle, agenda, administration et choix d'un créneau.

Le test HTTP réel Vite → Django → PostgreSQL/PostGIS reste exécuté ; il vérifie
aussi que `/admin/login/` rejoint Django. Ses serveurs et sa base temporaires
sont arrêtés/nettoyés à la fin. Aucune donnée de démonstration n'a été ajoutée à
la base locale pendant cette phase.

Les tests DOM ne constituent pas une inspection visuelle dans un navigateur.
Le rendu final sur téléphone, les interactions tactiles et la lisibilité visuelle
doivent encore être examinés dans une démonstration navigateur. La recherche de
créneaux reste synchrone ; son coût sur un grand catalogue n'a pas été mesuré.

## Résultat et prochaine étape

Les espaces métier sont reliés aux services réels. Propriétaire et agents peuvent
gérer les ressources autorisées et suivre les opérations, l'agriculteur dispose
du planning et de créneaux vérifiés, et l'administrateur supervise les données
de son périmètre global.

Prochaine étape : phase 7, préparation de la prédiction de durée avec maintien
de la formule déterministe lorsque l'historique réel est insuffisant.
