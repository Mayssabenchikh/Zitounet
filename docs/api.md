# API ZitouNet — phase 5

Le backend expose son contrat OpenAPI 3.0.3 sur **`GET /api/schema/`**.
Les corps sont dérivés des serializers et les routes sont vérifiées par des
tests de résolution. Les réponses calculées de session, de disponibilité, de
recommandation et de statistiques ont encore une forme générique dans ce
schéma ; leurs champs sont précisés ici et dans les rapports de phases 3 et 4.
Aucune interface Swagger supplémentaire n'est installée.

## Sessions, CSRF et erreurs

Le frontend et l'API utilisent la même origine. En développement, le proxy Vite
relaie `/api` vers Django et conserve `Host` ; `Origin` reste donc cohérent pour
la validation CSRF. Les cookies sont envoyés avec `credentials: same-origin`.
Il n'y a pas de jeton d'authentification à copier dans `localStorage`.

1. `GET /api/auth/session/` retourne `{ "user": null, "csrfToken": "…" }` si
   personne n'est connecté, ou le profil public **du compte connecté** dans `user`.
2. Envoyer `X-CSRFToken` et les cookies pour la connexion ou l'inscription.
3. Une connexion renouvelle le secret CSRF ; la réponse contient un nouveau jeton.
4. Toutes les écritures authentifiées exigent ce contrôle. Le frontend récupère
   le jeton actuel avant chaque écriture et ne répète pas automatiquement une
   requête susceptible d'avoir déjà été enregistrée.
5. La déconnexion détruit la session. Le changement de mot de passe conserve la
   session courante et invalide les autres à leur prochain accès.

Le profil renvoyé contient `id`, `username`, `email`, `first_name`, `last_name`,
`phone_number`, `role`, `preferred_language`, `is_administrator`, `can_access_admin`.
Les deux derniers champs sont des capacités en lecture seule. Aucun mot de passe ou hash n'est
renvoyé. La liste des autres comptes est réservée à l'administrateur.

Les mots de passe passent par les validateurs Django et sont hachés par son
gestionnaire d'utilisateurs. La connexion retourne un même message pour des
identifiants invalides et un compte inactif. Limites de base : 10 tentatives par
minute pour connexion/changement de mot de passe, 5 inscriptions par heure.
Le cache local par défaut rend ces limites adaptées au développement ; un
déploiement à plusieurs processus devra configurer un cache partagé et les
adresses de proxy de confiance.

Les réponses privées portent `Cache-Control: no-store`. En production HTTPS,
activer les cookies sécurisés (`DJANGO_SECURE_COOKIES=True`, valeur par défaut
si `DJANGO_DEBUG=False`). `DJANGO_CSRF_TRUSTED_ORIGINS` reste vide pour le proxy
local ; si une architecture nécessite des origines supplémentaires, fournir
leurs URL exactes. Aucun CORS ouvert à toutes les origines n'est ajouté.

| Statut HTTP | Signification |
| --- | --- |
| 200 / 201 | Lecture/action réussie / objet créé |
| 400 | Validation ou transition métier invalide |
| 403 | Session absente/inactive, CSRF invalide ou permission insuffisante |
| 404 | Objet absent ou hors du périmètre de lecture |
| 405 | Méthode interdite, notamment modification directe d'un statut |
| 409 | Conflit de réservation `slot_conflict` |
| 429 | Trop de tentatives ; attendre selon `Retry-After` |

Avec l'authentification par session DRF choisie, une session absente produit
**403**. Les erreurs suivent un objet `errors`, avec `message` traduit et `code`
stable, par exemple :

```json
{"errors": [{"message": "Ce créneau est déjà réservé.", "code": "slot_conflict"}]}
```

Une validation de champ place les mêmes détails sous son nom. Les erreurs
globales de champs inconnus sont sous `non_field_errors`. Le refus CSRF, y compris
avant la connexion, produit aussi du JSON localisé. Envoyer `Accept-Language`
avec `fr`, `ar` ou `en`. Les statuts et noms techniques ne changent pas de langue.

