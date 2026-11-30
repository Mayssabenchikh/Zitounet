# PHASE 1 — Moteur de réservation et premières traductions

## Objectif et analyse

Partir du service existant, vérifier son comportement sur un véritable PostgreSQL,
puis compléter le cycle de réservation. Les 15 premiers tests ont réussi avant
la réécriture du service, y compris la concurrence entre deux agriculteurs.
Voir [l'audit initial](audit-phase-0.md).

## Explication des choix

Un **service métier** applique les mêmes règles quel que soit son appelant :
commande Django, future API ou test. Les vues ne devront pas modifier directement
le statut d'une réservation.

Une **transaction** enregistre ensemble réservation, opération et historique.
Si l'historique ne peut pas être écrit, les autres écritures sont annulées.
C'est le comportement de [`transaction.atomic`](https://docs.djangoproject.com/en/5.2/topics/db/transactions/).

Un **verrou** fait patienter une requête concurrente. L'ordre commun est :
huileries triées par identifiant, lignes triées, puis réservations. Ce choix
privilégie la simplicité pour ce projet : les écritures d'une même huilerie
peuvent attendre même lorsqu'elles concernent deux lignes différentes.
La contrainte d'exclusion reste une protection supplémentaire indépendante.

Exemple : deux agriculteurs demandent 1 500 kg à 08 h sur une ligne de 1 000 kg/h.
Le service calcule 90 + 15 = 105 minutes. Une seule demande est enregistrée ;
l'autre reçoit une erreur de conflit. À 09 h 45, un nouveau créneau adjacent
est autorisé si les horaires et indisponibilités le permettent.

## Implémentation

- Compte actif et rôle relus dans la base, sans faire confiance à une copie ancienne.
- Quantité positive, finie, au plus deux décimales et dans les limites du champ.
- Validation des types de dates, fuseaux horaires et identifiants.
- Vérification de l'huilerie, ligne, plage couvrante, fermetures et pannes.
- Historique atomique des statuts, dates et lignes avant/après.
- Gestion spécifique de `booking_line_no_overlap` ; les autres erreurs SQL ne
  sont plus masquées sous un faux message de conflit.
- Contraintes d'origine conservées ; nouvelle contrainte sur les dates réelles.
- Commande de données fictives reproductibles, sans mot de passe partagé.

### Services publics

Tous les arguments sont nommés. `reservation_id` et `ligne_id` sont des
identifiants ; `auteur` et `agriculteur` sont des objets utilisateurs Django.

| Fonction dans `bookings.services` | Arguments particuliers |
| --- | --- |
| `calculer_duree_trituration` | Quantité, capacité, tampon ; renvoie des minutes |
| `creer_reservation` | `agriculteur`, `ligne_id`, `quantite_kg`, `debut_prevu` |
| `confirmer_reservation` | `reservation_id`, `auteur` |
| `refuser_reservation` | `reservation_id`, `auteur`, `motif` obligatoire |
| `annuler_reservation` | `reservation_id`, `auteur`, `motif` facultatif |
| `signaler_replanification` | `reservation_id`, `auteur`, `motif` obligatoire |
| `replanifier_reservation` | `reservation_id`, `auteur`, `debut_prevu`, `ligne_id` et `motif` facultatifs |
| `demarrer_trituration` | `reservation_id`, `auteur` |
| `terminer_trituration` | `reservation_id`, `auteur`, `quantite_reelle_kg`, `observation` facultative |
| `expirer_reservations` | Aucun argument ; renvoie le nombre de demandes expirées |

### Transitions et permissions

| Action | États de départ | État obtenu | Autorisation |
| --- | --- | --- | --- |
| Confirmer | En attente | Confirmée | Propriétaire, gestionnaire local ou administrateur |
| Refuser | En attente, confirmée, à replanifier | Refusée | Même autorisation |
| Annuler | En attente, confirmée, à replanifier | Annulée | Agriculteur concerné ou gestionnaire autorisé |
| Signaler une replanification | En attente, confirmée | À replanifier | Gestionnaire autorisé |
| Replanifier | En attente, confirmée, à replanifier | En attente | Agriculteur concerné ou gestionnaire autorisé sur les deux huileries |
| Démarrer | Confirmée | En cours | Agent membre, propriétaire, gestionnaire ou administrateur |
| Terminer | En cours | Terminée | Même autorisation |
| Expirer | En attente et échéance dépassée | Expirée | Système |

Le rôle global `agent` seul ne donne aucun accès à une huilerie : l'appartenance
locale est requise. `is_staff` seul ne donne pas les droits métier administrateur.
Un administrateur métier a le rôle `admin`, ou est superutilisateur actif.

Une replanification requiert une nouvelle confirmation et un nouveau délai.
Une confirmation recalcule la durée avec la capacité actuelle de la ligne et
conserve l'ancienne fin dans l'historique. Les heures réelles sont enregistrées
avec l'heure du serveur ; aucune date de fin antérieure au début n'est acceptée.
Une opération encore en cours empêche le démarrage de la suivante sur la même ligne.

### Expiration effective

`BOOKING_HOLD_MINUTES=30` est la valeur par défaut, configurable de 1 minute à
7 jours. L'échéance ne dépasse jamais le début du créneau. Les anciennes demandes
sans échéance utilisent `created_at + délai`, limité aussi par leur début.

Avant une nouvelle réservation, les demandes échues de cette ligne passent à
`expiree`, avec historique, puis le conflit est recalculé. Une confirmation
tardive enregistre aussi l'expiration avant de retourner une erreur.

Pour actualiser les statuts même sans nouvelle demande, lancer régulièrement :

```bash
cd /home/mayssa/ZitouNet/backend
../.venv/bin/python manage.py expirer_reservations
```

Exemple de tâche cron, chaque minute, à installer lors de la configuration
du lancement permanent :

```cron
* * * * * cd /home/mayssa/ZitouNet/backend && /home/mayssa/ZitouNet/.venv/bin/python manage.py expirer_reservations
```

Aucune tâche système n'a été installée automatiquement. La commande est
idempotente : la relancer ne crée pas un deuxième historique d'expiration.

### Internationalisation dès cette phase

Français par défaut, arabe et anglais disponibles ; `Africa/Tunis` et `USE_TZ`
conservés. `LocaleMiddleware` traite `Accept-Language`. Les messages métier et
libellés de rôles/statuts utilisent [`gettext` / `gettext_lazy`](https://docs.djangoproject.com/en/5.2/topics/i18n/translation/).
Les codes tels que `slot_conflict`, les noms de champs et valeurs `confirmee`
restent identiques dans toutes les langues.

Les catalogues contiennent 55 messages applicatifs en français, arabe et anglais,
avec leurs fichiers `.po` éditables et `.mo` compilés. Les textes libres saisis
par un utilisateur restent tels quels. Les motifs système de l'historique sont
traduits au moment de l'écriture, dans la langue active ; leur retraduction
dynamique et les notifications structurées seront traitées avec leur API.

GNU gettext n'étant pas installé, `scripts/compile_translations.py` compile les
messages singuliers actuels avec Python, sans nouvelle dépendance système.
Il refuse les traductions manquantes, les doublons et les entrées non relues.
Pour de futurs pluriels ou contextes, utiliser GNU gettext avec les commandes
Django `makemessages` / `compilemessages`, après installation autorisée.

Le choix de langue HTTP et le RTL/LTR ont été testés sur la page d'administration
Django. Il n'y a pas encore d'API métier ni de frontend React : leur traduction,
persistance de langue et rendu arabe/Leaflet ne sont donc pas encore vérifiés.

## Fichiers créés ou modifiés

- `backend/bookings/services.py` : règles, transactions, permissions, transitions.
- `backend/bookings/models.py` : lignes dans l'historique et contrainte d'opération.
- `backend/bookings/migrations/0003_history_lines_and_operation_dates.py` : ajout
  de deux relations facultatives et d'une contrainte ; anciennes migrations intactes.
- `backend/bookings/tests.py` : création, validations, concurrence, transitions,
  historique, opérations, expiration, commandes et i18n.
- `backend/bookings/management/__init__.py`, `commands/__init__.py`,
  `commands/seed_demo.py`, `commands/expirer_reservations.py` : commandes Django.
- `backend/accounts/models.py`, `backend/mills/models.py` : libellés traduisibles.
- `backend/config/settings.py` : langues, middleware, délai et configuration par environnement.
- `backend/locale/{fr,ar,en}/LC_MESSAGES/django.po` et `.mo` : traductions.
- `backend/.env` : clé existante déplacée localement, sans changer sa valeur.
- `backend/.env.example`, `backend/requirements.txt`, `.gitignore` : configuration reproductible.
- `scripts/test_postgres.py`, `scripts/compile_translations.py` : outils autonomes.
- `README.md`, `docs/audit-phase-0.md`, ce document : documentation.

Les champs d'historique ajoutés restent nuls sur les anciennes entrées : on ne
reconstruit pas un passé que les données ne permettent pas de prouver.

## Tests et résultats

Depuis la racine :

```bash
.venv/bin/python scripts/compile_translations.py
.venv/bin/python scripts/test_postgres.py test --noinput -v 1
```

Le lanceur crée un cluster PostgreSQL 16 dans un répertoire temporaire privé,
accessible uniquement par socket Unix, applique les migrations, exécute les
tests, arrête le serveur et supprime uniquement son répertoire temporaire.
Il ne se connecte pas au PostgreSQL du `.env` et n'exige pas `CREATEDB` pour
le rôle applicatif. Les binaires PostgreSQL et `btree_gist` doivent être présents.

La vérification finale et son nombre de tests sont consignés dans le README.
`manage.py check`, `makemigrations --check --dry-run` et `pip check` sont également
exécutés. La migration locale n'est appliquée qu'après vérification qu'aucune
opération existante ne viole la nouvelle contrainte.

La dernière suite complète compte **60 tests réussis**. Un test d'écritures
directes concurrentes a aussi révélé un interblocage possible pendant la
vérification GiST : PostgreSQL annule alors une transaction. Le test relance
entièrement cette transaction, qui constate ensuite le chevauchement. Les appels
du service prennent les verrous dans un ordre commun. Cette distinction explique
pourquoi une contrainte ne remplace pas les verrous métier ; voir les
[interblocages dans PostgreSQL 16](https://www.postgresql.org/docs/16/explicit-locking.html#LOCKING-DEADLOCKS).

La commande de démonstration est testée deux fois dans la base isolée : une seule
huilerie, ligne, plage, réservation et entrée initiale d'historique sont créées.
Les données sont clairement marquées `[DÉMO]` et les comptes n'ont pas de mot
de passe utilisable. Aucun scénario de démonstration n'est injecté dans la base
existante pendant les tests.

## Résultat et limites

Le moteur métier est utilisable depuis Python et les commandes Django.
Les tests utilisent des données fictives sur un véritable PostgreSQL ; ils ne
constituent pas une validation métier avec un exploitant réel.

Les services de modification des horaires, des lignes et de déclaration des pannes
restent à développer en phase 2. Ils devront prendre les mêmes verrous. Les
écritures directes par ORM/SQL doivent être réservées à la maintenance et aux tests :
la contrainte PostgreSQL protège les chevauchements, mais ne remplace pas les
permissions ni l'historique du service.

Les notifications, la réorganisation automatique après dépassement de durée,
la carte, les recommandations, l'API, l'interface et l'IA ne sont pas implémentées
dans cette phase. Une tâche périodique d'expiration reste à configurer pour
un fonctionnement permanent.

## Ce que cette phase permet d'apprendre et suite

Les modèles définissent les données ; les migrations font évoluer leur schéma ;
les services appliquent les règles ; les transactions garantissent les écritures
groupées ; les verrous et contraintes protègent la concurrence. Les traductions
changent les textes affichés sans modifier les valeurs métier enregistrées.

Prochaine étape : phase 2, services de gestion des huileries, horaires et pannes,
avec détection explicite des réservations affectées et notifications à raccorder.
Puis phase 3 prioritaire : installation PostGIS autorisée et recherche géographique.
