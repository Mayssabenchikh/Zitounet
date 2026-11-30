# Audit full-stack — authentification et espaces par rôle

## Phase 1 : backend inspecté

Inspection des paramètres, URL, modèles, serializers, API, services, permissions
et tests de `accounts`, `mills`, `bookings`, `predictions` et `core`.
`python backend/manage.py check` : aucun problème détecté.
Les routes ci-dessous proviennent du contrat OpenAPI existant, confronté aux
URL et méthodes réelles par `core.tests.OpenAPIContractTests`.

### Identité et permissions

- Authentification existante par session Django : cookies HttpOnly/SameSite,
  rotation CSRF après connexion et en-tête X-CSRFToken sur les écritures privées.
- Inscription publique limitée dans le serializer à agriculteur/propriétaire.
  L’API établit effectivement une session après inscription. Noms, prénom et
  téléphone existent et sont déjà acceptés ; aucun nouveau modèle nécessaire.
- `is_admin` : rôle métier `admin` OU `is_superuser`. `is_staff` permet de
  rejoindre Django Admin selon les permissions Django, sans élévation métier.
- Habilitations `HuilerieMembre` actives : gestionnaire local, opérateur local,
  permission supplémentaire de signaler une panne. Un rôle global agent
  n’autorise pas les huileries des autres.
- Données privées filtrées avant sérialisation ; notifications du destinataire,
  y compris pour un administrateur. Réponses privées marquées no-store.
- Champs inconnus interdits sur les écritures privées. Durée, agriculteur,
  statuts et dates réelles sont imposés côté serveur.

### Métier et base

Transactions, verrouillage des huileries/lignes, exclusion GiST conservée,
expiration idempotente, historiques et notifications transactionnels. Horaires,
fermetures et pannes sont revérifiés à l’écriture. PostGIS est utilisé pour la
recherche géographique. Les recommandations vérifient les créneaux sans les
réserver ; les prédictions expérimentales ne remplacent pas la formule active.
Aucun besoin de recréer les API de ces domaines.

### Erreurs et réponses communes

Erreurs sous `errors`, avec messages traduits et codes stables : 400 validation,
403 session absente/permission/CSRF, 404 ressource inaccessible ou absente,
409 conflit de créneau, 429 limite de tentatives de connexion/inscription.
Les listes paginées renvoient `{count,next,previous,results}`. Les dates incluent
leur fuseau, les quantités décimales sont généralement des chaînes. Les schémas
JSON détaillés restent disponibles à `/api/schema/` et dans `docs/api.md`.
Aucune API de récupération du mot de passe n’existe : aucun faux lien ne sera ajouté.
La modification des privilèges système reste dans Django Admin autorisé.

### Inventaire exhaustif du contrat REST

Les paramètres de chemin `{pk}` / `{user_id}` désignent l’objet, pas un droit
d’accès. Toute écriture privée exige session + CSRF ; connexion et inscription
exigent aussi CSRF même pour un visiteur. Les POST publics de recherche ne
créent pas de compte ni de réservation. OPTIONS/HEAD restent gérés par DRF.