Les listes sont paginées par 20 avec `page`, `count`, `next`, `previous`, `results`.
Les identifiants doivent être des entiers positifs dans les limites des bigint.
Les dates reçues exigent un fuseau ; les horaires d'affichage React utilisent
`Africa/Tunis`. La quantité est positive, au maximum `99999999.99`, avec deux
décimales au plus. Le format recommandé pour une quantité est une chaîne décimale.

## Authentification et profil

Préfixe `/api/auth/` :

| Route | Méthodes | Corps / comportement |
| --- | --- | --- |
| `session/` | GET | Profil du compte connecté ou null, et jeton CSRF |
| `connexion/` | POST | `username`, `password` ; retourne la session |
| `inscription/` | POST | `username`, `email`, `password`, `role` facultatif (`agriculteur` par défaut ou `proprietaire`), champs de profil facultatifs ; retourne la session, HTTP 201 |
| `deconnexion/` | POST | `{}` ; retourne une session anonyme |
| `profil/` | GET, PATCH | Modification de `email`, `first_name`, `last_name`, `phone_number`, `preferred_language` uniquement |
| `mot-de-passe/` | POST | `current_password`, `new_password` |
| `mot-de-passe-oublie/` | POST public avec CSRF | `email` ; réponse générique, limite 5/heure par IP |
| `reinitialiser-mot-de-passe/` | POST public avec CSRF | `uid`, `token`, `new_password`, `confirmation` ; limite 20/heure par IP |
| `utilisateurs/` | GET | Annuaire privé paginé, administrateur uniquement |

`preferred_language` vaut `fr`, `ar` ou `en`. Le sélecteur conserve le choix
d'affichage local pendant la connexion. L'enregistrement du profil conserve une
préférence dans le compte et applique explicitement la langue choisie.

L'inscription publique ne crée ni agent ni administrateur. Ces comptes sont
créés par un administrateur autorisé dans Django `/admin/`, qui propose les
champs email, rôle et langue lors de la création. Le rôle et les droits système
ne sont jamais modifiables par l'API personnelle.

Le parcours de récupération par email, les jetons temporaires et les variables
SMTP sont décrits dans [Mot de passe oublié et Gmail](mot-de-passe-oublie.md).

## Catalogue, carte et recommandations

Préfixe `/api/huileries/`, endpoints publics sauf le PATCH GPS :

| Route | Méthodes | Entrées |
| --- | --- | --- |
| vide | GET | `gouvernorat` facultatif dans l'URL |
| `proches/` | POST | `longitude`, `latitude`, `rayon_km` (défaut 50, maximum 500), `gouvernorat` facultatif |
| `<id>/` | GET | Huilerie active uniquement |
| `<id>/localisation/` | PATCH | `longitude`, `latitude` ; propriétaire, gestionnaire local ou administrateur |
| `<id>/disponibilite/` | POST | `quantite_kg`, `debut_prevu` |
| `<id>/creneaux/` | POST | `quantite_kg`, `debut_prevu`, `fin`, `limite` facultative (12 par défaut, maximum 20) ; période positive de sept jours maximum |
| `recommandations/` | POST | Position, quantité, date, rayon, décalage maximal, huilerie initiale facultative, limite de résultats |

Les POST publics ci-dessus ne créent aucune réservation. Ils peuvent expirer
une demande provisoire déjà échue, conformément au service métier. Les réponses
ne donnent aucune identité ou réservation privée. Voir les contrats détaillés
des [phases 3](phase-3-localisation.md) et [4](phase-4-recommandations.md).
Le calendrier de phase 6 renvoie `huilerie_id`, `creneaux`, `debut`, `fin` et
`verifie_le`. Chaque créneau fournit ligne, nom, capacité, tampon, début, fin et
durée. Les suggestions finissent dans la période demandée et restent indicatives
jusqu'à une nouvelle vérification lors de la réservation.

