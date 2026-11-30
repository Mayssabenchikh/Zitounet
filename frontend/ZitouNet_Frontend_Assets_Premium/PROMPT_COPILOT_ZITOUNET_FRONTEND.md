# PROMPT COPILOT/CODEX — ZITOUNET HOMEPAGE PREMIUM

Tu es un Senior Creative Developer React, UI/UX Designer et Directeur Artistique web spécialisé dans les landing pages premium, le motion design et l'AgriTech.

## MISSION

Refonds ENTIEREMENT la homepage du projet ZitouNet pour produire un résultat visuellement spectaculaire mais épuré, très fidèle à `assets/reference/homepage-reference.png` et à l'identité ZitouNet. Travaille DIRECTEMENT dans le frontend existant sans recréer l'application, sans toucher au backend Django, aux migrations PostgreSQL ni aux routes fonctionnelles. Inspecte d'abord les fichiers réels et leurs dépendances. Pas de captures de maquette affichées comme page web : vrais composants React, vrais textes et interactions.

## ASSETS FOURNIS — UTILISATION OBLIGATOIRE

Les visuels figurent dans le kit `ZitouNet_Frontend_Assets_Premium.zip`. Décompresse le kit, puis copie les sous-dossiers `branding`, `hero`, `photos`, `illustrations`, `decorations` dans `frontend/public/assets/`. Le dossier `reference` sert UNIQUEMENT de maquette visuelle, jamais d'image de fond unique.

- Logo officiel : `/assets/branding/logo-zitounet-horizontal.webp` (copie intacte aussi disponible en PNG).
- Hero paysage animé : `/assets/hero/hero-oliveraie-anime.mp4`.
- Image poster de secours : `/assets/hero/hero-oliveraie.webp`.
- Variante statique plus discrète : `/assets/hero/hero-paysage-minimal.webp`.
- Huilerie de transformation en huile, concept visuel statique : `/assets/hero/hero-huilerie-3d.webp`.
- Photos complémentaires : `/assets/photos/olives-convoyeur.webp`, `/assets/photos/huile-olive-ecoulement.webp`, `/assets/photos/branche-olivier.webp`, `/assets/photos/paysage-oliveraie.webp`, `/assets/photos/huilerie-moderne-demo.webp`.
- Illustrations pédagogiques : `/assets/illustrations/etape-localiser.webp`, `/assets/illustrations/etape-reserver.webp`, `/assets/illustrations/etape-suivre.webp`.
- Fond carte ILLUSTRATIF uniquement : `/assets/illustrations/carte-tunisie-decorative.webp`.
- Décor : `/assets/decorations/feuilles-olivier.webp`, `/assets/decorations/goutte-huile.webp`, `/assets/decorations/olives.webp`.

Attention : le visuel `hero-huilerie-3d.webp` est un rendu statique et non un modèle 3D. Si une scène Three.js est déjà fonctionnelle, utilise-la UNIQUEMENT si son résultat est de qualité comparable; sinon, privilégie le rendu 3D statique bien cadré et quelques microanimations CSS, puis prévois un remplacement ultérieur par un vrai modèle GLB. Ne simule jamais une fausse 3D interactive avec un bouton inerte.

## DIRECTION ARTISTIQUE

Concept : « Mediterranean Olive Heritage × Next-Generation AgriTech ».
Palette officielle : `#606C38` vert olive, `#283618` vert profond, `#FEFAE0` crème, `#DDA15E` ocre, `#BC6C25` terre cuite. Utilise-les dans toute la page. Titres avec une serif éditoriale élégante (ex. Cormorant Garamond, Fraunces ou Playfair Display si disponibles), interface avec une sans-serif lisible. Évite les cartes SaaS anonymes, gros gradients, ombres lourdes, glow, glassmorphism gratuit et décoration répétitive. Espacement généreux mais PAS de grands vides inutiles.

## SECTIONS ET COMPOSITION

**1. Navbar :** logo horizontal officiel (≈180-220 px sur desktop), nav « La récolte », « Trouver une huilerie », « Comment ça marche », « À propos », sélecteur de langue FR/AR/EN, connexion selon routes existantes. Sticky discret, menu mobile accessible. Ne pas redessiner le logo.