| Méthode | Endpoint réel | Description | Autorisation | Entrées | Réponse | Fonction React |
| --- | --- | --- | --- | --- | --- | --- |
| GET | `/api/huileries/` | Catalogue actif | Public | — ; query : page | count, next, previous, results | Recherche, carte et fiche publique |
| POST | `/api/huileries/proches/` | Recherche par rayon | Public | longitude, latitude, rayon_km, gouvernorat ; query : page | {count,next,previous,results: HuilerieCarte[]} | Recherche, carte et fiche publique |
| POST | `/api/huileries/recommandations/` | Alternatives classées | Public | longitude, latitude, quantite_kg, debut_prevu, rayon_km, attente_max_minutes, huilerie_initiale_id, limite | {recommandations, verifie_le, classement, suggestions} | Recherche, carte et fiche publique |
| GET | `/api/huileries/{pk}/` | Huilerie active | Public | — | id, nom, adresse, gouvernorat, telephone, statut, longitude, latitude, distance_km, capacite_totale_kg_h, nombre_lignes_actives | Recherche, carte et fiche publique |
| PATCH | `/api/huileries/{pk}/localisation/` | Position GPS autorisée | Périmètre local en lecture ; gestionnaire/propriétaire/admin en écriture | longitude, latitude | {id,longitude,latitude} | Gestion des huileries |
| POST | `/api/huileries/{pk}/disponibilite/` | Vérification ponctuelle | Public | quantite_kg, debut_prevu | {huilerie_id, disponible, lignes:[ligne_id,nom,disponible,code,message,debut_prevu,fin_prevue,duree_minutes]} | Recherche, carte et fiche publique |
| POST | `/api/huileries/{pk}/creneaux/` | Créneaux compatibles dans une période de sept jours maximum | Public | quantite_kg, debut_prevu, fin, limite | {huilerie_id,debut,fin,verifie_le,creneaux:[ligne_id,nom_ligne,debut_prevu,fin_prevue,duree_minutes]} | Recherche, carte et fiche publique |
| GET | `/api/auth/session/` | Session et jeton CSRF | Public | — | {user: profil ou null, csrfToken} | Authentification / profil / annuaire |
| POST | `/api/auth/connexion/` | Connexion et rotation CSRF | Public | username, password | {user: profil, csrfToken renouvelé} | Authentification / profil / annuaire |
| POST | `/api/auth/inscription/` | Inscription agriculteur ou propriétaire | Public | email, first_name, last_name, phone_number, preferred_language, username, password, role | {user: profil créé, csrfToken} | Authentification / profil / annuaire |
| POST | `/api/auth/deconnexion/` | Déconnexion | Compte actif, profil personnel | {} | {user: null, csrfToken} | Authentification / profil / annuaire |
| GET | `/api/auth/profil/` | Profil personnel | Compte actif, profil personnel | — | id, username, email, first_name, last_name, phone_number, role, preferred_language, is_administrator, can_access_admin | Authentification / profil / annuaire |
| PATCH | `/api/auth/profil/` | Modifier son profil | Compte actif, profil personnel | email, first_name, last_name, phone_number, preferred_language | id, username, email, first_name, last_name, phone_number, role, preferred_language, is_administrator, can_access_admin | Authentification / profil / annuaire |
| POST | `/api/auth/mot-de-passe/` | Changer son mot de passe | Compte actif, profil personnel | current_password, new_password | {user: profil, csrfToken} ; session courante conservée | Authentification / profil / annuaire |
| GET | `/api/auth/utilisateurs/` | Utilisateurs : administrateur uniquement | Administrateur métier / superutilisateur | — ; query : page | count, next, previous, results | Authentification / profil / annuaire |
| GET | `/api/gestion/huileries/` | Collection dans le périmètre local | Périmètre local en lecture ; gestionnaire/propriétaire/admin en écriture | — ; query : page | count, next, previous, results | Gestion des huileries |
| POST | `/api/gestion/huileries/` | Création autorisée | Périmètre local en lecture ; gestionnaire/propriétaire/admin en écriture | nom, adresse, gouvernorat, telephone, proprietaire_id | id, proprietaire_id, nom, adresse, gouvernorat, telephone, statut, longitude, latitude, created_at, permissions | Gestion des huileries |
| GET | `/api/gestion/huileries/{pk}/` | Détail dans le périmètre local | Périmètre local en lecture ; gestionnaire/propriétaire/admin en écriture | — | id, proprietaire_id, nom, adresse, gouvernorat, telephone, statut, longitude, latitude, created_at, permissions | Gestion des huileries |
| PATCH | `/api/gestion/huileries/{pk}/` | Modification métier autorisée | Périmètre local en lecture ; gestionnaire/propriétaire/admin en écriture | nom, adresse, gouvernorat, telephone, statut | id, proprietaire_id, nom, adresse, gouvernorat, telephone, statut, longitude, latitude, created_at, permissions | Gestion des huileries |
| GET | `/api/gestion/huileries/{pk}/lignes/` | Collection dans le périmètre local | Périmètre local en lecture ; gestionnaire/propriétaire/admin en écriture | — ; query : page | count, next, previous, results | Gestion des huileries |
| POST | `/api/gestion/huileries/{pk}/lignes/` | Création autorisée | Périmètre local en lecture ; gestionnaire/propriétaire/admin en écriture | nom, capacite_kg_h, tampon_minutes | id, huilerie_id, nom, capacite_kg_h, tampon_minutes, active | Gestion des huileries |
| GET | `/api/gestion/lignes/{pk}/` | Détail dans le périmètre local | Périmètre local en lecture ; gestionnaire/propriétaire/admin en écriture | — | id, huilerie_id, nom, capacite_kg_h, tampon_minutes, active | Gestion des huileries |
| PATCH | `/api/gestion/lignes/{pk}/` | Modification métier autorisée | Périmètre local en lecture ; gestionnaire/propriétaire/admin en écriture | nom, capacite_kg_h, tampon_minutes, active | id, huilerie_id, nom, capacite_kg_h, tampon_minutes, active | Gestion des huileries |
| GET | `/api/gestion/huileries/{pk}/horaires/` | Collection dans le périmètre local | Périmètre local en lecture ; gestionnaire/propriétaire/admin en écriture | — ; query : page | count, next, previous, results | Gestion des huileries |
| POST | `/api/gestion/huileries/{pk}/horaires/` | Création autorisée | Périmètre local en lecture ; gestionnaire/propriétaire/admin en écriture | debut, fin, statut, motif | id, huilerie_id, debut, fin, statut, motif, active | Gestion des huileries |
| GET | `/api/gestion/horaires/{pk}/` | Détail dans le périmètre local | Périmètre local en lecture ; gestionnaire/propriétaire/admin en écriture | — | id, huilerie_id, debut, fin, statut, motif, active | Gestion des huileries |
| PATCH | `/api/gestion/horaires/{pk}/` | Modification métier autorisée | Périmètre local en lecture ; gestionnaire/propriétaire/admin en écriture | debut, fin, statut, motif, active | id, huilerie_id, debut, fin, statut, motif, active | Gestion des huileries |
| POST | `/api/gestion/huileries/{pk}/transferer/` | Transfert par propriétaire ou administrateur | Propriétaire de l’huilerie ou administrateur | proprietaire_id | id, proprietaire_id, nom, adresse, gouvernorat, telephone, statut, longitude, latitude, created_at, permissions | Gestion des huileries |
| GET | `/api/gestion/huileries/{pk}/membres/` | Habilitations : propriétaire ou administrateur | Propriétaire de l’huilerie ou administrateur | — ; query : page | count, next, previous, results | Gestion des huileries |
| POST | `/api/gestion/huileries/{pk}/membres/` | Attribuer une habilitation locale | Propriétaire de l’huilerie ou administrateur | utilisateur_id, role_local, peut_signaler_panne | id, utilisateur_id, utilisateur_nom, role_local, active, peut_signaler_panne | Gestion des huileries |
| POST | `/api/gestion/huileries/{pk}/membres/{user_id}/retirer/` | Révoquer une habilitation | Propriétaire de l’huilerie ou administrateur | {} | id, utilisateur_id, utilisateur_nom, role_local, active, peut_signaler_panne | Gestion des huileries |
| GET | `/api/gestion/lignes/{pk}/incidents/` | Incidents de la ligne | Périmètre local en lecture ; gestionnaire/propriétaire/admin en écriture | — ; query : page | count, next, previous, results | Gestion des huileries |
| POST | `/api/gestion/lignes/{pk}/incidents/` | Déclarer une indisponibilité | Gestionnaire ou agent habilité (panne seulement) | debut, fin, nature, motif | id, ligne_id, debut, fin, fin_effective, nature, motif, annulee, resolue_le, resolution | Gestion des huileries |
| GET | `/api/gestion/incidents/{pk}/` | Détail incident | Périmètre local en lecture ; gestionnaire/propriétaire/admin en écriture | — | id, ligne_id, debut, fin, fin_effective, nature, motif, annulee, resolue_le, resolution | Gestion des huileries |
| POST | `/api/gestion/incidents/{pk}/prolonger/` | Cycle incident : gestionnaire | Périmètre local en lecture ; gestionnaire/propriétaire/admin en écriture | fin | id, ligne_id, debut, fin, fin_effective, nature, motif, annulee, resolue_le, resolution | Gestion des huileries |
| POST | `/api/gestion/incidents/{pk}/resoudre/` | Cycle incident : gestionnaire | Périmètre local en lecture ; gestionnaire/propriétaire/admin en écriture | resolution | id, ligne_id, debut, fin, fin_effective, nature, motif, annulee, resolue_le, resolution | Gestion des huileries |
| POST | `/api/gestion/incidents/{pk}/annuler/` | Cycle incident : gestionnaire | Périmètre local en lecture ; gestionnaire/propriétaire/admin en écriture | motif | id, ligne_id, debut, fin, fin_effective, nature, motif, annulee, resolue_le, resolution | Gestion des huileries |
| GET | `/api/reservations/` | Réservations accessibles | Compte actif, périmètre de réservations autorisé | — ; query : page, statut, huilerie_id, debut_apres, debut_avant, fin_apres | count, next, previous, results | Réservations / planning / opérations |
| POST | `/api/reservations/` | Demande au nom de l’agriculteur connecté | Agriculteur actif | quantite_kg, debut_prevu, ligne_id | id, agriculteur_id, huilerie_id, huilerie_nom, ligne_id, ligne_nom, quantite_estimee_kg, debut_prevu, fin_prevue, statut, statut_libelle, expire_le, motif_decision, created_at, updated_at, actions_autorisees, estimation_duree | Réservations / planning / opérations |
| GET | `/api/reservations/{pk}/` | Détail privé | Compte actif, périmètre de réservations autorisé | — | id, agriculteur_id, huilerie_id, huilerie_nom, ligne_id, ligne_nom, quantite_estimee_kg, debut_prevu, fin_prevue, statut, statut_libelle, expire_le, motif_decision, created_at, updated_at, actions_autorisees, estimation_duree | Réservations / planning / opérations |
| GET | `/api/reservations/{pk}/historique/` | Historique privé | Compte actif, périmètre de réservations autorisé | — ; query : page | count, next, previous, results | Réservations / planning / opérations |
| POST | `/api/reservations/{pk}/alternatives/` | Proposer une autre huilerie sans réserver | Agriculteur concerné ou gestionnaire autorisé | debut_prevu, rayon_km, attente_max_minutes | id, reservation_id, indisponibilite_id, code, message, motif, created_at, lu_le, proposition | Réservations / planning / opérations |
| POST | `/api/reservations/{pk}/confirmer/` | Transition métier avec permission locale | Gestionnaire local, propriétaire ou admin | {} | id, agriculteur_id, huilerie_id, huilerie_nom, ligne_id, ligne_nom, quantite_estimee_kg, debut_prevu, fin_prevue, statut, statut_libelle, expire_le, motif_decision, created_at, updated_at, actions_autorisees, estimation_duree | Réservations / planning / opérations |
| POST | `/api/reservations/{pk}/refuser/` | Transition métier avec permission locale | Gestionnaire local, propriétaire ou admin | motif | id, agriculteur_id, huilerie_id, huilerie_nom, ligne_id, ligne_nom, quantite_estimee_kg, debut_prevu, fin_prevue, statut, statut_libelle, expire_le, motif_decision, created_at, updated_at, actions_autorisees, estimation_duree | Réservations / planning / opérations |
| POST | `/api/reservations/{pk}/annuler/` | Transition métier avec permission locale | Agriculteur concerné ou gestionnaire autorisé | motif | id, agriculteur_id, huilerie_id, huilerie_nom, ligne_id, ligne_nom, quantite_estimee_kg, debut_prevu, fin_prevue, statut, statut_libelle, expire_le, motif_decision, created_at, updated_at, actions_autorisees, estimation_duree | Réservations / planning / opérations |
| POST | `/api/reservations/{pk}/a-replanifier/` | Transition métier avec permission locale | Gestionnaire local, propriétaire ou admin | motif | id, agriculteur_id, huilerie_id, huilerie_nom, ligne_id, ligne_nom, quantite_estimee_kg, debut_prevu, fin_prevue, statut, statut_libelle, expire_le, motif_decision, created_at, updated_at, actions_autorisees, estimation_duree | Réservations / planning / opérations |
| POST | `/api/reservations/{pk}/replanifier/` | Transition métier avec permission locale | Agriculteur concerné ou gestionnaire autorisé | debut_prevu, ligne_id, motif | id, agriculteur_id, huilerie_id, huilerie_nom, ligne_id, ligne_nom, quantite_estimee_kg, debut_prevu, fin_prevue, statut, statut_libelle, expire_le, motif_decision, created_at, updated_at, actions_autorisees, estimation_duree | Réservations / planning / opérations |
| POST | `/api/reservations/{pk}/demarrer/` | Transition métier avec permission locale | Opérateur local, gestionnaire, propriétaire ou admin | {} | id, agriculteur_id, huilerie_id, huilerie_nom, ligne_id, ligne_nom, quantite_estimee_kg, debut_prevu, fin_prevue, statut, statut_libelle, expire_le, motif_decision, created_at, updated_at, actions_autorisees, estimation_duree | Réservations / planning / opérations |
| POST | `/api/reservations/{pk}/terminer/` | Transition métier avec permission locale | Opérateur local, gestionnaire, propriétaire ou admin | quantite_reelle_kg, observation | id, agriculteur_id, huilerie_id, huilerie_nom, ligne_id, ligne_nom, quantite_estimee_kg, debut_prevu, fin_prevue, statut, statut_libelle, expire_le, motif_decision, created_at, updated_at, actions_autorisees, estimation_duree | Réservations / planning / opérations |
| GET | `/api/operations/` | Opérations accessibles | Compte actif, périmètre de réservations autorisé | — ; query : page, statut, huilerie_id, debut_apres, debut_avant, fin_apres | count, next, previous, results | Réservations / planning / opérations |
| GET | `/api/operations/{pk}/` | Détail opération privée | Compte actif, périmètre de réservations autorisé | — | id, reservation_id, agent_id, quantite_reelle_kg, debut_reel, fin_reelle, observation, origine_donnees, qualifie_le, qualifie_par_id | Réservations / planning / opérations |
| GET | `/api/notifications/` | Notifications du destinataire connecté | Destinataire uniquement | — ; query : page | count, next, previous, results | Dashboard / notifications / statistiques |
| POST | `/api/notifications/{pk}/lire/` | Marquer sa notification lue | Destinataire uniquement | {} | id, reservation_id, indisponibilite_id, code, message, motif, created_at, lu_le, proposition | Dashboard / notifications / statistiques |
| GET | `/api/statistiques/` | Compteurs réels dans le périmètre autorisé | Compte actif, périmètre de réservations autorisé | — ; query : statut, huilerie_id, debut_apres, debut_avant, fin_apres | {reservations,par_statut,operations_terminees,quantite_traitee_kg,huileries_actives_accessibles,provenance} | Dashboard / notifications / statistiques |
| GET | `/api/indicateurs/` | Indicateurs de période dans le périmètre autorisé | Compte actif, périmètre de réservations autorisé | — ; query : debut, fin, huilerie_id, inclure_fictives | Compteurs + {periode,inclure_fictives,provenance,durees,occupation,pannes} | Dashboard / notifications / statistiques |
| GET | `/api/predictions/etat/` | Historique et évaluations : administrateur uniquement | Administrateur métier / superutilisateur | — | {production,historique,derniere_evaluation_reelle,derniere_simulation} | Dashboard / notifications / statistiques |
| POST | `/api/predictions/operations/{pk}/qualifier/` | Qualifier la provenance : administrateur uniquement | Administrateur métier / superutilisateur | origine_donnees, motif | {operation_id,origine_donnees,qualifie_le,qualifie_par_id} | Réservations / planning / opérations |

