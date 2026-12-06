# Bloc 2 — La photo (type Photoshop lite)

Une étape à la fois ; l'étape suivante ne démarre qu'après « GO Étape X ».
Ces fonctions touchent le moteur commun (`core`), donc l'éditeur, l'aperçu IA et l'export restent identiques.

## Étape 1 — Flou partout

Statut : **terminée** — en attente de « GO Étape 2 ».

- [x] Flou de n'importe quel calque (`blur`, px) : texte, forme, image, icône, groupe (rendu dans un buffer puis flouté)
- [x] Flou de la photo de fond (`background.blur`, px) : pose un texte lisible sur une photo
- [x] Verre dépoli (`backdropBlur`, px) : floute ce qui est derrière un calque, dans sa silhouette (barres, cartes)
- [x] Réglages dans le panneau « Calque » (Flou du calque, Verre dépoli) et dans « Fond » (Flou) ; valeurs absentes = 0,
      donc `.stak` existants inchangés (aucune clé ajoutée aux calques)
- [x] MCP : `blur`/`backdropBlur` (champs communs) et `background.blur` documentés dans `batch_mutate_layers` + guide IA
- [x] Typecheck + build OK, 37 tests OK (flou calque/ fond / verre dépoli au rendu, aller-retour `.stak`),
      test navigateur UI, non-régression copier-coller / zoom / sélection multiple / groupes / tracés OK

Limite : `blur`/`backdropBlur` s'appliquent aux calques de premier niveau et à un groupe entier ; un enfant de groupe
ne les porte pas individuellement (contourner en groupant ou en sortant l'élément).

## Étape 2 — Masque d'image utilisable par l'IA

Statut : **terminée** — en attente de « GO Étape 3 ».

Décision : la gomme à main levée a été **écartée** — l'IA ne peut pas peindre des coups de pinceau, donc on ne livre que
du masquage pilotable par l'IA (et par l'humain sans peindre).

- [x] `paintMask` sur les calques image : image de masque (son alpha garde les pixels), appliquée en destination-in
      dans le moteur commun, après filtres/recadrage/forme/fondu ; voyage dans le `.stak` et est préservée par l'IA
- [x] Outil MCP `mask_image` : `shape` (masquer par la silhouette d'un autre calque — forme, tracé, texte, icône),
      `path` (tracé SVG sur grille 0 0 100 100 étiré à la boîte), `invert`, `clear`, plus `feather` (bord doux)
- [x] Côté humain (sans peindre) : bouton « Retirer le masque » dans le panneau Masque quand un masque est présent
- [x] Guide IA + référence MCP mis à jour
- [x] Typecheck + build OK, 38 tests OK (masque par tracé/forme, inverser, retirer, au pixel + aller-retour `.stak`),
      rendu réel vérifié (photo masquée en étoile à bord doux), non-régression flou / copier-coller / zoom / multi / groupes OK

## Étape 3 — Réglages d'image avancés

En attente de « GO Étape 3 ».
