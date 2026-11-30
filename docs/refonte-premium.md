# Refonte premium de ZitouNet

## Objectif et périmètre

La refonte suit le brief « Mediterranean Olive Heritage × Modern AgriTech »
et la composition de `frontend/ZitouNet_Frontend_Assets_Premium/reference/homepage-reference.png`.
Elle adapte le projet React existant, sans modification du code Django, du
contrat des API ou des données PostgreSQL.

La palette olive, vert profond, crème, ocre et terre cuite est conservée. Les
titres utilisent une serif système, les textes une sans-serif, et l'arabe ses
polices de repli existantes. Aucune dépendance ni police distante n'a été ajoutée.

## Assets intégrés

Les **19 fichiers** des dossiers `branding`, `hero`, `photos`, `illustrations`
et `decorations` sont copiés dans `frontend/public/assets/`. Leurs empreintes
SHA-256 correspondent aux originaux : aucune image fournie n'a été retouchée.
La capture de référence reste une référence de composition, sans être livrée
comme page web ni utilisée comme fond de page complet.

Le Hero utilise le paysage MP4, son poster WebP et l'illustration d'huilerie.
Cette dernière est une image conceptuelle fixe ; aucune scène Three.js n'est
annoncée comme interactive. Le logo officiel remplace le pictogramme précédent.
Les photographies, trois illustrations et décorations structurent les sections
du reste de la page. Les images secondaires sont chargées progressivement.

## Composition et interactions

- Navbar avec logo, liens existants, accès au compte, choix de langue et menu
  repliable à partir des tailles tablette. Un lien d'évitement rejoint le contenu.
- Hero à deux colonnes 42 % / 58 % sur grand écran, voile crème, titre HTML,
  accent terre cuite et boutons fonctionnels. Le visuel de production conserve
  son ratio et utilise `object-fit: contain`.
- Recherche intégrée en trois parties : formulaire, vraie carte Leaflet,
  fiche issue du catalogue. Sur tablette puis mobile, la composition s'empile.
- Trois cartes explicatives de même hauteur, illustrées et animées discrètement.
- Section de recommandations : un schéma explicitement illustratif explique
  le parcours ; le bouton rejoint la recherche connectée existante.
- Section patrimoniale, six étapes de fabrication conservées, conclusion et
  pied de page avec liens fonctionnels.

Les boutons du Hero et du pied de page rejoignent `/huileries`. Les liens vers
les sections déplacent aussi le focus. Une navigation vers une autre page
replace le visiteur en haut, y compris depuis le bas de l'accueil.

## Carte et données

Le composant de recherche a été extrait de `App.tsx` dans `MillFinder.tsx` pour
servir à la fois `/huileries` et le bloc intégré de l'accueil. Les recherches,
coordonnées, autorisations GPS, recommandations, demandes de réservation et liens
de propositions conservent les services et contrôles existants.

Les marqueurs proviennent exclusivement des coordonnées du catalogue. La
distance s'affiche seulement si l'API la fournit. Aucun créneau n'est affiché
comme disponible avant vérification. Les états vides et les erreurs restent
accessibles, y compris si les tuiles OpenStreetMap ne peuvent pas se charger.

La photo de huilerie du kit est accompagnée d'un texte visible précisant qu'il
s'agit d'une illustration fictive, pas d'une photo de l'établissement. Les
enregistrements portant le préfixe `[DÉMO]` ou `[DEMO]` sont signalés. Le titre
de section reprend le brief, mais les fiches n'inventent ni certificat, ni avis,
ni classement, ni disponibilité. Une note rappelle la distinction entre statut
actif au catalogue et disponibilité d'un créneau.

## Mouvement, performance et accessibilité

La vidéo est muette, en boucle et lisible sur mobile. Un bouton permet de la
mettre en pause. Elle est suspendue lorsque le Hero quitte l'écran ou lorsque
l'onglet devient masqué. Le poster reste présent en arrière-plan en permanence.
Un refus de lecture ou une erreur média déclenche le repli statique.

La vidéo n'est pas montée si `prefers-reduced-motion` ou l'économie de données
est demandée. Les transitions et apparitions sont supprimées en mode réduit.
Les reveals utilisent `IntersectionObserver` et restent visibles lorsque cette
API n'est pas disponible. Leurs observateurs et écouteurs sont nettoyés au démontage.

