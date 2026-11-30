# Phase 3 — Historique des prérequis géographiques

Ce document conserve le plan présenté avant l'autorisation d'installation.
L'autorisation a ensuite été donnée, l'installation effectuée localement par
l'utilisatrice et ses résultats vérifiés. PostGIS et GeoDjango sont désormais
activés ; voir le [rapport de phase 3](phase-3-localisation.md).

## Vérifications réalisées

- Les paquets PostGIS pour PostgreSQL 16 ne sont pas installés.
- GDAL, GEOS et PROJ n'étaient pas détectés pendant l'audit initial ; les paquets
  `gdal-bin` et `libproj-dev` sont également absents.
- Les dépôts Ubuntu configurés proposent PostGIS 3.4.2, GDAL 3.8.4 et PROJ 9.4.0.
  Ces versions correspondent aux candidats des index APT consultés ; elles
  peuvent évoluer lors d'une actualisation de ces index.
- Une simulation APT a réussi : 58 nouveaux paquets, 3 mises à niveau de
  dépendances, aucune suppression. Ce n'est pas une installation réelle.

La documentation Django 5.2 recommande sur Debian/Ubuntu
[`binutils libproj-dev gdal-bin`](https://docs.djangoproject.com/en/5.2/ref/contrib/gis/install/geolibs/).
Les paquets PostGIS doivent correspondre à la version PostgreSQL 16 existante ;
voir aussi [l'installation PostGIS](https://docs.djangoproject.com/en/5.2/ref/contrib/gis/install/postgis/).

## Commandes présentées puis exécutées dans le terminal local

```bash
sudo apt-get update
sudo apt-get install binutils libproj-dev gdal-bin postgresql-16-postgis-3 postgresql-16-postgis-3-scripts
```

Ces commandes installent les bibliothèques requises pour charger les géométries,
convertir les coordonnées et calculer les distances dans PostgreSQL. Elles
nécessitent les privilèges système. Aucun serveur PostgreSQL supplémentaire
n'est demandé et aucune suppression de base n'est prévue.

L'extension devra ensuite être activée dans la base existante avec un compte
administratif PostgreSQL, sans donner de privilèges superutilisateur au compte
applicatif :

```bash
sudo -u postgres psql --dbname=zitounet --command='CREATE EXTENSION IF NOT EXISTS postgis;'
```

La disponibilité de ce compte et le résultat seront vérifiés lors de l'exécution.
Aucun mot de passe système ou PostgreSQL ne doit être collé dans le chat.

## Plan d'intégration réalisé en phase 3

1. Vérifier les imports GDAL/GEOS et `PostGIS_Full_Version()`.
2. Adapter le lanceur PostgreSQL isolé aux tests PostGIS.
3. Ajouter GeoDjango et son backend dans la configuration.
4. Ajouter un point géographique facultatif aux huileries avec une migration
   additive, afin de préserver celles qui n'ont pas encore de coordonnées.
5. Valider l'ordre longitude/latitude et les coordonnées ; développer la recherche
   par gouvernorat, distance et rayon avec de véritables tests PostGIS.
6. Connecter ensuite cette recherche à l'API et à la carte multilingue.

L'autorisation d'installation est demandée conformément au cahier des charges :
« demande mon autorisation avant toute installation système ».