## Gestion des huileries

Préfixe `/api/gestion/`. Un utilisateur voit les huileries dont il est propriétaire
ou membre actif ; un administrateur les voit toutes. Les listes comprennent aussi
les brouillons et les ressources désactivées de ce périmètre.

Les gestionnaires locaux peuvent modifier les paramètres, lignes et horaires.
Les réponses de huileries gérées incluent `permissions` : `gerer`, `operer`,
`signaler_panne`, `gerer_membres`. Elles servent à afficher les contrôles React ;
les services vérifient toujours les permissions lors de l'exécution.
Les agents locaux peuvent lire les ressources et réaliser des opérations ; ils
ne peuvent déclarer une panne que si leur habilitation l'autorise. Maintenance
et autres indisponibilités restent réservées à la gestion. Le rôle global `agent`
seul ne donne accès à aucune huilerie.

| Route | Méthodes | Corps / autorisation d'écriture |
| --- | --- | --- |
| `huileries/` | GET, POST | Création : `nom`, `adresse`, `gouvernorat`, `telephone` facultatif, `proprietaire_id` pour une création administrative ; propriétaire ou administrateur, brouillon |
| `huileries/<id>/` | GET, PATCH | `nom`, `adresse`, `gouvernorat`, `telephone`, `statut` ; gestionnaire |
| `huileries/<id>/transferer/` | POST | `proprietaire_id` ; propriétaire actuel ou administrateur |
| `huileries/<id>/lignes/` | GET, POST | `nom`, `capacite_kg_h`, `tampon_minutes` facultatif ; gestionnaire |
| `lignes/<id>/` | GET, PATCH | Même paramètres, plus `active` ; gestionnaire |
| `huileries/<id>/horaires/` | GET, POST | `debut`, `fin`, `statut` (`ouverte`/`fermee`), `motif` obligatoire si fermée ; gestionnaire |
| `horaires/<id>/` | GET, PATCH | Paramètres d'horaire et `active` ; gestionnaire |
| `lignes/<id>/incidents/` | GET, POST | `debut`, `fin`, `motif`, `nature` (défaut `panne`) ; gestionnaire ou agent autorisé pour panne |
| `incidents/<id>/` | GET | Incident dans le périmètre local |
| `incidents/<id>/prolonger/` | POST | `fin` ; gestionnaire |
| `incidents/<id>/resoudre/` | POST | `resolution` ; gestionnaire, incident commencé |
| `incidents/<id>/annuler/` | POST | `motif` ; gestionnaire, incident futur |
| `huileries/<id>/membres/` | GET, POST | `utilisateur_id`, `role_local`, `peut_signaler_panne` facultatif ; propriétaire ou administrateur |
| `huileries/<id>/membres/<user_id>/retirer/` | POST | `{}` ; propriétaire ou administrateur |

Une huilerie est créée pour le propriétaire connecté ; un administrateur peut
fournir `proprietaire_id` pour la créer au nom d'un propriétaire actif. Un
propriétaire ne peut pas fournir l'identifiant d'un autre compte pour cette
création. Le transfert permet ensuite de changer le propriétaire.
La désactivation remplace la suppression : PATCH `active: false` pour une ligne
ou un horaire, révocation pour un membre, annulation/résolution pour un incident.
Aucun DELETE destructif n'est exposé.

Changer une capacité, fermer un horaire ou déclarer une panne passe par les
services de phase 2 : les réservations affectées sont replanifiées avec historique
et notification. Les opérations commencées restent enregistrées.

## Réservations, historique et opérations

Préfixe `/api/`. L'agriculteur voit ses réservations ; propriétaire et membres
locaux actifs voient celles de leurs huileries ; l'administrateur voit l'ensemble.
Un accès à une réservation hors périmètre retourne 404, y compris son historique,
ses opérations et ses actions. Les filtres ne permettent jamais d'élargir ce périmètre.

