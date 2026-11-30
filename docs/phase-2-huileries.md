# PHASE 2 — Gestion des huileries, horaires et pannes

## Objectif

Permettre aux propriétaires et membres autorisés de gérer les huileries sans
contourner les règles de réservation. Une panne doit bloquer les nouveaux
créneaux concernés et rendre explicite le traitement des réservations affectées.

## Analyse de l'existant

Au début de cette phase, les modèles d'huilerie, membre, ligne, plage d'ouverture
et indisponibilité existaient. Le fichier `mills/tests.py` était vide et aucun
service de gestion n'existait. Les réservations avaient déjà leurs transitions,
verrous et historique, validés par 60 tests PostgreSQL.

Les indisponibilités ne distinguaient pas panne, maintenance, annulation et
réparation. Il n'existait ni permission explicite de signalement, ni notification
interne. Aucun endpoint métier ou frontend n'était présent.

## Explication

L'activation administrative d'une ligne et sa disponibilité à une date donnée
sont deux informations différentes. Une ligne peut être active et avoir une
maintenance de 10 h à 12 h demain : ses créneaux de l'après-midi restent possibles.

Les réservations et les modifications d'horaires ou pannes verrouillent les
mêmes lignes, après leur huilerie. Ainsi, lorsqu'une panne et une réservation
arrivent ensemble, soit la panne est enregistrée en premier et la réservation
échoue, soit la réservation est enregistrée puis immédiatement marquée pour
replanification. Une réservation bloquante ne reste pas ignorée par la panne.

L'incident, les changements de réservation, leur historique et leurs notifications
sont enregistrés dans une seule transaction. Un échec de notification annule
l'ensemble de ces écritures. Il s'agit de notifications internes en base ;
aucun email ni message à un service extérieur n'est envoyé.

## Implémentation et règles

### Huileries et membres

- Un propriétaire actif crée une huilerie pour lui-même, en statut `brouillon`.
- Un administrateur actif peut la créer pour un propriétaire actif désigné.
- Le propriétaire, un gestionnaire local actif ou l'administrateur modifient
  les coordonnées textuelles et le statut de l'huilerie.
- Seuls le propriétaire et l'administrateur attribuent/révoquent les habilitations
  et transfèrent la propriété à un autre compte propriétaire actif.
- Les habilitations locales concernent les comptes agents ou propriétaires.
  Le propriétaire principal n'est pas ajouté comme membre redondant.
- Une révocation désactive l'adhésion sans supprimer sa ligne en base. Une
  réhabilitation réutilise cette même ligne. Les membres existants restent actifs
  après migration.
- Un agent doit être membre actif avec `peut_signaler_panne=True` pour signaler
  une panne. Cette capacité est désactivée par défaut. Elle ne permet pas de
  planifier une maintenance ou de déclarer une réparation.
- Un transfert conserve les autres membres. L'ancien propriétaire perd ses
  droits de propriétaire ; l'adhésion éventuelle du nouveau propriétaire est
  désactivée pour éviter une habilitation redondante.

Ces droits sont contrôlés par les services même lorsqu'ils sont appelés sans API.
`is_staff` seul ne donne aucun droit de gestion métier.

### Lignes et horaires

- Capacités entières strictement positives, tampon entier positif ou nul.
- Modification du nom, capacité, tampon et activation d'une ligne.
- Une modification effective de capacité/tampon place les réservations futures
  en attente ou confirmées à replanifier, sans modifier silencieusement leurs dates.
  Le nouveau calcul intervient lors de la replanification.
- Une désactivation de ligne ou d'huilerie signale aussi ses réservations affectées.
- Création et modification de plages datées d'ouverture et de fermeture.
  Une fermeture explicite requiert un motif et l'emporte sur une ouverture.
- Une plage retirée est désactivée et conservée. Une autre plage active couvrant
  entièrement une réservation peut préserver sa validité.
- Les bornes restent `[début, fin[` : une fermeture commençant exactement à
  la fin d'une réservation ne la touche pas.

Les services valident les champs modifiables, textes, tailles, entiers, booléens,
dates avec fuseau et périodes. Un propriétaire ne peut pas être changé en passant
un champ supplémentaire au service de modification générale.

### Pannes, maintenances et réparation

Une indisponibilité porte une nature stable : `panne`, `maintenance` ou `autre`.
Les anciennes données migrent vers `autre`, sans inventer leur nature passée.
Le déclarant, l'auteur de clôture et le motif de résolution sont conservés.

