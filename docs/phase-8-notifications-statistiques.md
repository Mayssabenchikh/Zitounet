# PHASE 8 — Notifications internes et statistiques

## Objectif

Informer les utilisateurs des décisions et incidents de réservation et compléter
les tableaux de bord avec des indicateurs calculés à partir des enregistrements
autorisés. Les données fictives doivent rester identifiables et exclues par défaut.

## Analyse de l'existant

Les phases précédentes proposaient les notifications de replanification nécessaire
et d'incident pendant une trituration, leur consultation privée et leur lecture
idempotente. Le tableau de bord montrait quelques compteurs globaux, mais aucune
comparaison de durée, période sélectionnable ou occupation calculée.

La base locale contient un scénario de démonstration déjà documenté : une
réservation, une huilerie et aucune opération terminée. Les résultats de simulation
ML sont conservés dans des rapports distincts, jamais dans des opérations métier.
Aucun hôte SMTP explicite ni identifiant SMTP n'est configuré. Les emails ne sont
donc pas ajoutés dans cette phase ; aucun envoi externe n'a été effectué.

## Explication

Une notification interne est un enregistrement appartenant à un destinataire.
Elle est créée dans la même transaction que la décision métier : si la transaction
échoue, la décision et sa notification sont annulées ensemble. Une clé d'événement
et un index unique empêchent de dupliquer le même message au même destinataire.
Le code est stable ; son message est traduit au moment de la lecture.

Le taux d'occupation est ici **planifié**, à partir des réservations et des horaires
enregistrés. Ce n'est pas une mesure de présence physique des machines. Il utilise
les lignes et huileries actuellement actives ainsi que les plages actuellement
actives conservées en base ; il ne reconstitue pas leurs anciens états d'activation.

Exemple issu des tests isolés : une ligne ouvre 600 minutes. Une fermeture de
30 à 60 minutes et une panne de 45 à 90 minutes retirent ensemble 60 minutes,
car leur chevauchement ne compte qu'une fois. Il reste 540 minutes disponibles.
Une réservation de 105 minutes au début de cette plage occupe 45 minutes de
ces périodes disponibles : `45 / 540 × 100 = 8,33 %`.

## Implémentation

### Événements et destinataires

| Code | Déclencheur | Destinataires |
| --- | --- | --- |
| `confirmation` | Confirmation réussie | Agriculteur |
| `refus` | Refus avec motif | Agriculteur |
| `annulation` | Annulation réussie | Agriculteur et propriétaire de l'huilerie |
| `replanifiee` | Nouveau créneau demandé, toujours en attente de confirmation | Agriculteur et propriétaire de l'huilerie cible |
| `replanification` | Fermeture ou autre changement exigeant une replanification | Agriculteur |
| `panne` | Panne faisant passer la réservation à replanifier | Agriculteur |
| `incident_en_cours` | Incident pendant une opération commencée | Agriculteur et propriétaire |
| `alternative` | Recherche privée réussie d'une autre huilerie | Agriculteur |

Les destinataires identiques sont dédupliqués. Les notifications de transition
utilisent l'identifiant d'historique comme clé. Un incident en cours utilise son
identifiant, sa fin enregistrée et la réservation : une répétition de la même
notification ne crée pas de doublon ; une prolongation peut créer une nouvelle
notification. Les anciens messages conservent leur clé vide et restent lisibles.
Les notifications d'expiration, de démarrage et de fin ne sont pas ajoutées.

Le GET des notifications reste limité au destinataire, y compris pour un
administrateur. Les confirmations et les autres messages sont visibles dans
`/tableau-de-bord` et peuvent être marqués lus après succès du serveur.

### Proposer une autre huilerie

Depuis une réservation `a_replanifier`, son agriculteur ou un gestionnaire
autorisé peut demander une alternative en indiquant un début futur, un rayon
et un décalage maximal. Un simple agent de consultation ne dispose pas de ce droit.
La recherche utilise la quantité de la réservation et la position de l'huilerie
initiale. Elle ne collecte pas de nouvelle position de l'utilisateur.

Le moteur PostGIS et le planning des phases précédentes choisissent la première
autre huilerie compatible. Les huileries explicitement fictives sont exclues
pour une réservation non fictive. Si aucune position ou aucun résultat n'est
disponible, une erreur explicite est renvoyée sans notification de succès.

La proposition conserve huilerie, ligne, quantité, début, fin, durée et instant
de vérification. La recherche libère les verrous des cibles avant le verrouillage
de l'huilerie source et de sa réservation. Le statut, la révision, l'activité du
compte et les permissions sont revérifiés avant l'enregistrement. Une réservation
modifiée ou un propriétaire ayant perdu ses droits ne peut pas publier une
proposition sur la base de son ancien accès.

