# Activation du compte, emails et configuration Gmail SMTP

## Activation de compte

`POST /api/auth/inscription/` crée un compte inactif et n'ouvre pas de session.
Un lien signé Django est envoyé à l'adresse saisie. Il expire après
`ACCOUNT_ACTIVATION_TIMEOUT` (24 heures par défaut) et ne peut être utilisé
qu'une fois. L'API d'activation est `POST /api/auth/activation/` avec le champ
`token`. Une réutilisation, une adresse modifiée ou un lien expiré est rejeté.

La page `/activation-compte` active le lien reçu et retire le jeton du fragment
de navigation avant l'appel API. En cas de non-réception ou d'expiration, le
formulaire appelle `POST /api/auth/activation/renvoyer/`. La réponse est la même
pour une adresse inconnue, active ou en attente, et cet endpoint est limité à
5 demandes par heure. L'inscription et les deux endpoints anonymes exigent le
jeton CSRF obtenu par `GET /api/auth/session/`.

Depuis `/connexion`, le lien « Mot de passe oublié ? » ouvre
`/mot-de-passe-oublie`. Un compte actif possédant un mot de passe utilisable reçoit
un lien vers `/reinitialiser-mot-de-passe`. La réponse publique reste identique
si l'adresse est inconnue, le compte inactif ou l'envoi SMTP échoue. Une erreur
d'envoi est enregistrée dans les logs Django ; le message affiché ne garantit
donc pas la réception d'un email.

Les emails d'activation, de réinitialisation et des événements de réservation
utilisent une couche commune, des variantes texte et HTML, et sont déclenchés
après validation de la transaction métier. Les emails de réservation couvrent
la demande, la confirmation, le refus, l'annulation, la replanification, la panne,
l'incident, l'alternative et le début/la fin de trituration lorsqu'un destinataire
actif possède une adresse. Les échecs d'envoi ne révèlent ni contenu ni adresse
dans les logs et ne font pas échouer l'opération métier. L'envoi SMTP reste
synchrone avec un délai réseau borné ; un worker asynchrone durable n'est pas
configuré.

## Gmail

Activer la validation en deux étapes du compte expéditeur puis créer un mot de
passe d'application nommé ZitouNet sur <https://myaccount.google.com/apppasswords>.
Voir l'[aide Google](https://support.google.com/accounts/answer/185833?hl=fr) et
les [paramètres SMTP Gmail](https://support.google.com/a/answer/176600?hl=en).

Ajouter ou remplacer ces variables dans `backend/.env`, sans écraser les
paramètres PostgreSQL existants :

```dotenv
EMAIL_BACKEND=django.core.mail.backends.smtp.EmailBackend
EMAIL_HOST=smtp.gmail.com
EMAIL_PORT=587
EMAIL_USE_TLS=True
EMAIL_USE_SSL=False
EMAIL_HOST_USER=tonadresse@gmail.com
EMAIL_HOST_PASSWORD=mot_de_passe_application
DEFAULT_FROM_EMAIL="ZitouNet <tonadresse@gmail.com>"
ZITOUNET_FRONTEND_URL=http://127.0.0.1:5173
PASSWORD_RESET_TIMEOUT=3600
ACCOUNT_ACTIVATION_TIMEOUT=86400
```

Remplacer les deux adresses par la même adresse Gmail complète. Copier le mot
de passe d'application Google sans les espaces dans `EMAIL_HOST_PASSWORD`.
`ZITOUNET_FRONTEND_URL` doit correspondre à l'origine réellement affichée par
Vite (protocole, hôte, port), sans chemin. En production, utiliser l'origine
HTTPS publique du frontend. Ces variables sont lues uniquement par Django ;
elles ne doivent pas devenir des variables `VITE_*`.

Redémarrer le backend après modification :

```bash
cd /home/mayssa/ZitouNet/backend
../.venv/bin/python manage.py runserver
```

Puis ouvrir Login, demander un lien avec l'adresse email d'un compte ZitouNet
actif existant, consulter sa boîte de réception et choisir un nouveau mot de
passe. Se reconnecter avec le nom d'utilisateur et le nouveau mot de passe.
Si aucun email n'arrive, vérifier les spams et les logs du terminal Django.
Un refus SMTP d'authentification nécessite de vérifier l'adresse expéditeur et
le mot de passe d'application Google.

Pour tester localement sans envoi réel, le backend console de Django reste
disponible : `EMAIL_BACKEND=django.core.mail.backends.console.EmailBackend`.
Le lien apparaît alors dans le terminal Django et l'interface l'indique.

Cette configuration utilise Gmail SMTP avec un mot de passe d'application ;
elle n'intègre pas Gmail API/OAuth. Les identifiants réels ne sont ni inclus dans
le dépôt ni validés par les tests. Pour les tests, utiliser le backend email en
mémoire ; en développement, le backend console affiche les liens dans le terminal.

## Contrat et protections

Les deux POST anonymes exigent le cookie et l'en-tête CSRF obtenus par
`GET /api/auth/session/` :

| Route | Corps JSON | Limite par adresse IP |
| --- | --- | --- |
| `/api/auth/mot-de-passe-oublie/` | `email` | 5/heure |
| `/api/auth/reinitialiser-mot-de-passe/` | `uid`, `token`, `new_password`, `confirmation` | 20/heure |

Les champs supplémentaires sont refusés. Les réponses ne sont pas mises en
cache. Le lien est construit depuis l'origine configurée, jamais depuis
l'en-tête Host. Les jetons Django expirent après `PASSWORD_RESET_TIMEOUT`
secondes (une heure par défaut) et deviennent invalides après utilisation.
Le verrouillage PostgreSQL empêche deux confirmations concurrentes du même
jeton. Le nouveau mot de passe passe par les validateurs Django ; les anciennes
sessions sont invalidées et aucune connexion automatique n'est créée.

Le jeton est transmis dans le fragment du lien email, puis retiré de l'URL
avec remplacement de l'entrée d'historique. Il reste seulement en mémoire de
la page jusqu'au POST de confirmation. Il n'est ni stocké dans localStorage ou
sessionStorage, ni envoyé dans les paramètres HTTP. Après un rafraîchissement
de cette page, rouvrir le lien reçu par email. Les emails et les deux écrans
sont traduits en français, arabe et anglais.

Les tests API utilisent exclusivement une boîte email en mémoire et une base
PostgreSQL temporaire. Ils couvrent expiration, usage unique, concurrence,
validation, CSRF, limites de requêtes, origine du lien, panne d'envoi et
invalidation des sessions. Les tests React couvrent le lien Login, les requêtes
CSRF, les erreurs, le retrait du fragment, l'absence de persistance des secrets
et le basculement arabe RTL/anglais. La réception réelle Gmail dépend de la
configuration locale et n'est pas simulée comme une validation SMTP.

Vérification du 18 octobre 2026 : `scripts/check_quality.py --browser` réussit
avec 254 tests backend (dont les 11 nouveaux tests de récupération), 76 tests
frontend (dont les 7 nouveaux tests de ce parcours), TypeScript et build Vite.
Le parcours Chrome existant des quatre rôles reste validé ; les écrans de
récupération sont couverts ici par React et l'API par les tests PostgreSQL.
