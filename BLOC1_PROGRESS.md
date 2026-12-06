# Bloc 1 — Confort de travail (type Photoshop lite)

Une étape à la fois ; l'étape suivante ne démarre qu'après « GO Étape X ».
Tout est côté éditeur web (pas de changement du schéma ni du serveur), donc les projets `.stak` restent compatibles.

## Étape 1 — Sélection multiple

Statut : **terminée** — en attente de « GO Étape 2 ».

- [x] Modèle de sélection `selectedIds: string[]` ; `selectedId` dérivé (0 ou 1 calque = comportement inchangé)
- [x] Rectangle de sélection (marquee) : glisser depuis une zone vide sélectionne les calques touchés (non verrouillés),
      sur mobile comme sur desktop ; un simple tap dans le vide désélectionne
- [x] Desktop : Maj/Ctrl/Cmd + clic ajoute ou retire un calque ; Ctrl/Cmd+A sélectionne tout (visibles, non verrouillés)
- [x] À ≥ 2 calques : cadre combiné pointillé + contour de chaque calque, déplacement de tous en direct (aimanté aux
      guides et aux autres calques), barre d'outils multi (Aligner, Grouper, Dupliquer, Désélectionner, Supprimer)
- [x] Alignement les uns par rapport aux autres (gauche/centre/droite/haut/milieu/bas) dans le cadre commun
- [x] Clavier multi : Suppr/Retour, flèches (±1, ±10 avec Maj), Ctrl/Cmd+D (dupliquer), Ctrl/Cmd+G (grouper)
- [x] Aperçu transitoire multi-calques dans `useProject` (`setTransient` accepte un tableau)
- [x] Typecheck + build OK, 35 tests OK, test navigateur multi (marquee → déplacement → alignement → groupe),
      non-régression sélection simple / poignées / groupes / masques / tracés OK

Détails : purement éditeur (Stage, Editor, useProject, panels, styles). Aucun changement de schéma ni de serveur,
donc `.stak` et le serveur MCP sont inchangés. Les calques verrouillés sont exclus du marquee et du déplacement multiple.

## Étape 2 — Zoom et navigation du canevas

Statut : **terminée** — en attente de « GO Étape 3 ».

- [x] Caméra (zoom + translation) dans `Stage` : `cam {scale,tx,ty}` ; `null` = ajusté à l'écran (comportement d'avant)
- [x] Pincement à deux doigts = zoom + déplacement du canevas (centré sur les doigts). Le pincement ne redimensionne
      plus le calque sélectionné (on garde les poignées de coin pour ça)
- [x] Molette : Ctrl/⌘ + molette (ou pincement trackpad) zoome vers le curseur ; molette simple fait défiler le canevas
- [x] Boutons à l'écran : −, pourcentage/« Ajuster » (clic = réajuster), + ; bornes 50 %–1000 % du zoom d'ajustement
- [x] Le canevas se re-rend net au niveau de zoom (bitmap plafonné à 4096 px) ; translation bornée (canevas jamais perdu)
- [x] Réajuste automatiquement quand le format du canevas change
- [x] Déplacement d'un calque correct en zoomé (mapping écran→canevas), vérifié au pixel
- [x] Typecheck + build OK, 35 tests OK, test navigateur zoom (boutons, molette, déplacement en zoomé, ajuster),
      non-régression sélection simple + multiple / poignées / groupes OK

## Étape 3 — Copier / coller + raccourcis

Statut : **terminée** — bloc 1 complet.

- [x] Copier la sélection (un ou plusieurs calques, groupes compris) dans le presse-papiers système, avec repli mémoire
- [x] Coller (+24/+24, nouveaux ids, calques collés sélectionnés) dans le même projet **et dans un autre projet**
      (les assets /assets et /icons sont partagés entre projets)
- [x] Coller un groupe copié : ses enfants sont replacés en coordonnées absolues puis re-groupés (clip conservé)
- [x] Couper = copier + supprimer
- [x] Raccourcis : Ctrl/Cmd+C (copier), Ctrl/Cmd+X (couper), Ctrl/Cmd+V (coller via l'évènement natif, sans permission) ;
      le coller d'une image du presse-papiers continue de marcher
- [x] Boutons : « Copier » (panneau Calque + barre multi), « Coller » (barre sans sélection)
- [x] Typecheck + build OK, 35 tests OK, test navigateur copier/coller même projet + inter-projets + groupe,
      non-régression zoom / sélection multiple / groupes / tracés OK

Bloc 1 terminé : sélection multiple, zoom/navigation, copier-coller. Purement éditeur, aucun changement serveur/schéma.