| Route | Méthodes | Entrées |
| --- | --- | --- |
| `reservations/` | GET | Filtres facultatifs `statut`, `huilerie_id`, `debut_apres` inclusif, `debut_avant` exclusif, `fin_apres` exclusif |
| `reservations/` | POST | `ligne_id`, `quantite_kg`, `debut_prevu` ; agriculteur connecté uniquement |
| `reservations/<id>/` | GET | Détail privé |
| `reservations/<id>/historique/` | GET | Historique privé paginé |
| `reservations/<id>/confirmer/` | POST | `{}` ; gestionnaire |
| `reservations/<id>/refuser/` | POST | `motif` ; gestionnaire |
| `reservations/<id>/a-replanifier/` | POST | `motif` ; gestionnaire |
| `reservations/<id>/annuler/` | POST | `motif` facultatif ; agriculteur de la réservation ou gestionnaire |
| `reservations/<id>/replanifier/` | POST | `debut_prevu`, `ligne_id` et `motif` facultatifs ; agriculteur ou gestionnaire autorisé sur les huileries concernées |
| `reservations/<id>/alternatives/` | POST | `debut_prevu` obligatoire, `rayon_km` et `attente_max_minutes` facultatifs ; agriculteur concerné ou gestionnaire ; réservation `a_replanifier` uniquement |
| `reservations/<id>/demarrer/` | POST | `{}` ; opérateur local, date réelle prise sur le serveur |
| `reservations/<id>/terminer/` | POST | `quantite_reelle_kg`, `observation` facultative ; opérateur local, fin réelle prise sur le serveur |
| `operations/` | GET | Mêmes filtres de réservation et même périmètre |
| `operations/<id>/` | GET | Opération privée |

Exemple de demande, avec des identifiants et une date future à adapter :

```json
{"ligne_id": 1, "quantite_kg": "1500", "debut_prevu": "2027-01-15T09:00:00+01:00"}
```

Une réponse **201** prouve l'enregistrement d'une demande `en_attente`, avec
`expire_le`. Elle n'est pas une confirmation de l'huilerie. L'agriculteur provient
de la session, la fin du calcul de durée et le statut du moteur métier ; fournir
ces champs dans le corps est refusé. Un conflit réel renvoie 409.

Les dates, statuts, quantités réelles et historiques ne sont jamais écrits par
une mise à jour générique de modèle. Les actions réutilisent les transactions,
verrous, contrôles et exclusions PostgreSQL des phases précédentes. Une demande
échue est expirée avant de refuser une confirmation tardive ; cette expiration
reste validée même si l'action retourne une erreur.

Le GET liste les états stockés. La commande `expirer_reservations` doit toujours
être planifiée pour leur actualisation permanente ; les créations et actions
effectuent aussi les vérifications d'expiration nécessaires.
Les réponses de réservation ajoutent `actions_autorisees`, calculées selon le
compte, le statut et les principales conditions temporelles. Elles ne constituent
pas une promesse de réussite : le service revérifie les conditions complètes.
Le planning journalier combine `fin_apres` et `debut_avant` pour inclure les
réservations commencées la veille et se terminant dans la journée consultée.

## Notifications et compteurs

| Route sous `/api/` | Méthodes | Comportement |
| --- | --- | --- |
| `notifications/` | GET | Notifications du seul destinataire connecté, avec message traduit à la lecture |
| `notifications/<id>/lire/` | POST | `{}` ; lecture idempotente par le destinataire |
| `statistiques/` | GET | Compteurs dans le périmètre de réservation autorisé, mêmes filtres |

