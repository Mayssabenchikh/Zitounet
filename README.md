# ZitouNet

Plateforme de réservation de créneaux de trituration dans les huileries tunisiennes.

Stack : **Django 5.2 + PostGIS** (API) et **React + Vite** (interface FR / AR / EN).

## Prérequis

- Python **3.12+**
- Node.js **^20.19** ou **>=22.12** et npm
- PostgreSQL **16** avec extension **PostGIS**
- Bibliothèques géo : `binutils`, `libproj-dev`, `gdal-bin` (Debian/Ubuntu)

```bash
# Exemple Debian/Ubuntu
sudo apt-get update
sudo apt-get install postgresql-16 postgresql-16-postgis-3 postgresql-16-postgis-3-scripts \
  binutils libproj-dev gdal-bin
```

## Cloner et installer

```bash
git clone <url-du-depot> ZitouNet
cd ZitouNet
```

### 1. Base PostgreSQL / PostGIS

```bash
sudo -u postgres psql <<'SQL'
CREATE USER zitounet_user WITH PASSWORD 'motdepasse_local';
CREATE DATABASE zitounet OWNER zitounet_user;
\c zitounet
CREATE EXTENSION IF NOT EXISTS postgis;
GRANT ALL ON SCHEMA public TO zitounet_user;
SQL
```

Adaptez le mot de passe et le nom de base si besoin.

### 2. Backend

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r backend/requirements.txt

cp backend/.env.example backend/.env
# Éditer backend/.env : DJANGO_SECRET_KEY, DB_PASSWORD, etc.
```

Variables minimales dans `backend/.env` :

| Variable | Rôle |
|---|---|
| `DJANGO_SECRET_KEY` | Clé secrète locale |
| `DB_NAME` / `DB_USER` / `DB_PASSWORD` | Connexion PostgreSQL |
| `DB_HOST` / `DB_PORT` | `127.0.0.1` / `5432` par défaut |
| `ZITOUNET_FRONTEND_URL` | `http://127.0.0.1:5173` |
| `EMAIL_BACKEND` | Console par défaut (liens d’activation dans le terminal Django) |

```bash
cd backend
../.venv/bin/python manage.py migrate
../.venv/bin/python manage.py createsuperuser
../.venv/bin/python manage.py runserver
```

API / admin : `http://127.0.0.1:8000/`  
OpenAPI : `http://127.0.0.1:8000/api/schema/`

### 3. Frontend

Dans un second terminal :

```bash
cd frontend
npm ci
npm run dev
```

Interface : `http://127.0.0.1:5173/`  
Le proxy Vite relaie `/api`, `/admin` et `/static` vers Django (`:8000`).

## Tester rapidement

1. Ouvrir `http://127.0.0.1:5173/`
2. S’inscrire (`/inscription`) en agriculteur ou propriétaire, puis activer le compte via le lien affiché dans le terminal Django
3. Ou se connecter avec le superutilisateur créé, puis créer d’autres comptes depuis `/admin`
4. Parcourir la carte `/huileries`, demander un créneau, consulter `/reservations`

Données de démo (optionnel, comptes avec mot de passe inutilisable) :

```bash
cd backend
../.venv/bin/python manage.py seed_demo --date 2027-01-15 --localiser
```

## Lancer les tests

Depuis la racine (base de **test temporaire** PostGIS, pas la base de développement) :

```bash
# Traductions + tests React + build + suite Django/PostGIS
.venv/bin/python scripts/check_quality.py

# Idem + parcours Chrome/Chromium réel
.venv/bin/python scripts/check_quality.py --browser
```

Séparé :

```bash
# Backend seul
.venv/bin/python scripts/test_postgres.py test --noinput -v 1

# Frontend seul
cd frontend && npm test && npm run build
```

## Structure

```
ZitouNet/
├── backend/          # Django, API REST, GeoDjango/PostGIS
├── frontend/         # React (Vite), i18n FR/AR/EN
└── scripts/          # Qualité, tests PostgreSQL isolés, parcours navigateur
```

## Rôles (aperçu)

| Rôle | Accès principal |
|---|---|
| Agriculteur | Demande / suivi de créneaux |
| Propriétaire | Gestion d’huilerie(s), confirmation des demandes |
| Agent | Opérations sur les lignes autorisées |
| Administrateur | Supervision, annuaire, Django Admin |

Après connexion, l’espace métier est sous `/app/...` (agriculteur, propriétaire, agent, admin).
