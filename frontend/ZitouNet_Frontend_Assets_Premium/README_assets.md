# ZitouNet — Kit visuel pour frontend

## Utilisation

Copiez les dossiers `branding/`, `hero/`, `photos/`, `illustrations/`, `decorations/` dans `frontend/public/assets/`.
Les URLs React seront `/assets/hero/hero-oliveraie.webp`, etc. Le dossier `reference/` sert seulement à comparer la maquette ; NE PAS utiliser la capture complète comme page web.

## Fichiers conseillés par composant

- Navbar: `branding/logo-zitounet-horizontal.webp` (le fichier `logo-officiel-original.png` est une copie intacte du logo source; le WebP est seulement recadré pour éliminer les marges).
- Hero paysage animé: `hero/hero-oliveraie-anime.mp4` avec `poster="/assets/hero/hero-oliveraie.webp"`.
- Hero paysage statique de secours: `hero/hero-oliveraie.webp` (ou `hero/hero-paysage-minimal.webp` pour une version moins chargée).
- Visualisation de la ligne de trituration (rendu conceptuel illustratif statique): `hero/hero-huilerie-3d.webp`.
- Visuels complémentaires: `photos/olives-convoyeur.webp`, `photos/huile-olive-ecoulement.webp`, `photos/branche-olivier.webp`, `photos/paysage-oliveraie.webp`, `photos/paysage-tunisien-large.webp`.
- Carte d'huilerie d'EXEMPLE: `photos/huilerie-moderne-demo.webp`. Image générée et FICTIVE, ne pas la présenter comme une vraie entreprise.
- Comment ça marche: `illustrations/etape-localiser.webp`, `illustrations/etape-reserver.webp`, `illustrations/etape-suivre.webp`.
- Carte Tunisie *décorative* (PAS géographique/fonctionnelle): `illustrations/carte-tunisie-decorative.webp`. Utiliser React-Leaflet et des données réelles PostGIS pour la carte utilisable.
- Décoration légère: `decorations/feuilles-olivier.webp`, `decorations/goutte-huile.webp`, `decorations/olives.webp`.

## Consignes design importantes

- Palette: #606C38, #283618, #FEFAE0, #DDA15E, #BC6C25.
- Ne pas afficher plus de 1 visuel fort par section; réutiliser les autres pour des détails discrets.
- La scène `hero/hero-huilerie-3d.webp` est une image fixe, PAS une vraie scène Three.js; si une scène interactive est souhaitée, l'implémenter séparément avec des modèles GLB appropriés.
- Le MP4 est une animation panoramique subtile d'image, pas une capture réelle de vidéo.
- Toujours afficher les disponibilités et distances basées sur le backend réel, jamais sur la maquette.
- Éviter de recadrer brutalement les petites images : certains visuels issus de la planche illustrative ont une résolution modeste et doivent être utilisés en petit format.
- `prefers-reduced-motion`: suspendre l'animation et présenter le poster statique.

## Exemple vidéo React

```jsx
<video autoPlay muted loop playsInline poster="/assets/hero/hero-oliveraie.webp" aria-hidden="true" className="hero-video">
  <source src="/assets/hero/hero-oliveraie-anime.mp4" type="video/mp4" />
</video>
```

## Droits et provenance

Visuels générés pour cette demande. Le logo original provient du fichier fourni par l'utilisateur. Les photos de huilerie ne documentent pas de vraies huileries spécifiques. Utiliser les composants d'interface pour les textes afin de préserver l'internationalisation FR/AR/EN.