Les compteurs sont `reservations`, `par_statut`, `operations_terminees`,
`quantite_traitee_kg` et `huileries_actives_accessibles`. Le dernier porte sur le
périmètre de gestion de l'utilisateur ; pour un agriculteur sans appartenance,
il vaut donc zéro. Il ne représente pas le nombre de huileries publiques proches.
Les quantités traitées proviennent uniquement des opérations terminées avec
quantité réelle positive et fin réelle déjà passée. Les données explicitement
fictives sont exclues de ces compteurs. `provenance` contient
`reservations_non_verifiees`, `operations_non_verifiees` et
`reservations_fictives_exclues`. Les origines inconnues ne sont pas annoncées
comme des données certifiées. Les filtres précédents restent disponibles.

Les codes de notification sont `confirmation`, `refus`, `annulation`,
`replanifiee`, `replanification`, `panne`, `incident_en_cours` et `alternative`.
Les messages sont traduits à la lecture ; les motifs saisis restent dans leur
langue d'origine. Une réponse peut contenir `proposition: {}` ou une proposition
d'huilerie. Les messages existants restent lisibles. La lecture est idempotente
et limitée au destinataire, même si le compte connecté est administrateur.
Ces endpoints n'envoient aucun email ; aucun SMTP n'est configuré localement.

### Proposition d'une autre huilerie

Corps de `POST /api/reservations/<id>/alternatives/`, avec un début futur à adapter :

```json
{"debut_prevu": "2027-01-15T09:00:00+01:00", "rayon_km": 50, "attente_max_minutes": 180}
```

La quantité vient de la réservation et le point d'origine de son huilerie. Le
rayon est positif, au plus 500 km (50 par défaut), et le décalage est un entier
de 0 à 10 080 minutes (180 par défaut). Aucun destinataire, point utilisateur
ou identifiant cible ne peut être imposé dans ce corps.

L'agriculteur concerné ou un gestionnaire autorisé peut rechercher pour une
réservation `a_replanifier`. Le serveur enregistre le premier résultat compatible
dans les notifications de l'agriculteur et renvoie la notification avec HTTP 200.
Une demande identique pour la même révision retourne le message existant.

`proposition` contient `huilerie_id`, `huilerie_nom`, `ligne_id`, `quantite_kg`,
`debut_prevu`, `fin_prevue`, `duree_minutes` et `verifie_le`. Cette réponse ne crée
pas de réservation et ne déplace pas la réservation source. La disponibilité
reste à revérifier. Les cibles fictives sont exclues pour une réservation non
fictive ; les recherches publiques gardent leur comportement de démonstration.

Les codes métier incluent `missing_location`, `no_alternative`, `stale_booking`
ou `invalid_transition` (400), `permission_denied` (403), ressource hors périmètre
(404). Les contrôles de session et CSRF restent obligatoires. Aucun résultat
n'est enregistré si la recherche échoue ou si les droits ont été révoqués.

## Indicateurs par période

`GET /api/indicateurs/` est privé, avec `Cache-Control: no-store`.

| Paramètre | Règle |
| --- | --- |
| `debut`, `fin` | Facultatifs ensemble, dates avec fuseau ; intervalle positif d'au plus 366 jours, fin exclue |
| `huilerie_id` | Identifiant positif ; réduit le périmètre sans ajouter de droit |
| `inclure_fictives` | Booléen, `false` par défaut ; inclusion explicitement indiquée dans la réponse |

Sans bornes, le mois civil courant est utilisé, de minuit du premier jour à
minuit du mois suivant en `Africa/Tunis`. Les champs inconnus sont refusés.
Les comptes inactifs ou anonymes n'accèdent pas aux vues privées.

Les champs principaux sont :

- `periode` : bornes retenues et fuseau ; `inclure_fictives` : choix appliqué.
- `reservations`, `par_statut` : créneaux prévus chevauchant la période, avec
  leurs états actuellement stockés, pas la date de décision de chaque état.
- `huileries_actives_accessibles` : huileries actuellement actives du périmètre
  de gestion. Pour un agriculteur sans appartenance, zéro.
- `operations_terminees`, `quantite_traitee_kg` : opérations dont la fin réelle
  appartient à la période et ne se situe pas dans le futur.
