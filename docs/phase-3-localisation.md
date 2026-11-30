# PHASE 3 — Localisation PostGIS et carte multilingue

## Objectif

Localiser les huileries, rechercher celles d'un gouvernorat ou dans un rayon,
et proposer une carte React connectée aux données et aux disponibilités réelles.

## Analyse de l'existant et installation

La phase 2 ne comportait ni champ GPS, ni API métier, ni frontend. PostGIS,
GDAL et PROJ étaient absents. L'installation a été autorisée dans la conversation.
La tentative automatisée `sudo -n` a échoué car une saisie locale de mot de passe
était requise ; l'installation et l'activation ont ensuite été effectuées par
l'utilisatrice dans son terminal et vérifiées par l'agent.

Versions vérifiées : PostgreSQL 16, PostGIS 3.4.2, GEOS 3.12.1, GDAL 3.8.4,
PROJ 9.4.0. L'extension fonctionne dans `zitounet`. Le compte applicatif conserve
ses droits : ni superutilisateur, ni autorisation de créer des bases.

## Explication

Une adresse est un texte ; un point GPS permet des recherches géographiques.
Le champ ajouté est `PointField(srid=4326, geography=True, null=True, blank=True)`.
Le SRID 4326 représente les coordonnées WGS84 ; `geography=True` permet les
calculs de distance en unités métriques. Voir les [champs GeoDjango](https://docs.djangoproject.com/en/5.2/ref/contrib/gis/model-api/).

L'ordre est explicitement **longitude, latitude** pour `Point(x, y)` et pour
GeoJSON. Les tableaux de centrage Leaflet utilisent **latitude, longitude**.
Le code conserve des noms explicites et effectue cette conversion uniquement
à l'entrée de Leaflet.

Exemple fictif à Sfax : `Point(10.76, 34.74, srid=4326)`. Ces coordonnées ne
représentent pas une véritable huilerie identifiée par le projet.

`ST_DWithin` sélectionne les points dans le rayon et `ST_Distance` produit la
distance servant au tri. Un index spatial GiST est présent. Les distances
sont géographiques, sans estimation du temps de trajet routier.

## Implémentation backend

- Champ facultatif `Huilerie.position` : aucune coordonnée n'est inventée pour
  une huilerie existante. La migration ajoute le champ sans recréer les tables.
- Activation du backend PostGIS et de `django.contrib.gis` dans la configuration.
- Validation des nombres finis, longitude dans `[-180, 180]`, latitude dans
  `[-90, 90]`. Les booléens et coordonnées hors limites sont refusés plutôt
  que convertis silencieusement.
- Rayon strictement positif, limité à 500 km ; valeur par défaut 50 km.
- Recherche par nom de gouvernorat existant, sans distinction de casse.
  Les noms propres ne sont pas traduits ou normalisés arbitrairement.
- Huileries actives uniquement dans l'API publique. Le service interne permet
  une consultation des huileries inactives dans le périmètre de gestion autorisé.
- Modification du point GPS réservée au propriétaire, gestionnaire local actif
  ou administrateur ; mêmes verrous d'huilerie que les autres services.
- Capacités cumulées et nombre de lignes actives calculés en base, distincts
  d'une disponibilité de créneau.
- Les huileries sans GPS restent dans le catalogue, mais n'apparaissent pas
  dans une recherche par rayon ou comme marqueur sur la carte.
- La position de recherche n'est enregistrée dans aucun modèle utilisateur.

### API minimale nécessaire à la carte

| Méthode et route | Utilisation et autorisation |
| --- | --- |
| `GET /api/huileries/` | Catalogue public paginé, filtre facultatif `gouvernorat` |
| `POST /api/huileries/proches/` | Recherche publique par `longitude`, `latitude`, `rayon_km`, `gouvernorat` facultatif |
| `GET /api/huileries/<id>/` | Détail public d'une huilerie active |
| `PATCH /api/huileries/<id>/localisation/` | Modification authentifiée et autorisée du point GPS |
| `POST /api/huileries/<id>/disponibilite/` | Vérification publique par `quantite_kg` et `debut_prevu` avec fuseau explicite |

La pagination est de 20 huileries par page ; `page` est un paramètre d'URL.
Les coordonnées de recherche sont dans le corps POST pour éviter leur présence
dans les URL et les liens de pagination. La réponse de proximité porte
`Cache-Control: no-store`. Le serveur de développement ne journalise pas le
corps de ces requêtes par défaut.

Les endpoints publics POST sont des recherches accessibles sans session ; ils
ne créent aucune réservation. La vérification de disponibilité peut expirer
une ancienne demande échue, conformément au moteur métier. Le PATCH de localisation
utilise une session Django et exige le jeton CSRF pour une véritable session navigateur.

Les erreurs ont un objet `errors` avec messages traduits et codes stables :

```json
{"errors": {"debut_prevu": [{"message": "Le créneau doit être dans le futur.", "code": "past_slot"}]}}
```

`Accept-Language` pilote les messages. Les réponses publiques ne contiennent
ni réservations, ni identités d'agriculteurs, ni identifiants de propriétaire.
L'API complète d'authentification et de gestion appartient à la phase 5.

## Implémentation frontend

Application locale React/TypeScript/Vite dans `frontend`, avec React Router,
TanStack Query, React Leaflet et react-i18next. La route `/huileries` présente :

- Carte centrée sur la Tunisie et marqueurs des huileries renvoyées par la page courante.
- Liste paginée : nom, adresse, gouvernorat, capacité, statut actif, distance
  lorsqu'un point de recherche a été fourni.
- Filtre par gouvernorat et rayon ; coordonnées manuelles ou point choisi sur la carte.
- Géolocalisation demandée uniquement au clic sur « Utiliser ma position ».
  Un refus laisse disponibles la saisie manuelle et le choix sur la carte.
- Consultation d'un créneau pour une quantité et une heure souhaitées, en
  utilisant le véritable moteur backend. Le résultat n'est jamais présenté
  comme une réservation enregistrée.
- États de chargement, erreur, liste vide, réessai et fond de carte indisponible.

Le fond utilise les tuiles OpenStreetMap avec attribution visible, URL configurable,
référent HTTP et cache navigateur conservés. Aucun téléchargement en masse,
mode hors ligne ou préchargement territorial n'est ajouté. Voir la
[politique des tuiles OpenStreetMap](https://operations.osmfoundation.org/policies/tiles/).

Les composants de la carte sont chargés à la demande pour limiter le JavaScript
initial. Le proxy Vite envoie `/api` vers Django, par défaut sur le port 8000.
`ZITOUNET_API_TARGET` permet un autre backend local sans modifier le code.
Le frontend et le backend restent dans le dépôt local ; aucun site n'est publié.

### Trois langues dès cette interface

65 clés par langue, réparties en `common.json`, `mills.json`, `bookings.json`.
Le français est la langue de repli ; la première visite détecte une langue de
navigateur prise en charge, puis le choix explicite mémorisé devient prioritaire.
Seule la préférence `zitounet.language` est conservée dans `localStorage`.
Les coordonnées ne sont pas persistées et les anciennes recherches quittent
le cache mémoire dès qu'elles ne sont plus utilisées.

Le changement de langue est immédiat : `lang`, `dir`, textes et en-têtes API
sont actualisés. En arabe, les propriétés CSS logiques, contrôles de zoom et
fenêtres cartographiques suivent le RTL. Les coordonnées et la saisie technique
de date conservent une direction LTR. Les noms saisis dans la base et libellés
du fond OpenStreetMap restent leurs contenus d'origine.

Dates et nombres sont affichés via `Intl` ; les rendez-vous utilisent
`Africa/Tunis`, même si le navigateur est dans un autre fuseau. La date locale
du formulaire est convertie en instant ISO avec fuseau avant l'envoi.
La préférence linguistique du profil connecté sera ajoutée avec l'API de profil.

## Fichiers créés ou modifiés

- `backend/mills/models.py`, `migrations/0004_huilerie_position.py` : champ et migration.
- `backend/mills/coordinates.py` : validation GPS/rayon indépendante des bibliothèques natives.
- `backend/mills/geography.py` : création du point, localisation autorisée, recherches.
- `backend/mills/serializers.py`, `api.py`, `urls.py` : API de la carte.
- `backend/mills/tests_coordinates.py`, `tests_geography.py` : validations, SQL géographique et HTTP.
- `backend/core/api.py` : erreurs cohérentes Django/DRF.
- `backend/config/settings.py`, `config/urls.py` : PostGIS et branchement API.
- `backend/bookings/management/commands/seed_demo.py`, `bookings/tests.py` : option `--localiser` et test.
- `backend/locale/{fr,ar,en}/LC_MESSAGES/django.po` et `.mo` : cinq messages ajoutés,
  soit 90 messages applicatifs par catalogue.
- `scripts/test_postgres.py` : vérification de la présence de l'extension système PostGIS.
- `frontend/package.json`, `package-lock.json`, `tsconfig.json`, `vite.config.ts`,
  `index.html`, `.env.example` : environnement reproductible.
- `frontend/src/{main.tsx,App.tsx,MillMap.tsx,AvailabilityPanel.tsx,api.ts,types.ts,format.ts,i18n.ts,styles.css}` : interface.
- `frontend/src/locales/{fr,ar,en}/{common,mills,bookings}.json` : traductions.
- `frontend/src/{App.test.tsx,i18n.test.ts,test/setup.ts}` : tests d'interface.
- `frontend/README.md`, `README.md`, documents de phase 3 : lancement et compte rendu.

## Vérifications exécutées et résultats

```bash
# Racine : PostgreSQL/PostGIS privé temporaire, aucune base existante supprimée.
.venv/bin/python scripts/test_postgres.py test --noinput -v 1

# Depuis frontend
npm test
npm run build
npm ls --depth=0
```

- **125 tests backend réussis**, dont distances réelles PostGIS, rayon, tri,
  index GiST, bornes GPS, permissions, CSRF, pagination et langues des API.
- **12 tests frontend réussis** : données API simulées uniquement dans les tests,
  langue/RTL/LTR, contrôles Leaflet et attribution arabe, consentement, refus GPS,
  erreurs, cohérence des catalogues, dates tunisiennes et consultation d'un créneau.
- Compilation TypeScript et build Vite réussis. Découpage de la carte : environ
  156 ko minifiés chargés séparément ; aucun avertissement de gros bloc final.
- `manage.py check`, `makemigrations --check --dry-run` et `pip check` réussis.
- Migration appliquée dans `zitounet`, point de type `geography(Point,4326)` vérifié.
  Les trois contraintes originales de réservation sont conservées.
- Vérification HTTP réelle avec deux serveurs locaux temporaires : page React,
  catalogue par proxy dans les trois langues, recherche PostGIS et disponibilité
  de 105 minutes pour 1 500 kg. Aucun appel aux tuiles externes n'est nécessaire
  pour cette vérification HTTP. Les serveurs de contrôle sont arrêtés ensuite.

Les premiers échecs observés concernaient une comparaison trop stricte de la
représentation SQL de l'index et la normalisation des espaces de milliers dans
un test DOM. Les contrôles ont été corrigés pour vérifier les propriétés réelles.
La compilation a aussi corrigé un accès Node inutile dans la configuration Vite.

L'installation npm 10 a rencontré une erreur interne `edgesOut`. Les dépendances
ont été installées avec npm 11.6.2 exécuté temporairement par `npx`, sans mise
à niveau globale. Versions exactes et fichier de verrouillage sont conservés.
Le résultat d'installation indiquait zéro vulnérabilité connue à cet instant.

## Données de démonstration et limites de vérification

La base existante contenait zéro huilerie avant la migration. Un scénario
explicitement fictif `[DÉMO]` a ensuite été créé pour le **17 octobre 2026** :
point approximatif à Sfax, ligne de 1 000 kg/h, plage de démonstration et demande
de 1 500 kg. Deux appels successifs n'ont créé aucun doublon. Les comptes de
démonstration n'ont pas de mot de passe utilisable. Ces données ne représentent
ni une vraie huilerie ni une activité réelle.

Les tests DOM ne remplacent pas une inspection visuelle dans un navigateur.
Aucune capture ou vérification visuelle complète sur mobile n'a été réalisée.
Le dialogue natif de permission GPS et le calendrier natif dépendent aussi du
navigateur ; leurs interactions sont simulées dans les tests. Les autorisations
réelles et le rendu final doivent encore être examinés lors d'une démonstration navigateur.

## Résultat, apprentissage et prochaine étape

La carte, le catalogue géographique et la vérification d'un créneau sont reliés
au backend réel. La chaîne est : React → API DRF → services → PostgreSQL/PostGIS.
Le frontend affiche le résultat ; le backend reste responsable des permissions,
distances et règles de réservation.

Prochaine étape : phase 4, moteur de recommandation déterministe. Il utilisera
la proximité et les créneaux réellement vérifiés pour proposer une autre
huilerie, sans confondre distance géographique et durée de trajet.
