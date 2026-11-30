# Architecture ZitouNet — Django MVT

Ce document décrit l’architecture du projet pour une présentation académique
(Model – View – Template) et explique le rôle de l’API / du frontend React.

## 1. Structure générale

```
ZitouNet/
├── backend/                 # Projet Django
│   ├── manage.py
│   ├── config/              # Settings, URLs racines, WSGI/ASGI
│   ├── accounts/            # Utilisateurs, auth MVT + API
│   ├── mills/               # Huileries, lignes, horaires, géolocalisation
│   ├── bookings/            # Réservations, opérations, notifications
│   ├── predictions/         # Estimation / évaluation de durée
│   ├── core/                # Utilitaires partagés (pas une app métier)
│   ├── templates/           # Templates globaux (base.html, accueil)
│   └── static/css/mvt.css   # Styles de la couche HTML MVT
├── frontend/                # SPA React (interface riche, hors MVT Django)
├── docs/
└── scripts/                 # Qualité, tests PostgreSQL/PostGIS
```

## 2. Applications Django

| Application | Rôle |
|---|---|
| **accounts** | Utilisateur personnalisé, rôles, inscription, connexion, profil |
| **mills** | Catalogue d’huileries, lignes, plages, pannes, membres, carte |
| **bookings** | Cycle de vie des réservations, trituration, notifications, stats |
| **predictions** | Formule de durée et évaluations expérimentales |
| **config** | Configuration du projet |
| **core** | Bibliothèque partagée (auth API, validation, helpers MVT) — pas dans `INSTALLED_APPS` comme app métier |

## 3. Architecture MVT

ZitouNet expose **deux surfaces** sur le même backend Django :

1. **Couche MVT HTML** (conforme au cours) : formulaires Django + vues + templates.
2. **API REST** (DRF) consommée par la SPA React pour l’interface premium.

```
Navigateur HTML  →  URL web  →  View (views.py)  →  Model / Service  →  Template HTML
SPA React        →  URL /api →  APIView (api.py) →  Model / Service  →  JSON
```

Les **services métier** (`services.py`) restent la source de vérité : les vues MVT
et les vues API appellent les mêmes fonctions (création de réservation, transitions, etc.).

### 3.1 Model

Responsabilités :
- Représenter le domaine (User, Huilerie, Reservation, …)
- Relations (FK, OneToOne, membres locaux)
- Contraintes SQL (unicité email, non-chevauchement de créneaux via ExclusionConstraint PostGIS/Postgres)

Les règles complexes (transitions, disponibilités, permissions) vivent dans les
**services**, pas dans les templates.

### 3.2 View

Deux familles :
- **`views.py` + `web_urls.py`** : vues fonctionnelles HTML (`render`, `redirect`, messages)
- **`api.py` (+ `management_api.py`)** : adaptateurs HTTP JSON pour React

Les vues :
- reçoivent la requête ;
- valident via **forms** (MVT) ou **serializers** (API) ;
- appellent les services ;
- renvoient un template ou du JSON.

### 3.3 Template

- `templates/base.html` : layout commun, navigation, messages
- Templates par app : `accounts/`, `mills/`, `bookings/`
- Templates email : activation, reset mot de passe, notifications

Les templates affichent les données et les formulaires ; ils ne contiennent pas
la logique métier.

> **Important :** le frontend React **n’est pas** le « T » de MVT. React est un
> client séparé. Le T Django = fichiers HTML du moteur de templates Django.

## 4. Fonctionnement des URLs

| Préfixe | Couche |
|---|---|
| `/` , `/connexion/`, `/inscription/`, `/profil/`, `/tableau-de-bord/` | MVT accounts |
| `/huileries/` | MVT mills |
| `/reservations/` | MVT bookings |
| `/api/auth/`, `/api/huileries/`, `/api/…` | API REST |
| `/admin/` | Administration Django |

## 5. Relations principales entre modèles

```
User (role: agriculteur | proprietaire | agent | admin)
  ├── Huilerie (proprietaire)
  │     ├── HuilerieMembre (utilisateur, role_local)
  │     ├── LigneTrituration
  │     │     ├── Reservation → HistoriqueReservation
  │     │     │              → OperationTrituration
  │     │     │              → NotificationReservation
  │     │     └── Indisponibilite
  │     └── PlageOuverture
  └── Reservation (agriculteur)
```

## 6. Parcours d’une requête MVT (exemple)

1. L’agriculteur ouvre `/huileries/12/`
2. `mills.views.mill_detail` charge le modèle `Huilerie`
3. Il soumet le formulaire `ReservationCreateForm`
4. La vue appelle `bookings.services.creer_reservation`
5. Le service crée `Reservation` + historique + notification
6. Redirection vers `/reservations/<id>/` (template `booking_detail.html`)

## 7. Rôles et fonctionnalités

| Rôle | Capacités principales |
|---|---|
| Agriculteur | Inscription, réservation, annulation / replanification de ses demandes |
| Propriétaire | Gestion d’huilerie, confirmation / refus, équipe |
| Agent | Opérations (démarrer / terminer), signalement selon habilitation |
| Admin | Supervision globale, admin Django, qualification des opérations |

Fonctionnalités couvertes en MVT HTML : accueil, auth, profil, catalogue,
création de réservation, liste / détail, actions (confirmer, refuser, annuler,
replanifier, démarrer, terminer).

Fonctionnalités avancées surtout via API + React : carte Leaflet, recommandations
géographiques, espace de gestion complet, planning riche, i18n UI complète.

## 8. Choix architecturaux

1. **Ne pas réécrire React en Django templates** : l’API et la SPA restent
   opérationnelles ; la couche MVT démontre clairement Model / View / Template.
2. **Services partagés** : une seule logique métier pour HTML et JSON.
3. **Admin complété** : tous les modèles métier sont enregistrés.
4. **Migrations préservées** : aucun déplacement destructif d’applications.
5. **Sécurité** : CSRF actif (JSON pour `/api/`, page HTML pour les forms MVT),
   sessions, permissions revalidées dans les services.

## 9. Lancer la démonstration MVT

```bash
cd backend
../.venv/bin/python manage.py runserver
```

Ouvrir `http://127.0.0.1:8000/` (HTML Django).

Pour l’interface React (optionnelle) :

```bash
cd frontend && npm run dev
```
