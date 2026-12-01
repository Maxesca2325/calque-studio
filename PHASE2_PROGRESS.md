# Phase 2 essentielle — suivi

Règle : une étape à la fois, l'étape suivante ne démarre qu'après « GO Étape X ».

## Architecture réelle (écarts avec le brief)

- Pas de Konva : un moteur Canvas2D unique (`core/render.ts`) dessine l'éditeur, `render_preview` et l'export.
  La consigne « `node.cache()` » est appliquée par un cache des images traitées (filtres, masque, recadrage, fondu)
  et le cache existant des textes : un déplacement ne recalcule aucun filtre.
- Détourage : modèle **ISNet general-use** (DIS, licence Apache-2.0) exécuté par `onnxruntime-node` côté serveur,
  pour l'éditeur comme pour le MCP. BiRefNet-lite (MIT) a été écarté : ~7 Go de mémoire au calcul.
  `@imgly/background-removal` écarté : licence AGPL-3.0.
- Modes de fusion : déjà présents depuis la phase 1 (16 modes, dont les 5 demandés).

## Étape 1 — Images & lumière « Photoshop Lite »

Statut : **terminée** — en attente de « GO Étape 2 ».

- [x] Détourage 1 clic : outil « Détourer » (éditeur), `POST /api/remove-background`, outil MCP `remove_background`
      (`restore: true` pour revenir). L'image d'origine reste dans `originalSrc` ; « Annuler » marche aussi.
- [x] Barre de progression (étapes + secondes écoulées), bouton « Revenir à l'image d'origine »
- [x] Modes de fusion : 16 modes (dont normal, screen, multiply, overlay, soft-light) sur image, forme, texte et groupe ;
      libellés français dans Calque → Mode de fusion ; documentés dans le MCP
- [x] Fondu progressif `gradientFade` {direction bottom|top|left|right, start 0–100, intensity 0–100} :
      outil « Fondu », schéma, rendu, MCP. L'ombre suit le sujet détouré et le fondu
- [x] Cache des images traitées (clé = tous les réglages visuels) : un déplacement/rotation ne recrée rien (testé)
- [x] Typecheck OK, 17 tests OK (dont rendu du fondu, cache, détourage MCP réel), parcours navigateur iPhone OK,
      non-régression groupes / grille / guides / masques / dégradé texte OK

Détails techniques :
- Modèle téléchargé au premier usage dans `/tmp` (178 Mo, empreinte SHA-256 vérifiée) ; ~1 s par image ensuite,
  pic mémoire ~1 Go. Fonction Vercel passée à 2 Go et 300 s max ; onnxruntime Linux x64 seul embarqué (fonction : 88 Mo).
- En ligne (Vercel) : 1er détourage ~10 s (modèle téléchargé), ensuite ~6 s. Vérifié via MCP le 2026-12-01.
- `.npmrc` : `onnxruntime-node-install=skip` (sinon `npm ci` tente de télécharger CUDA et échoue sur Vercel).
- Variable optionnelle `STUDIO_MODELS` : dossier où garder le modèle (par défaut `/tmp/calque-models`).

## Étape 2 — Typographie signature, Safe Zones & correctif critique

En attente de « GO Étape 2 ».

## Étape 3 — Format `.stak`, finalisation MCP & templates vitrines

En attente de « GO Étape 3 ».