La période doit avoir une fin future au moment de sa déclaration ; son début
peut être passé pour signaler une panne déjà survenue. La fin estimée est
obligatoire dans le modèle actuel ; les pannes de durée inconnue ne sont pas
encore représentées par une période illimitée.

Une indisponibilité future peut être annulée avec motif. Une panne commencée
doit être résolue : son intervalle déclaré est conservé et `resolue_le` indique
la réparation réelle. Les recherches utilisent la plus petite de ces deux fins.
Une réparation anticipée libère donc les créneaux futurs tout en préservant
le blocage historique avant réparation. Une nouvelle contrainte PostgreSQL
interdit une résolution antérieure ou égale au début.

La fin estimée peut être prolongée ; les réservations nouvellement concernées
sont alors traitées. Une ligne administrativement désactivée reste désactivée
après réparation. Sa réactivation est refusée tant qu'une indisponibilité couvre
l'instant présent.

### Réservations affectées et notifications

| Situation | Traitement |
| --- | --- |
| Demande provisoire déjà expirée | Expiration avec historique, sans notification de replanification |
| Demande en attente ou réservation confirmée affectée | Passage à `a_replanifier`, échéance retirée, historique et notification à l'agriculteur |
| Trituration en cours affectée | Statut et opération conservés ; notification à l'agriculteur et au propriétaire |
| Autre ligne ou créneau sans chevauchement | Réservation conservée |
| Réparation, annulation d'incident ou réouverture | Disponibilité recalculée ; anciennes réservations non reconfirmées automatiquement |

Un incident en cours détecte aussi une trituration dépassant son heure de fin
prévue. Le service ne fabrique ni heure de fin réelle ni nouvelle affectation.
Le propriétaire doit organiser la suite et les personnes autorisées enregistrent
les opérations réelles.

Le processus de replanification est explicite : consulter l'événement, rechercher
un créneau, appeler `replanifier_reservation`, puis confirmer la nouvelle demande.
La recherche automatique d'une autre huilerie appartient à la phase 4.

`NotificationReservation` conserve un code technique, une réservation, un
destinataire, un éventuel incident et le motif. Son message est traduit à la
lecture, dans la langue active. Les textes libres du motif ne sont pas traduits.
La liste est limitée au destinataire et le marquage lu est idempotent : consulter
ou marquer la notification d'un autre utilisateur ne donne aucun accès à son contenu.

### Disponibilité réelle

`verifier_disponibilite_ligne` réutilise le moteur de réservation : même calcul
de durée, mêmes ouvertures, fermetures, incidents et réservations bloquantes.
Les demandes expirées de cette ligne sont libérées. Le résultat contient
`disponible`, `code`, `message`, `debut_prevu`, `fin_prevue`. Une erreur de saisie
reste une `ValidationError`, une indisponibilité métier est un résultat négatif.

Cette vérification n'effectue aucune réservation. Une autre personne peut prendre
le créneau ensuite : seul `creer_reservation` confirme l'enregistrement en base.

## Services publics

Dans `mills.services`, tous les arguments sont nommés :

| Service | Arguments principaux |
| --- | --- |
| `creer_huilerie` | `auteur`, `nom`, `adresse`, `gouvernorat`, `telephone`, `proprietaire_id` facultatif |
| `modifier_huilerie` | `auteur`, `huilerie_id`, champs autorisés |
| `transferer_huilerie` | `auteur`, `huilerie_id`, `proprietaire_id` |
| `habiliter_membre` | `auteur`, `huilerie_id`, `utilisateur_id`, `role_local`, `peut_signaler_panne` facultatif |
| `revoquer_membre` | `auteur`, `huilerie_id`, `utilisateur_id` |
| `creer_ligne` | `auteur`, `huilerie_id`, `nom`, `capacite_kg_h`, `tampon_minutes` facultatif |
| `modifier_ligne` | `auteur`, `ligne_id`, champs autorisés |
| `definir_plage_ouverture` | `auteur`, `huilerie_id`, `debut`, `fin`, `statut`, `motif` |
| `modifier_plage_ouverture` | `auteur`, `plage_id`, champs autorisés |
| `retirer_plage_ouverture` | `auteur`, `plage_id` |
| `declarer_indisponibilite` | `auteur`, `ligne_id`, `debut`, `fin`, `motif`, `nature` facultative, défaut `panne` |
| `prolonger_indisponibilite` | `auteur`, `indisponibilite_id`, nouvelle `fin` |
| `resoudre_indisponibilite` | `auteur`, `indisponibilite_id`, `resolution` |
| `annuler_indisponibilite` | `auteur`, `indisponibilite_id`, `motif` |
| `verifier_disponibilite_ligne` | `ligne_id`, `quantite_kg`, `debut_prevu` |