Une demande répétée avec la même proposition et la même révision retourne la
notification existante. Il n'y a ni réservation, ni déplacement automatique de
la réservation source. Le lien ouvre la fiche publique actuelle et préremplit
quantité et horaire tunisien. La disponibilité doit être vérifiée de nouveau
avant toute nouvelle demande. Si l'huilerie n'est plus publique, l'erreur est
affichée. L'utilisateur conserve le contrôle de ses demandes et annulations.

### Périodes et indicateurs

`GET /api/indicateurs/` utilise par défaut le mois civil courant en heure de
Tunisie. Une période explicite doit fournir ses deux bornes avec fuseau, être
positive et ne pas dépasser 366 jours. La borne de fin est exclue.

L'interface propose des dates de début et de fin inclusives, converties en bornes
API à minuit tunisien. Ainsi, du 15 au 16 janvier inclus correspond à l'intervalle
`[14 janvier 23:00 UTC, 16 janvier 23:00 UTC)`.

| Indicateur | Définition |
| --- | --- |
| Réservations et états | Réservations dont le créneau prévu chevauche la période ; statut actuellement stocké, pas date de décision |
| Huileries actives accessibles | Huileries actuellement actives du périmètre de gestion autorisé |
| Opérations terminées et quantité | Réservation terminée, quantité réelle positive et fin réelle dans la période, déjà passée à l'instant de lecture |
| Moyennes prévues et réelles | Durées complètes des mêmes opérations terminées dans la période ; la durée prévue vient du créneau enregistré, pas de la capacité actuelle |
| Minutes disponibles | Union des plages ouvertes, moins union des fermetures et indisponibilités, tronquée à la période et additionnée par ligne active |
| Minutes réservées | Union des réservations bloquantes, intersectée avec les périodes disponibles ; les demandes dont l'échéance est dépassée sont exclues |
| Occupation | Minutes réservées / minutes disponibles × 100 ; `null` si aucune minute disponible |
| Nombre de pannes | Pannes non annulées dont l'intervalle effectif chevauche la période |
| Minutes pour panne | Union des intervalles de panne par ligne, tronquée à la période et à une résolution si connue ; les chevauchements ne sont pas additionnés deux fois |

Les durées et quantités d'une opération traversant une borne ne sont pas
réparties artificiellement : l'opération entière appartient au groupe de sa fin
réelle. Sans opération terminée, les moyennes sont `null`, jamais un zéro inventé.
Les intervalles futurs de panne restent des indisponibilités prévues ; le champ
`en_cours` compte celles qui couvrent aussi l'instant présent dans la sélection.

L'occupation et les pannes détaillées sont limitées aux huileries gérées ou
exploitées selon les habilitations actives. Un agriculteur voit ses réservations
et opérations, mais n'obtient pas l'occupation globale ou les pannes privées
d'autres huileries. L'administrateur dispose du périmètre global. Le filtre
`huilerie_id` réduit ces périmètres, sans jamais les élargir.

Les GET ne modifient aucun statut et n'expirent pas de demande. Il faut toujours
planifier `expirer_reservations` pour actualiser les statuts stockés ; le calcul
d'occupation retire néanmoins les demandes échues à la lecture.

### Données fictives et données non vérifiées

L'origine des huileries rejoint celle des réservations et opérations. Les
créations habituelles restent `non_verifiee` ; ce statut ne signifie pas qu'une
provenance a été certifiée. Une réservation créée sur une huilerie fictive devient
fictive, de même qu'une réservation replanifiée vers une telle huilerie.
L'apprentissage réel et la qualification ML respectent également cette origine.

Les compteurs globaux de `/api/statistiques/` excluent toujours les réservations
et huileries connues comme fictives ainsi que les opérations fictives. Les
indicateurs de période les excluent par défaut. Une case explicite permet de
les inclure dans la période, avec un libellé « Démonstration ». Les quantités
et réservations non vérifiées sont signalées séparément dans les deux réponses.

Le scénario local déjà créé pour le 17 octobre 2026 a été identifié par la
commande idempotente `seed_demo`, avec contrôle transactionnel qu'aucune nouvelle
ligne métier ne serait créée. Son huilerie et sa réservation ont été marquées
fictives. Aucune quantité, date, historique, opération ou position n'a été inventée
ou remplacée. Son ancien contexte d'estimation reste vide.

### API et interface

- `GET /api/statistiques/` : compteurs globaux compatibles avec les filtres de
  réservation précédents, augmentés de la provenance et exclus des données fictives.
