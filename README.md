# Calque Studio

Éditeur de design en vrais calques (miniatures, posts, stories, flyers), pilotable à la main **et** par une IA via MCP.
Phase 1 : éditeur web mobile-first + serveur MCP + moteur de rendu partagé.

## Lancer

```bash
npm install
npm run dev          # éditeur http://localhost:5173 (+ API/MCP sur :8787)
```

Version « prod » (un seul port) : `npm run build && npm start` → http://localhost:8787

- **Sur ton téléphone** : même Wi-Fi que le PC, ouvre l'adresse « Sur ton téléphone » affichée au démarrage.
- **Connecter Claude / ChatGPT / Cursor** : serveur MCP Streamable HTTP à `http://<hôte>:8787/mcp`.
  Pour une IA dans le cloud (claude.ai), expose le port avec un tunnel HTTPS et protège-le :
  `STUDIO_TOKEN=un-secret PUBLIC_URL=https://ton-tunnel npm start` (l'IA envoie `Authorization: Bearer un-secret`,
  le navigateur s'ouvre une fois avec `?token=un-secret`).

## Mettre en ligne (Render, gratuit)

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/Maxesca2325/calque-studio)

1. Clique le bouton ci-dessus, connecte-toi à Render avec GitHub et autorise l'accès au dépôt `calque-studio`.
2. Valide « Apply » : Render construit l'image (`Dockerfile`, ~3-5 min) et donne une adresse `https://calque-studio-xxxx.onrender.com`.
3. Le mot de passe est généré automatiquement : Render → calque-studio → **Environment** → `STUDIO_TOKEN`.
4. Ouvre l'adresse sur ton téléphone et entre le mot de passe (il est mémorisé). L'accueil affiche l'adresse MCP
   complète à coller dans Claude (Paramètres → Connecteurs → Ajouter un connecteur personnalisé).

Limites du plan gratuit : le service s'endort après 15 min sans visite (réveil ~30 s) et le disque n'est pas permanent
(les projets peuvent disparaître lors d'un redéploiement : exporte tes designs).

Variables : `PORT` (8787), `HOST` (0.0.0.0), `PUBLIC_URL`, `STUDIO_TOKEN`, `STUDIO_DATA` (dossier `data/`).

## Architecture

| Dossier | Rôle |
|---|---|
| `core/` | Partagé navigateur + serveur : schéma du scene graph (zod), mutations transactionnelles, mise en page du texte, **moteur de rendu Canvas2D unique**, linter de design, presets |
| `server/` | API REST + flux temps réel (SSE) pour l'éditeur, serveur MCP, rendu Skia (`@napi-rs/canvas`), stockage JSON + historique |
| `web/` | Éditeur React mobile-first |
| `fonts/` | 26 familles TTF (Google Fonts, licences OFL/Apache) — mêmes fichiers côté éditeur et serveur. `npm run fonts` pour les re-télécharger |

Le même code dessine l'éditeur, `render_preview` et l'export : ce que l'IA « voit » est exactement ce que tu vois.

## Outils MCP

`get_design_guidelines` · `list_formats` · `list_fonts` · `list_text_styles` · `list_palettes` · `list_projects` ·
`create_project` · `get_project` · `batch_mutate_layers` (atomique, renvoie les problèmes détectés) ·
`render_preview` (image + problèmes mesurés + boîtes réelles, option `guides`) · `measure_text` · `import_image` ·
`export_design` · `undo` · `redo`

Le linter vérifie : débordement du texte, contraste WCAG mesuré sur les vrais pixels, zones masquées par l'interface
des plateformes (badge durée YouTube, UI TikTok/Reels…), marges, taille lisible, nombre de mots (miniatures),
chevauchements, nombre de polices, hiérarchie.

## Tests

```bash
npm test         # schéma, mutations, géométrie, MCP de bout en bout, REST + temps réel
npm run typecheck
```