**2. Hero cinématique (section dominante) :** une seule composition immersive. Paysage animé en arrière-plan, dégradé crème très discret du côté texte. 42 % à gauche pour le texte ; 58 % à droite pour la photo de ligne de production/huilerie, bien cadrée et grande (pas de petite 3D perdue dans un conteneur vide). Titre : « De l'olivier à l'huilerie, chaque minute compte. » Mettre « compte. » en terre cuite. Sous-titre : « Trouvez une huilerie proche, comparez des créneaux vérifiés et suivez votre demande de trituration en toute simplicité. » CTA principal « Trouver une huilerie », secondaire « Comment ça marche ». Le vidéo est autoplay/muted/loop/playsInline avec poster statique, objet `cover`, et voile crème pour la lisibilité.

**3. Carte & recommandations :** grand bloc crème clair avec texte à gauche « Des huileries vérifiées, près de vous. », vraie carte interactive Tunisie centrale via la solution existante (React Leaflet si présente), liste/carte huilerie à droite alimentée par les API réelles. Afficher distances et disponibilités UNIQUEMENT si elles viennent du backend. Si API non implémentée, créer un état vide honnête avec CTA « Explorer les huileries »; toutes données fictives doivent être marquées « Démonstration ». Pas de faux avis ni de fausses disponibilités. Le visuel de carte décorative n'est pas un fond géographique exact et ne peut pas remplacer une vraie carte.

**4. Comment ça marche :** trois cartes élégantes et équilibrées utilisant exactement les illustrations `etape-localiser`, `etape-reserver`, `etape-suivre`, numéros 01/02/03 ; « Trouvez une huilerie », « Réservez votre créneau », « Suivez votre demande ». Textes courts, illustrations non déformées, hauteurs cohérentes, reveal au scroll.

**5. Valeur ajoutée :** une section compacte mettant en avant géolocalisation, réservation, gestion des imprévus. Une photo principale seulement, pas une mosaïque chargée.

**6. CTA final & footer :** fond vert profond, rappel du logo, CTA fonctionnel. Footer sobre sans fausses coordonnées.

## ANIMATIONS

Utiliser Motion/Framer Motion seulement si déjà présent ou utile, sinon CSS. Révélations verticales légères au chargement et au scroll, hover tactiles et subtils, balancement de feuillage très discret. Le paysage vidéo reste l'élément animé fort. `prefers-reduced-motion: reduce` doit stopper la vidéo et les animations non essentielles. Ne pas ajouter d'animations 3D coûteuses qui dégradent le rendu.

## INTERNATIONALISATION

Toutes les chaînes passent par le i18n existant. Traductions françaises, anglaises et arabes naturelles, avec `dir="rtl"` en arabe et LTR pour les autres. CSS logique `padding-inline-*`, `margin-inline-*`, etc. Vérifier navbar mobile, boutons, carte et textes en arabe. Ne jamais intégrer les textes de la page dans des photos.

## QUALITÉ & RESPONSIVE

Responsive 360/768/1024/1440/1920px ; hero empilé sur mobile, images `object-fit` adaptées, boutons cliquables, pas de débordement horizontal. Prioriser l'accessibilité, les labels, le clavier, les focus visibles, lazy loading des photos hors viewport, WebP et performances. Vérifier le contraste sur la vidéo.

## MÉTHODE EXIGÉE

1. Audit du frontend et inventaire des composants/routes/i18n ; indiquer fichiers à modifier.
2. Installer les assets dans `public/assets/`.
3. Recomposer le layout selon l'image de référence et corriger les problèmes actuels (titre trop étroit, 3D minuscule, cadre vide, cartes coupées).
4. Intégrer les vrais visuels indépendamment des textes et boutons React.
5. Implémenter la navbar, hero, carte, étapes, CTA, footer.
6. Ajouter les animations sobres, les fallbacks et les traductions FR/AR/EN.
7. Exécuter les scripts TypeScript, lint, tests, build disponibles, corriger les erreurs.
8. Si un navigateur est disponible, réaliser une capture et comparer à la référence à taille similaire ; sinon déclarer clairement cette limite.
9. Résumer fichiers modifiés, améliorations, tests observés et étapes restantes.

**LIVRABLE : une véritable homepage React premium, impressionnante, sobre, fidèle à la référence, trilingue et fonctionnelle. Commence par l'audit et effectue directement les modifications non destructives.**