Le contrat décrit **57 opérations sur 47 chemins**, auxquelles s’ajoute
`GET /api/schema/`, public, renvoyant `{openapi,info,paths,components}`.
`/admin/` est l’interface HTML Django, pas une seconde API REST.
Les objets de listes sont détaillés par les serializers nommés dans `docs/api.md`.
Les valeurs de coordonnées et de distances absentes restent nulles.

## Phase 2 : frontend inspecté avant modifications

| Page / fonction | État constaté | API existante | Travail prévu |
| --- | --- | --- | --- |
| Accueil | Premium trilingue, vraie carte, CTA publics | Catalogue | Conserver branding et contenu |
| Recherche | Fonctionnelle, disponibilités et recommandations | Catalogue, proches, disponibilité, calendrier, recommandations | Ajouter accès à la fiche publique |
| Fiche publique | Route absente ; panneau dans la recherche seulement | GET huileries/{pk} | Créer /huileries/:id avec panneau réutilisé |
| Connexion / inscription | Dialogue partagé, pas de pages | Session, connexion, inscription | Deux pages dédiées, confirmation du mot de passe, champs déjà acceptés |
| Routing privé | Écrans protégés localement, pas de retour authentifié | Session et profil | Guards et retour interne validé ; 403/404 explicites |
| Dashboard | Composant commun, navigation horizontale | Statistiques, indicateurs, notifications | Layout réutilisable, espaces par rôle, prochain rendez-vous |
| Propriétaire / agent | Gestion locale et opérations connectées | Gestion, réservations, opérations | Réutiliser les formulaires et droits serveur |
| Administrateur | Annuaire, indicateurs et prédictions déjà connectés | Utilisateurs, statistiques, prédictions | Intégrer au layout ; respecter is_administrator/can_access_admin |
| Profil | PATCH existant, pas de changement de mot de passe dans React | Profil et mot-de-passe | Exposer le changement protégé existant |
| HTTP | Client fetch centralisé + services typés, proxy configurable | Toutes API consommées par domaines | Conserver same-origin, CSRF et annulation ; éviter JWT/CORS inutiles |
| Cache | Clés privées par utilisateur, purge à connexion/déconnexion | TanStack Query | Préserver le cloisonnement et traiter perte de session |
| Langues | Neuf domaines FR/AR/EN, RTL, formulaires existants | Accept-Language | Traduire tous les nouveaux écrans et garder le choix d’affichage |

Aucune donnée métier mockée trouvée dans les pages de production. Les mocks sont
limités aux tests ; le scénario local et les visuels fictifs sont explicitement
étiquetés. La scène Three.js non montée n’est pas réécrite pour cette mission.
Les routes existantes et formulaires métier seront conservés pour éviter une
réorganisation coûteuse sans bénéfice. Les nouveaux modules sépareront accès,
layouts et pages d’authentification.