- `durees` : effectif comparé, totaux et moyennes des durées complètes prévues et
  réelles sur les mêmes opérations. Sans observation, les moyennes valent `null`.
- `occupation` : `accessible`, `minutes_disponibles`, `minutes_reservees`,
  `taux_pct`. Les minutes sont tronquées à la période, sans doubles comptages.
  Fermetures, indisponibilités et demandes échues ne créent pas d'occupation
  disponible. Le taux vaut `null` si le dénominateur est nul.
- `pannes` : `accessible`, `nombre`, `minutes_indisponibles`, `en_cours`.
  Les minutes utilisent l'union des intervalles de panne par ligne, avec prise
  en compte de la résolution et exclusion des incidents annulés. Les intervalles
  futurs restent prévisionnels.
- `provenance` : compteurs des réservations/opérations non vérifiées et des
  réservations fictives exclues, pour la période sélectionnée.

Occupation et pannes sont limitées aux huileries autorisées par les habilitations
de gestion/opération. Quand ce périmètre est vide, `accessible: false`, aucun
détail d'une autre huilerie n'est révélé et le taux est non calculable.
L'agriculteur conserve les indicateurs de ses propres réservations et opérations.

La capacité d'ouverture repose sur les lignes/huileries actuellement actives
et les horaires actifs conservés, pas une reconstitution de leurs anciens états.
La lecture n'expire pas de réservation : conserver la planification de la commande
`expirer_reservations`. Le calcul d'occupation retire les demandes déjà échues.
Voir les exemples et limites du [rapport de phase 8](phase-8-notifications-statistiques.md).

## Prédiction de durée : administration

| Route sous `/api/predictions/` | Méthode | Accès et comportement |
| --- | --- | --- |
| `etat/` | GET | Administrateur actif ; méthode de production, effectifs et derniers rapports réel et simulé |
| `operations/<id>/qualifier/` | POST | Administrateur actif et CSRF ; qualification explicite de la provenance avec journal |

Le corps de qualification est strict :

```json
{"origine_donnees": "reelle", "motif": "Mesures et provenance vérifiées sur le registre de l'huilerie."}
```

Les origines admises sont `non_verifiee`, `reelle`, `fictive`. Seule une opération
terminée peut devenir réelle. Une opération ou réservation connue comme fictive
ne peut devenir réelle ou non vérifiée. La qualification n'affirme pas que
l'enregistrement soit exploitable : un contexte historique absent, des dates
futures ou un incident l'excluent encore du jeu d'apprentissage.
L'auteur et la date viennent du serveur ; les paramètres d'estimation ne sont
pas modifiables par cette route. Une opération absente renvoie 404 ; un refus
d'autorisation 403 ; une provenance interdite ou un corps invalide 400.

Le statut retourne `production` (`methode`, `version`, `modele_version`),
`historique` (`eligibles`, `exclusions` par code), `derniere_evaluation_reelle`
et `derniere_simulation`. Les derniers rapports peuvent être `null` ; chacun
contient `version`, `created_at`, `source`, `statut`, `algorithme` et `rapport`.
Les métriques insuffisantes restent `null`. Aucun artefact ou observation
individuelle n'est retourné. Ces réponses utilisent `Cache-Control: no-store`.

Les réservations privées incluent désormais `estimation_duree`, en lecture seule,
avec la méthode, sa version et le contexte conservé. Les anciennes réservations
peuvent avoir `{}`. Les opérations exposent aussi `origine_donnees`, `qualifie_le`
et `qualifie_par_id`. L'accès conserve le périmètre de réservation habituel.
Les clients ne peuvent pas imposer ces champs à la création d'une réservation.

Il n'existe aucune API d'entraînement ou d'activation : la commande
`entrainer_duree` enregistre des évaluations expérimentales. La formule reste
utilisée en production. Voir le [rapport de phase 7](phase-7-prediction.md).
