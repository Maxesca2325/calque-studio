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

Statut : **terminée**.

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

Statut : **terminée**.

- [x] Correctif groupes : le dégroupage d'un groupe tourné recalcule position et angle réels de chaque enfant
      (`childToCanvas` dans `core/geometry.ts`) et reporte l'opacité, la visibilité et le verrou du groupe.
      Vérifié : 0 pixel différent avant/après dégroupage. Les vérifications automatiques utilisent le même calcul.
- [x] Interligne et espacement des lettres : déjà présents (outil « Espacement », schéma, MCP) — vérifiés
- [x] Contours multiples (1–3), extrusion 3D (profondeur, angle, couleur), lueur néon (rayon, couleur, intensité) :
      déjà présents — vérifiés au rendu serveur
- [x] Polices : 30 familles (ajout de Teko et Barlow Condensed pour le sport, Bowlby One et Sedgwick Ave Display
      pour le streetwear), listées par `list_fonts` (catégories `condensed` et `streetwear`)
- [x] Styles en 1 clic : 5 styles signature en tête de liste — YouTube Impact, Gold 3D, Sport Bold, Clean Studio,
      Neon Glow (ids `youtube_impact`, `gold_3d`, `sport_bold`, `clean_studio`, `neon`) + 12 autres ; applicables par
      nom via MCP (`apply_text_style` ou `add {style}`)
- [x] Zones de sécurité : bouton « Zones » (et interrupteur dans Grille) qui les affiche en permanence, jamais
      exportées. Formats : Miniature YouTube (badge durée), TikTok (onglets, légende, rail de boutons),
      Story/Reels/Shorts (rail de boutons ajouté), nouveau format Carrousel 1080×1350 (marges 80 px, bandes rognées)
- [x] Outil MCP `get_safe_zones` : zone sûre, zones interdites en pixels et textes qui les chevauchent
- [x] Typecheck OK, 20 tests OK, parcours navigateur iPhone OK, non-régression étape 1 et phase 2 OK

## Étape 3 — Format `.stak`, finalisation MCP & templates vitrines

Statut : **terminée** — phase 2 essentielle complète.

- [x] Format `.stak` (`core/stak.ts`) : JSON validé par zod — `format: "calque.stak"`, `stakVersion`, `schemaVersion`,
      métadonnées (nom, description, catégorie, tags, dates), document complet (format, canevas, calques),
      images référencées par URL absolue ou intégrées en base64, polices (famille + graisse) utilisées
- [x] Export : bouton « Fichier .stak » dans Exporter, `GET /api/projects/:id/stak`, outil MCP `export_stak`
- [x] Import : « Importer un .stak » sur l'accueil, `POST /api/projects/import`, outil MCP `import_stak` (objet ou URL
      publique ; adresses du réseau privé refusées). Les images sont recopiées dans le studio. Erreurs claires (422)
- [x] Galerie « Modèles » sur l'accueil : un toucher crée une copie et l'ouvre ; bouton « Dupliquer » sur chaque projet
      (`POST /api/projects/:id/duplicate`) ; MCP `list_templates` / `create_from_template`
- [x] 4 modèles vitrines dans `templates/` (générés par `scripts/make-templates.mts`, sujets dessinés puis détourés
      par ISNet, original conservé) :
  1. Miniature YouTube 1280×720 — détourage + halo en mode Écran + YouTube Impact + Gold 3D, coin du badge libre
  2. Affiche Sport 1080×1350 — ballon détouré avec fondu progressif + lumières en mode Écran + Sport Bold
  3. Flyer Produit 1080×1080 — produit détouré + ombre douce + hiérarchie marque/titre/offre/prix/bouton (groupes)
  4. Cover TikTok/Reels 1080×1920 — Neon Glow, tout le texte hors des zones TikTok
  Vérificateur : aucune erreur ni avertissement sur les 4
- [x] Audit MCP : 21 outils, tous avec schéma d'entrée ; toutes les propriétés des étapes 1–2 documentées
      (remove_background, blendMode, gradientFade, originalSrc, lineHeight, letterSpacing, strokes, extrude, glow,
      styles signature, get_safe_zones) ; guide de l'IA mis à jour (modèles, zones, détourage, .stak)
- [x] Typecheck OK, 21 tests OK (dont aller-retour modèle → .stak → import identique), parcours navigateur OK,
      non-régression étapes 1–2 et phase 2 OK
