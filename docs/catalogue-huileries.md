# Sources de données des huileries

## Sources publiques repérées

Le catalogue national tunisien publie des jeux de données du ministère de
l'Agriculture à l'échelle des gouvernorats, par exemple la
[liste des huileries de Sousse](https://catalog.data.gov.tn/fr/dataset/liste-des-huileries-au-gouvernorat-de-sousse),
la [liste des huileries de Médenine pour la campagne 2025–2026](https://catalog.data.gov.tn/dataset/liste-des-huileries-et-systeme-de-transformation-pour-la-campagne-agricole-gouvernorat-de-medenine)
et des séries statistiques telles que l'[évolution du nombre d'huileries à Monastir](https://catalog.data.gov.tn/fr/dataset/evolution-de-nombre-des-huileries).

Ces publications ne constituent pas, à elles seules, un référentiel national
homogène et géolocalisé : les formats, années, champs et niveaux de détail
varient. Certaines lignes sont des statistiques par délégation, pas une huilerie
individuelle. Les sources consultées ne suffisent donc pas à remplir la carte
avec des coordonnées de confiance.

## Règles d'import

- Conserver l'URL du jeu, son producteur, sa licence, la date de collecte et la
  campagne/année source pour chaque import.
- Séparer strictement les fiches d'établissements des totaux statistiques ; ne
  jamais convertir un total de délégation en huilerie fictive.
- Ne pas déduire une latitude/longitude du centre d'une délégation et ne pas
  présenter une adresse non vérifiée comme un point GPS confirmé.
- Faire valider les noms, adresses et coordonnées avant publication et afficher
  la date/source des informations aux utilisateurs.
- Ne pas inventer de comptes propriétaires. Le modèle opérationnel actuel lie
  une huilerie à un propriétaire et ne représente pas encore un établissement
  importé sans compte responsable. Il faut d'abord séparer le catalogue public
  des huileries opérationnelles, ou définir un workflow explicite de revendication.

## État dans ce dépôt

Aucun jeu externe n'a été téléchargé ou importé et aucune coordonnée réelle
n'a été ajoutée. La commande de démonstration demeure fictive. La carte ne doit
pas être présentée comme un annuaire national vérifié tant que la provenance,
la géolocalisation et la revendication opérationnelle ne sont pas traitées.