Dans `bookings.notifications` : `notifications_utilisateur(utilisateur=...)`
et `marquer_notification_lue(utilisateur=..., notification_id=...)`.

## Fichiers créés ou modifiés

- `backend/mills/services.py` : orchestration des changements et de leur impact.
- `backend/mills/locking.py` : verrous partagés avec les réservations.
- `backend/mills/models.py` : membres/plages désactivables et cycle des incidents.
- `backend/mills/tests.py` : 40 nouveaux tests de gestion, permissions et concurrence.
- `backend/accounts/permissions.py` : décisions partagées entre les modules.
- `backend/core/__init__.py`, `backend/core/validation.py` : validation commune des identifiants et erreurs.
- `backend/bookings/services.py` : utilisation des permissions/verrous partagés,
  prise en compte des incidents résolus/annulés et vérification de disponibilité.
- `backend/bookings/notifications.py` : création, liste privée et lecture des notifications.
- `backend/bookings/models.py` : modèle de notification interne.
- `backend/mills/migrations/0003_mill_management_and_incidents.py` et
  `backend/bookings/migrations/0004_mill_management_and_incidents.py` : migrations
  additives, sans suppression des anciens modèles, contraintes ou migrations.
- `backend/locale/{fr,ar,en}/LC_MESSAGES/django.po` et `.mo` : traductions.
- `README.md` et ce document : état du projet et explications.

## Tests et résultats

Depuis la racine :

```bash
.venv/bin/python scripts/test_postgres.py test --noinput -v 1
```

**100 tests réussis**, soit les 60 tests précédents et 40 nouveaux tests. Le
PostgreSQL temporaire applique toutes les migrations et est supprimé ensuite.
Aucune donnée métier fictive n'est injectée dans la base de développement existante.

Les nouveaux tests vérifient notamment :

- Les rôles, appartenances locales, habilitations et révocations.
- Les limites de saisie et les champs modifiables.
- Les changements de capacité et les effets des horaires/fermetures.
- Les pannes, maintenances, prolongations, réparations et annulations.
- L'atomicité incident/réservation/historique/notification.
- Les notifications privées et leur traduction lors de la lecture.
- Les réservations simultanées à une panne, fermeture ou modification de capacité.
- Deux résolutions simultanées d'une panne : une seule acceptée.

Une première passe a détecté une attente erronée dans un test : il demandait un
créneau libre alors qu'il venait d'y créer une réservation. L'attente a été corrigée
pour vérifier le conflit, puis la disponibilité sur un autre créneau.

Vérifications complémentaires depuis `backend` :

```bash
../.venv/bin/python manage.py check
../.venv/bin/python manage.py makemigrations --check --dry-run
../.venv/bin/python manage.py migrate --noinput
../.venv/bin/python -m pip check
```

Le contrôle PostgreSQL vérifie ensuite la présence des trois contraintes
originales de réservation, notamment l'exclusion GiST.

## Traductions et RTL/LTR

30 messages et libellés ajoutés dans chacune des trois langues, soit 85 messages
applicatifs par catalogue. Les tests vérifient l'absence de messages marqués
manquants, la cohérence `.po`/`.mo`, les codes stables, les notifications traduites
et le comportement RTL/LTR existant de l'administration Django.

Aucune interface React n'est créée dans cette phase : ses formulaires arabes,
calendriers et cartes restent à vérifier lors de leur développement.

## Résultat, apprentissage et prochaine étape

Les services métier de gestion sont opérationnels et testés. Les notifications
internes nécessaires aux incidents sont disponibles en base et via les services
Python. Leur boîte de réception dans l'API et dans l'interface, ainsi que les
autres événements de notification, restent à raccorder dans les phases suivantes.

Cette phase montre pourquoi une règle doit être partagée entre modules : la
création d'une réservation et la déclaration d'une panne modifient la même
disponibilité et doivent donc se coordonner. Une notification structurée permet
de changer la langue d'affichage sans changer l'événement enregistré.

Prochaine étape prioritaire : phase 3, PostGIS/GeoDjango et localisation. Les
paquets PostGIS, GDAL, GEOS et PROJ sont absents dans l'environnement inspecté.
Une installation système demandera l'autorisation prévue par le cahier des charges.
