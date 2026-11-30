# PHASE 0 — Audit du projet existant

Audit réalisé le 15 octobre 2026, avant les modifications de la phase 1.

## Objectif

Établir ce qui existe réellement et vérifier le service de réservation sans
recréer les applications ni modifier les données métier existantes.

## Analyse de l'existant

| Élément | Constat avant modification |
| --- | --- |
| Python | 3.12.3, environnement `.venv` à la racine |
| Django / DRF | 5.2.18 / 3.18.3, importables |
| PostgreSQL | 16.15, connexion vérifiée avec les paramètres locaux |
| Applications | `accounts`, `mills`, `bookings`, modèles décrits dans le cahier des charges présents |
| Migrations | Toutes appliquées ; aucun écart entre modèles et migrations |
| Contraintes | `booking_quantity_positive`, `booking_start_before_end`, `booking_line_no_overlap` présentes dans PostgreSQL |
| Extension | `btree_gist` installée, version 1.7 |
| PostGIS | Ni installé dans la base, ni disponible parmi ses extensions ; bibliothèques GDAL/GEOS/PROJ non détectées par `ldconfig` |
| Calcul de durée | Formule avec tampon et arrondi au quart d'heure supérieur |
| Création | Vérifie rôle, quantité, dates, horaires, fermeture, panne et conflit ; transaction et historique déjà présents |
| Cycle de vie | Pas de services de transition ; `expire_le` jamais renseigné à la création |
| Tests | Trois fichiers générés par Django, sans tests métier |
| API | DRF installé, mais aucune API métier, aucun serializer ni permission spécifique ; seule route : `/admin/` |
| Administration | Utilisateur personnalisé enregistré ; huileries et réservations non enregistrées |
| Frontend | Aucun frontend, aucun `package.json` |
| i18n | Langue `en-us`, pas de `LocaleMiddleware`, pas de catalogues applicatifs |
| Configuration | `.env` présent et ignoré ; clé Django codée dans les réglages, `DEBUG=True` |
| Git | `.gitignore` présent ; `.git` vide dans l'espace accessible, `git status` échoue. Impossible de vérifier les commits ou les fichiers suivis |
| Documentation | Aucun README, fichier de dépendances ou exemple d'environnement |

Des bibliothèques supplémentaires sont déjà installées : `django-filter`,
`django-cors-headers`, `drf-spectacular`, notamment. Elles ne sont pas encore
configurées dans l'application. Leur installation ne prouve pas l'existence
des fonctionnalités correspondantes.

## Vérifications exécutées

Depuis `backend`, avec `../.venv/bin/python` :

- `manage.py check` : aucune erreur.
- `manage.py showmigrations` : toutes les migrations cochées.
- `manage.py makemigrations --check --dry-run` : aucun changement détecté.
- Requêtes de lecture sur `pg_constraint`, `pg_extension`,
  `pg_available_extensions`, `pg_roles` : contraintes et extensions vérifiées.
- `.venv/bin/python -m pip list` depuis la racine : versions inspectées.
- `git status --short` : dépôt inaccessible dans cet espace.

Le bac à sable ne permet pas directement la connexion PostgreSQL ; elle a été
vérifiée avec l'autorisation d'accès local. Aucun contenu de `.env` n'a été
affiché. Le rôle applicatif ne possède pas `CREATEDB` : les tests utiliseront
donc une instance temporaire distincte, sans élargir ses privilèges.

## Diagnostic avant modification

Le socle des modèles et la protection PostgreSQL existent. Les priorités sont :
tester le service actuel, renforcer les validations, implémenter les transitions,
libérer réellement les demandes expirées et introduire les traductions dès
ces changements. Les fonctions géographiques, recommandations, API et interface
restent à développer.

## Explication

Une vérification Python donne une erreur compréhensible à l'agriculteur.
La contrainte d'exclusion PostgreSQL garantit également l'absence de chevauchement
si deux requêtes arrivent ensemble ou si une écriture contourne le service.
Les intervalles sont de la forme `[début, fin[` : une réservation peut commencer
exactement à la fin de la précédente.

Les migrations décrivent les évolutions du schéma. Elles ne doivent pas être
supprimées pour repartir de zéro : les prochaines évolutions seront additives.

## Résultat et suite

Audit terminé. Aucun fichier métier modifié pendant l'audit.
La phase 1 est décrite dans [phase-1-reservations.md](phase-1-reservations.md).
L'installation système PostGIS nécessitera une autorisation avant la phase 3.
