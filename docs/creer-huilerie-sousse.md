# Créer une huilerie réelle à Sousse — guide pas à pas

Ce guide explique **comment vous créez vous-même** une huilerie à Sousse, puis comment
rendre des créneaux réservables. Aucune commande technique n’est obligatoire :
tout se fait dans l’interface React avec un compte **propriétaire**.

## Principe à retenir

Dans ZitouNet, on ne « crée » pas une liste de créneaux un par un.

1. Vous créez l’**huilerie**.
2. Vous ajoutez au moins une **ligne de trituration** (capacité kg/h).
3. Vous définissez des **plages d’ouverture** (horaires).
4. L’agriculteur vérifie une **quantité + heure** : le système calcule alors un
   créneau disponible à partir de vos horaires et de la capacité de la ligne.

---

## Prérequis

- Frontend et backend démarrés (comme d’habitude pour travailler sur ZitouNet).
- Un compte avec le rôle **propriétaire**, actif (exemple local : `mayssaabd9@gmail.com`).
- Navigateur ouvert sur l’app React (en général `http://127.0.0.1:5173`).

---

## Étape 1 — Se connecter en propriétaire

1. Ouvrir `/connexion`.
2. Se connecter avec le compte **propriétaire**.
3. Vérifier l’atterrissage sur `/app/proprietaire` (vue d’ensemble).
4. Dans la sidebar, confirmer le rôle **Propriétaire**.

---

## Étape 2 — Créer l’huilerie à Sousse

1. Aller dans **Gestion des huileries** : `/gestion`.
2. Cliquer sur **Nouvelle huilerie** (ou libellé équivalent).
3. Remplir le formulaire, par exemple :

| Champ | Exemple |
|---|---|
| Nom | `Huilerie El Wifak Sousse` |
| Adresse | `Route de Msaken, Sousse` |
| Gouvernorat | `Sousse` |
| Téléphone | `+21673XXXXXX` |

4. Enregistrer.
5. Vous êtes redirigé vers la fiche `/gestion/<id>`.

### Activer l’huilerie

1. Dans l’onglet **Résumé**, cliquer sur **Modifier**.
2. Mettre le **statut** sur **Active**.
3. Enregistrer.

Sans statut **active**, l’huilerie n’apparaît pas correctement dans le catalogue public.

---

## Étape 3 — Position GPS (carte)

Toujours dans **Résumé** :

1. Remplir **Latitude** et **Longitude** (WGS84).
2. Exemple centre Sousse : latitude `35.8256`, longitude `10.6411`.
3. Enregistrer la localisation.

Astuce : vous pouvez affiner les coordonnées avec OpenStreetMap / Google Maps
(clic droit → coordonnées), puis les coller ici.

---

## Étape 4 — Ajouter une ligne de trituration

1. Onglet **Lignes**.
2. **Nouvelle ligne**.
3. Exemple :

| Champ | Exemple | Rôle |
|---|---|---|
| Nom | `Ligne 1` | Identifiant lisible |
| Capacité (kg/h) | `1200` | Sert au calcul de durée du créneau |
| Tampon (min) | `15` | Pause entre deux passages |

4. Enregistrer.
5. Vérifier que la ligne est **active**.

Sans ligne active, aucun créneau ne peut être proposé.

---

## Étape 5 — Ajouter les horaires (plages d’ouverture)

1. Onglet **Horaires**.
2. **Nouvelle plage**.
3. Exemple pour une journée de récolte :

| Champ | Exemple |
|---|---|
| Début | `2026-12-02T08:00` (heure de Tunisie) |
| Fin | `2026-12-02T17:00` |
| Statut | `Ouverte` |
| Motif | (vide si ouverte) |

4. Enregistrer.
5. Répéter pour chaque jour où l’huilerie travaille (une plage = une journée, ou une demi-journée).

Pour fermer exceptionnellement une période déjà créée : statut **Fermée** + motif.

---

## Étape 6 — (Optionnel) Ajouter un agent

### A. Créer le compte (barre latérale)

1. Dans la **sidebar**, ouvrir **Agents** (`/agents`).
2. Remplir **username** (pas l’email), email, mot de passe (prénom / nom optionnels).
3. Enregistrer : le compte agent est créé **actif**, sans être encore lié à une huilerie.

### B. Rattacher à l’huilerie

1. Ouvrir l’huilerie → onglet **Équipe**.
2. Dans **Rattacher un agent existant**, choisir le **username** dans la liste.
3. Choisir le rôle local (agent / gestionnaire) et les droits panne si besoin.
4. Enregistrer, puis vérifier qu’il apparaît dans **Agents liés** avec son **username**.

L’agent pourra ensuite démarrer / terminer les opérations sur cette huilerie.

---

## Étape 7 — Vérifier qu’un créneau est réservable

1. Se déconnecter, ou ouvrir une fenêtre privée.
2. Se connecter en **agriculteur**.
3. Aller sur `/huileries` (Trouver une huilerie).
4. Filtrer / rechercher **Sousse** ou le nom de l’huilerie.
5. Ouvrir la fiche.
6. Saisir une **quantité estimée** (ex. `1500` kg) et un **début** dans une plage ouverte.
7. Cliquer sur **Vérifier ce créneau**.
8. Si disponible : **Demander ce créneau**.

Côté propriétaire : la demande apparaît dans `/reservations` → confirmer ou refuser.

---

## Checklist rapide

- [ ] Compte propriétaire connecté
- [ ] Huilerie créée (gouvernorat = Sousse)
- [ ] Statut **active**
- [ ] GPS renseigné
- [ ] Au moins 1 ligne **active** avec capacité
- [ ] Au moins 1 plage **ouverte** dans le futur
- [ ] Test agriculteur : vérification de créneau OK

---

## Problèmes fréquents

| Symptôme | Cause probable | Action |
|---|---|---|
| Huilerie invisible dans `/huileries` | Statut pas `active` | Modifier le résumé |
| « Indisponible » à la vérification | Pas d’horaire qui couvre l’heure demandée | Ajouter / corriger une plage |
| Durée absurde ou refus | Capacité ligne trop faible / quantité trop haute | Ajuster capacité ou quantité |
| Pas sur la carte | GPS manquant | Renseigner latitude / longitude |
| Agent ne voit rien | Pas membre de l’huilerie | Onglet Équipe |

---

## Où cliquer (rappel des URLs)

| Action | URL |
|---|---|
| Vue d’ensemble propriétaire | `/app/proprietaire` |
| Liste / création huileries | `/gestion` |
| Fiche huilerie | `/gestion/<id>` |
| Lignes | `/gestion/<id>?section=lines` |
| Horaires | `/gestion/<id>?section=openings` |
| Équipe | `/gestion/<id>?section=team` |
| Catalogue public | `/huileries` |
| Réservations reçues | `/reservations` |
