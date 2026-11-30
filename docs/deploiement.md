# Configuration de déploiement

## PostgreSQL local

Sur l'environnement actuellement installé, PostgreSQL 16 et les paquets
PostGIS 3 sont présents, mais le cluster `16/main` est arrêté. Son démarrage
nécessite un compte autorisé sur la machine :

```bash
sudo pg_ctlcluster 16 main start
pg_isready
pg_lsclusters
```

Les paramètres de connexion applicatifs restent dans `backend/.env`. Ne pas
copier `.env.example` par-dessus ce fichier. Les migrations s'exécutent après
vérification du nom de la base et du compte configurés, depuis `backend/` :

```bash
../.venv/bin/python manage.py check
../.venv/bin/python manage.py makemigrations --check --dry-run
../.venv/bin/python manage.py showmigrations --plan
../.venv/bin/python manage.py migrate
```

Pour vérifier la suite sans utiliser cette base, lancer le script isolé depuis
la racine. Il crée et détruit un cluster de test temporaire sous `/tmp` :

```bash
.venv/bin/python scripts/test_postgres.py test --noinput -v 1
```

## Production HTTPS

`backend/config/settings.py` conserve des valeurs locales compatibles avec Vite.
Avant un déploiement, configurer au minimum les variables suivantes dans le
gestionnaire de secrets du service, pas dans le frontend :

```dotenv
DJANGO_DEBUG=False
DJANGO_SECRET_KEY=<secret aleatoire long fourni par le gestionnaire de secrets>
DJANGO_ALLOWED_HOSTS=api.example.tn
DJANGO_SECURE_COOKIES=True
DJANGO_SECURE_SSL_REDIRECT=True
DJANGO_CSRF_TRUSTED_ORIGINS=https://app.example.tn,https://api.example.tn
ZITOUNET_FRONTEND_URL=https://app.example.tn
```

Le démarrage refuse une clé de moins de 50 caractères ou une liste `ALLOWED_HOSTS`
vide en mode production. Configurer `DJANGO_TRUST_X_FORWARDED_PROTO=True` seulement
si le proxy de confiance remplace toujours cet en-tête. Les réglages HSTS restent
à zéro par défaut : activer `DJANGO_HSTS_SECONDS` seulement après vérification
du HTTPS sur tous les sous-domaines concernés. Le contrôle `check --deploy` est
obligatoire avec les vraies valeurs de déploiement.

L'envoi SMTP a un délai maximal de 10 secondes. Un test avec le backend email en
mémoire ne prouve pas l'authentification ni la délivrabilité du fournisseur. Les
secrets SMTP ne doivent jamais être préfixés `VITE_` ni copiés dans un fichier
versionné. Gmail API/OAuth n'est pas intégré ; la documentation email décrit
l'option Gmail SMTP par mot de passe d'application.
