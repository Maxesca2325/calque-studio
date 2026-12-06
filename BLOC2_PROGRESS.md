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

## Étape 2 — Gomme / masque au pinceau

En attente de « GO Étape 2 ».

## Étape 3 — Réglages d'image avancés

En attente de « GO Étape 3 ».