- `GET /api/indicateurs/` : `debut`, `fin`, `huilerie_id`, `inclure_fictives` facultatifs.
- `POST /api/reservations/<id>/alternatives/` : `debut_prevu`, `rayon_km` et
  `attente_max_minutes` ; session, périmètre et CSRF obligatoires.
- `GET /api/notifications/` et `POST /api/notifications/<id>/lire/` : consultation
  privée et lecture idempotente ; les propositions sont dans `proposition`.

Le contrat OpenAPI est en version `0.8.0`. Le domaine React `insights` et les
messages Django existent en français, arabe RTL et anglais. Les dates saisies
sont conservées lors du changement de langue ; les requêtes privées restent
isolées par utilisateur. Les vues gèrent chargement, absence de mesure, erreur
et refus serveur. Aucun graphique ou compteur n'est alimenté par des résultats
de simulation ML.

## Fichiers concernés

| Fichiers | Fonction |
| --- | --- |
| `backend/bookings/notifications.py`, `models.py`, `services.py` | Événements transactionnels, destinataires et déduplication |
| `backend/bookings/alternatives.py`, `statistics.py` | Proposition contrôlée et calcul des indicateurs |
| `backend/bookings/api.py`, `serializers.py`, `urls.py`, `backend/core/schema.py` | API privée, validation et contrat OpenAPI |
| `backend/core/choices.py`, `backend/mills/models.py`, `recommendations.py`, `backend/bookings/management/commands/seed_demo.py` | Provenance commune et séparation des démonstrations |
| `backend/predictions/dataset.py`, `services.py` | Exclusion d'une huilerie fictive de l'apprentissage réel |
| `backend/mills/migrations/0005_huilerie_origine_donnees.py` | Origine ajoutée aux huileries |
| `backend/bookings/migrations/0006_notificationreservation_cle_evenement_and_more.py` | Événements, proposition et index unique partiel |
| `frontend/src/Indicators.tsx`, `AlternativeRequest.tsx`, `Dashboard.tsx`, `BookingsWorkspace.tsx`, `App.tsx` | Indicateurs, notifications et ouverture d'une proposition |
| `frontend/src/api.ts`, `workspaceApi.ts`, `types.ts`, `i18n.ts`, `locales/*/insights.json`, `backend/locale/*` | Contrats, requêtes et traductions |
| `backend/bookings/tests_reporting.py`, `tests_api.py`, `backend/mills/tests.py`, `frontend/src/Workspace.test.tsx`, `i18n.test.ts` | Tests des calculs, événements et parcours |

## Tests et vérifications

```bash
.venv/bin/python scripts/compile_translations.py
.venv/bin/python scripts/test_postgres.py test --noinput -v 1
# Depuis frontend :
npm test
npm run build
```

**238 tests backend passent**, dont 23 nouveaux tests de notifications, intervalles,
indicateurs et alternatives. Ils couvrent notamment rollback, événements répétés,
chevauchements, résolutions, demandes échues, bornes de période, données futures,
provenance fictive, périmètres, CSRF et révocation des droits pendant une recherche.
Les anciens tests ont été adaptés aux notifications de confirmation désormais
présentes, en conservant leurs vérifications de panne et de transaction.

**44 tests frontend passent**, avec TypeScript et build Vite réussis. Les nouveaux
parcours couvrent période tunisienne, inclusion explicite des démonstrations,
moyennes absentes, conservation de saisie en arabe/anglais, lecture d'une
notification et ouverture d'une proposition sans réservation automatique.

Le test HTTP Vite → Django → PostgreSQL/PostGIS reste inclus et passe.
Les catalogues couvrent **127 messages backend** et **354 clés frontend par langue**.
Les migrations additives sont appliquées, `check`, `makemigrations --check --dry-run`
et `migrate --check` passent. La contrainte `booking_line_no_overlap` est conservée.
Une vérification API en lecture seule sur la base locale confirme HTTP 200,
zéro réservation hors démonstration, une réservation avec inclusion explicite,
aucune moyenne réelle et aucun changement des compteurs de lignes métier.
L'index de déduplication des notifications est également présent dans PostgreSQL.
Aucune inspection visuelle complète dans un navigateur n'a été réalisée.

## Résultat

Les notifications internes des événements demandés et les tableaux de bord sont
opérationnels. La base locale conserve sa réservation de démonstration et zéro
opération. Les vues par défaut excluent cette démonstration et ne présentent pas
de quantité traitée ni de durée réelle inventée. Les rapports de simulation ML
restent séparés et la formule de durée demeure active.

## Prochaine étape

Phase 9 : audit de qualité et tests des parcours critiques restants. L'ajout des
emails dépendra d'une configuration SMTP disponible et vérifiée ; aucune
délivrabilité externe n'est annoncée ici.