Le bloc cartographique se monte à proximité de la fenêtre. `MillFinder` et
Leaflet disposent de fichiers JavaScript séparés dans le build. Aucune bibliothèque
d'animation ou de rendu 3D supplémentaire n'est chargée pour ces effets.

Les titres, textes et contrôles restent du HTML/React, avec des libellés traduits.
Les décorations ne sont pas annoncées aux lecteurs d'écran. Le menu utilise
`aria-expanded` et `aria-controls` ; Échap le ferme et rend le focus au bouton.
Les parcours de compte et de réservation existants restent disponibles.

## Internationalisation

Le domaine `landing.json` ajoute **67 textes par langue**, soit **421 clés
frontend** au total pour chacune des langues français, arabe et anglais.
Les autres domaines ne sont pas remplacés. L'arabe adapte l'ordre des colonnes,
les alignements, la navigation et les contrôles de carte en RTL. Le titre de
l'onglet suit aussi la langue choisie. Les noms d'établissements restent ceux
de la base.

## Fichiers principaux

| Fichier | Fonction |
| --- | --- |
| `frontend/src/HomePage.tsx` | Nouvel accueil, Hero, sections et montage différé de la carte |
| `frontend/src/MillFinder.tsx` | Recherche publique partagée entre accueil et route dédiée |
| `frontend/src/Visuals.tsx` | Icônes SVG, préférences de mouvement, reveal et navigation dans la page |
| `frontend/src/premium.css` | Composition, animations, responsive et RTL |
| `frontend/src/App.tsx` | Navbar, routage conservé et navigation accessible |
| `frontend/src/Dashboard.tsx` | Écrans métier conservés ; ancien accueil extrait |
| `frontend/src/i18n.ts`, `frontend/src/locales/fr/landing.json`, `frontend/src/locales/ar/landing.json`, `frontend/src/locales/en/landing.json` | Catalogue de la refonte |
| `frontend/src/HomePage.test.tsx`, `App.test.tsx`, `Workspace.test.tsx`, `i18n.test.ts`, `test/setup.ts` | Tests et adaptation des sélecteurs au nouvel accueil |
| `frontend/public/assets/` | Copie fidèle du kit graphique |

Les feuilles `styles.css` et `workspace.css` existantes sont conservées. La
refonte les complète avec une feuille dédiée et des sélecteurs propres à l'accueil.

## Vérifications réalisées

```bash
cd frontend
npm test
npm run build
```

**49 tests frontend passent**, ainsi que TypeScript et le build Vite. Les cinq
nouveaux tests couvrent les assets et les liens, le focus, l'absence de données
inventées, l'identification des démonstrations, les langues, la pause et la
réduction des mouvements. Les tests existants des comptes, réservations,
recommandations et espaces métier passent également.

Une instance temporaire de Vite et Chrome headless ont servi aux vérifications
visuelles, avec le serveur Django local déjà disponible, en lecture du catalogue.
Les tests visuels n'ont effectué aucune réservation ni modifié les données.

- Desktop 1440 × 1000 : captures en français, arabe et anglais.
- Mobile 390 × 844 : captures en français et arabe RTL.
- Tablette 1024 × 900 : menu replié, ouverture fonctionnelle.
- Aucun débordement horizontal constaté sur ces dimensions.
- Aucune image chargée cassée ni exception JavaScript observée.
- Vidéo effectivement en lecture, muette, avec données média disponibles.
- Pause fonctionnelle ; passage au poster seul lorsque le mouvement réduit est activé.
- Bouton principal vers `/huileries` fonctionnel et défilement remis en haut.

Le détail des mesures est conservé dans [qa-premium.json](previews/qa-premium.json).
Il s'agit de contrôles headless ciblés, pas d'une certification d'accessibilité
ni d'une validation exhaustive sur tous les navigateurs et appareils physiques.

## Aperçus

- [Accueil complet en français](previews/home-fr-complete.png)
- [Hero desktop français](previews/home-fr-desktop.png)
- [Recherche cartographique](previews/home-fr-map.png)
- [Mobile français](previews/home-fr-mobile.png)
- [Desktop arabe RTL](previews/home-ar-desktop.png)
- [Mobile arabe RTL](previews/home-ar-mobile.png)
- [Desktop anglais](previews/home-en-desktop.png)

Pour lancer l'application dans l'environnement existant, conserver Django puis
exécuter `npm run dev` depuis `frontend` et ouvrir la route `/` de Vite.
