# Calque Studio — fonctionnalités

Moteur de design graphique **100 % pilotable par IA via MCP**, avec un éditeur web. Rendu **strictement identique** dans l'éditeur, `render_preview` et l'export (PNG/JPEG/WebP) — une seule source de vérité : `core/render.ts` (Canvas 2D). Projets portables en `.stak` (JSON), **rétrocompatibles** : tout nouveau champ est optionnel.

## Architecture
- `core/render.ts` — moteur de rendu Canvas 2D unique (éditeur + aperçu + export).
- `core/schema.ts` — schéma de scène Zod, versionné ; champs optionnels par défaut.
- `core/stak.ts` — format `.stak` (import/export, fichier ou URL).
- `server/mcp.ts` — serveur MCP (**29 outils**).
- Éditeur web React/Vite, auto-déployé sur Vercel ; rechargement auto des onglets périmés.

## Outils MCP (29)
- **Projets** : create_project, get_project, list_projects, duplicate_project, delete_project, undo, redo
- **Édition** : batch_mutate_layers (ops : add, update, remove, move, duplicate, group, ungroup, align, apply_text_style, set_canvas), apply_text_style
- **Rendu / analyse** : render_preview (repères + détecteur de collisions), export_design, measure_text, get_safe_zones, get_design_guidelines
- **Médias autonomes** : import_image, search_stock_photos, remove_background, mask_image, search_icons, add_icon
- **« Yeux » de l'IA** : extract_palette, analyze_image
- **Catalogues** : list_fonts, list_formats, list_palettes, list_text_styles
- **Templates / .stak** : list_templates (filtres niche, style, format), create_from_template (avec kit de marque), import_stak, export_stak. 41 modèles prêts à remplir, un par style artistique de chaque niche, plus 4 vitrines (scripts/make-style-templates.mts)
- **Kit de marque** : save_brand_kit, list_brand_kits, get_brand_kit, delete_brand_kit, apply_brand_kit (polices, couleurs, logo, coordonnées du client)
- **Déclinaison** : adapt_design recompose un design dans d'autres formats (story, statut WhatsApp, miniature YouTube, flyer A4/A5…) sans l'étirer
- **Image floue** : render_preview et export_design signalent une photo trop agrandie (bloquant à 1,5x) ou molle
- **Impression** : export_design format pdf avec fond perdu (3 mm par défaut), traits de coupe, contrôle 300 dpi

## Types de calques
- **text** — multi-lignes, `fit:"shrink"`, interligne, letterSpacing, align H/V, textTransform, remplissage (solid/linéaire/radial), dégradé dans les lettres (`gradientFill`), contours multiples, ombre, glow, 3D (`extrude`), courbe, bandeau (`background`), texte riche (`spans`), **et les effets studio ci-dessous**.
- **shape** — rect, ellipse, triangle, star, line, path (SVG `d`, `fillRule`), remplissage/contour (lineCap/lineJoin), rayon, ombre.
- **image** — fit cover/contain/fill, rayon, flipX, contour, ombre, filtres, mask (circle/rounded/diamond/hexagon/star), crop, gradientFade, paintMask (masque non destructif), originalSrc (détourage réversible).
- **icon** — Iconify vectoriel, couleur, ombre.
- **group** — clip (écrêtage) + auto-layout (row/column, gap, padding, align, justify, stretch).
- **commun** — x/y/largeur/hauteur/rotation/opacité/visible/locked, 16 blend modes, blur, backdropBlur (verre dépoli).

## Effets texte studio (Canvas 2D natif, 100 % clippés dans les lettres)
Tous optionnels, `null` par défaut, cumulables avec `strokes`, `shadow`, `glow`, `extrude`, `curve`. Les buffers hors-écran sont mis en cache.

- **textureFill** `{ src, scale 0.1..5, offsetX, offsetY, opacity 0..1, blendMode? }` — une image (métal brossé, marbre, feuille d'or, carbone) tuilée **dans** les lettres, par-dessus `fill`/`gradientFill`.
- **bevel** `{ depth 1..30, angle 0..360 (dir. lumière, 135 = haut-gauche), highlightColor, shadowColor, softness 0..20, style "inner"|"emboss" }` — biseau & estampage : liseré lumineux sur le bord éclairé + ombre interne côté opposé (chrome, métal, cuir bombé).
- **innerStroke** `{ color, width 0.5..20, inset 0..40, dash? [8,5], opacity 0..1 }` — contour décalé **à l'intérieur** des lettres ; `dash` = coutures / patch cuir.
- **extrude enrichi** — rétrocompatible `{ depth, angle, color }`, plus `gradient { startColor, endColor }` (dégradé de la face vers le fond) et `shading 0..1` (assombrissement progressif) pour une 3D métallique/arcade réaliste.

## Styles de texte (presets, `list_text_styles`) — 20
youtube_impact, gold_3d, sport_bold, clean_studio, neon, youtube_yellow, sticker, comic_pop, retro_3d, horror_blood, horror_protocol, luxury_gold, elegant_serif, clean_bold, gradient_pop, news_banner, marker, **chrome_3d** (argent biseauté + extrusion rouge dégradée), **leather_patch** (cuir + biseau bombé + couture pointillée), **arcade_3d** (texte courbé + double contour + extrusion dégradée).
Chaque preset se met à l'échelle avec la taille de police (référence 100 px).

## Catalogues
- **13 formats** : youtube_thumbnail, instagram_post, instagram_portrait, carousel, story, tiktok_cover, facebook_cover, linkedin_post, x_post, pinterest_pin, flyer_a5, poster, logo.
- **8 palettes** : yt_punch, night_neon, horror, analog_horror, clean_blue, sunset, gold_black, fresh.
- **30 polices** (Anton, Bebas Neue, Montserrat, Oswald, Bangers, Playfair Display, Cinzel, Creepster, Cairo…).

## Médias autonomes
- Photos stock multi-fournisseurs (Unsplash → Pixabay → Pexels).
- Détourage `remove_background` (ISNet/ONNX, CPU) + rognage auto et recentrage du sujet au pixel.
- Icônes Iconify ; masquage non destructif par forme ou tracé SVG.

## « Yeux » de l'IA (auto-correction)
- Linter : contraste WCAG réel, débordement, marges/zones de sécurité, taille, hiérarchie, calques invisibles.
- Détecteur de collisions (boîtes d'encre réelles) : text_over_subject, text_on_border, text_overlap, clipped.
- `extract_palette` : couleurs dominantes + couleur de texte WCAG ≥ 4.5:1.
- `analyze_image` : zone d'intérêt / sujet + zones calmes pour placer les titres.

## Hors MCP (volontaire)
Uniquement les actions purement UI qui ne modifient pas le fichier : zoom, pan, sélection, copier/coller presse-papier, défilement.
