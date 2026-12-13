# Calque Studio

Éditeur de design en vrais calques (miniatures, posts, stories, flyers), pilotable à la main **et** par une IA via MCP.
Phase 1 : éditeur web mobile-first + serveur MCP + moteur de rendu partagé, en ligne sur Vercel + Supabase.
Phase 2 : masques d'image (cercle, arrondi, losange, hexagone, étoile), recadrage, filtres noir et blanc / sépia / teinte,
dégradé dans les lettres, calques groupés (sélection multiple → Grouper), grille configurable, guides intelligents
aimantés aux autres calques et distances affichées pendant le déplacement.

## Lancer

```bash
npm install
npm run dev          # éditeur http://localhost:5173 (+ API/MCP sur :8787)
```

Version « prod » (un seul port) : `npm run build && npm start` → http://localhost:8787

- **Sur ton téléphone** : même Wi-Fi que le PC, ouvre l'adresse « Sur ton téléphone » affichée au démarrage.
- **Connecter Claude / ChatGPT / Cursor** : serveur MCP Streamable HTTP à `http://<hôte>:8787/mcp`.
  En ligne, chaque personne a son **espace privé, créé tout seul, sans inscription** : l'IA se branche par OAuth
  (une page Calque, un bouton « Continuer »), l'éditeur reçoit une clé à la première visite, et « Garder mes projets »
  relie l'espace à Google pour le retrouver sur un autre appareil (voir « Espaces privés » plus bas).
  Pour une IA dans le cloud (claude.ai), expose le port avec un tunnel HTTPS et protège-le :
  `STUDIO_TOKEN=un-secret PUBLIC_URL=https://ton-tunnel npm start` (l'IA envoie `Authorization: Bearer un-secret`,
  le navigateur s'ouvre une fois avec `?token=un-secret`).

## Mettre en ligne (Vercel + Supabase, gratuit, sans carte)

**En ligne : https://calque-studio-psi.vercel.app** (projet Vercel `calque-studio`, équipe « Maxime's projects »).

Le projet n'est pas relié à GitHub (la liaison GitHub du compte Vercel est à refaire). Pour publier une nouvelle version :
`node scripts/vercel-build.mjs && npx vercel deploy --prebuilt --prod` (avec un token Vercel).
Pour un déploiement automatique à chaque push, reconnecte GitHub dans Vercel puis relie le dépôt au projet.


En ligne, l'éditeur et le serveur MCP tournent sur **Vercel** ; les projets, images et exports sont dans **Supabase**
(projet `calque-studio`, tables `projects` et `files`).

### Espaces privés

Chaque ligne de `projects` et `files` appartient à un espace (`owner`). La base elle-même (RLS) ne montre à une
requête que les lignes de l'espace de sa clé (en-tête `x-calque-key`, seule l'empreinte SHA-256 est gardée dans
`private.tokens`). La clé publique Supabase intégrée au code n'ouvre donc rien seule. L'ancien mot de passe du
studio (`STUDIO_TOKEN`, en-tête `x-studio-key`) ouvre l'espace de Max, qui a reçu tous les projets d'avant.

- **IA** : OAuth 2.1 standard (`/.well-known/oauth-protected-resource`, enregistrement dynamique, PKCE). La page
  `/oauth/authorize` reprend l'espace du navigateur, ou en crée un. Jetons d'accès 24 h, renouvelables 180 jours.
- **IA sans OAuth** : « Créer une adresse avec clé » dans l'éditeur donne `…/mcp?key=…`.
- **Éditeur** : `POST /api/workspace` à la première visite ; les liens `editorUrl` des outils MCP ouvrent l'espace de l'IA (24 h).
- **Google** (« Garder mes projets ») : actif quand `GOOGLE_CLIENT_ID` et `GOOGLE_CLIENT_SECRET` existent
  (redirection autorisée : `https://<hôte>/auth/google/callback`). Relier un 2e appareil fusionne son espace dans le premier.
- **Fichiers** : écrire et lister sont réservés au propriétaire ; lire se fait par nom exact (balises `<img>`, liens
  d'export), et les nouveaux noms sont imprévisibles (128 bits pour les exports). 50 Mo par espace.
- Les appels qui créent un espace ou donnent un jeton exigent `CALQUE_SERVER_KEY` (= `private.settings` `server_key`).

Migration : `supabase/migrations/20261213160000_espaces_prives.sql`. Tests : `supabase/test/README.md`.

1. https://vercel.com/signup → **Continue with GitHub** (plan Hobby, gratuit).
2. **Add New… → Project** → importe le dépôt `calque-studio` (autorise Vercel à le voir si demandé).
3. Avant **Deploy**, ouvre **Environment Variables** et ajoute `STUDIO_TOKEN` = le mot de passe du studio
   (le même que celui enregistré dans Supabase, table `private.settings`, clé `studio_key`).
4. **Deploy**. L'adresse `https://calque-studio-….vercel.app` s'ouvre sur l'écran mot de passe.
5. L'accueil affiche l'adresse MCP complète à coller dans Claude (Paramètres → Connecteurs → Ajouter un connecteur personnalisé).

Le build (`node scripts/vercel-build.mjs`) produit `.vercel/output` : l'éditeur en fichiers statiques et une fonction Node
autonome (API + MCP + rendu Skia + polices). Le temps réel passe par un canal de diffusion Supabase qui ne transporte
que le numéro de version ; l'éditeur relit ensuite le projet via l'API protégée.

Limite du plan gratuit Supabase : un projet sans activité pendant 7 jours est mis en pause (relance en un clic dans Supabase).

Sur ton PC, `npm run dev` garde des fichiers locaux (`data/`). Pour travailler sur les projets en ligne :
`STUDIO_STORAGE=supabase STUDIO_TOKEN=… npm run dev`. Le `Dockerfile` reste utilisable sur tout hébergeur Docker.

Variables : `PORT` (8787), `HOST` (0.0.0.0), `PUBLIC_URL`, `STUDIO_TOKEN`, `STUDIO_STORAGE` (`file` | `supabase`),
`CALQUE_SERVER_KEY` (obligatoire avec Supabase), `GOOGLE_CLIENT_ID` + `GOOGLE_CLIENT_SECRET` (facultatifs),
`SUPABASE_URL`, `SUPABASE_KEY`, `STUDIO_DATA` (dossier `data/`), photos stock : au moins une de `UNSPLASH_ACCESS_KEY`
(https://unsplash.com/developers, « Access Key »), `PIXABAY_API_KEY` (https://pixabay.com/api/docs/) ou `PEXELS_API_KEY`
(https://www.pexels.com/api/) — la première présente est utilisée dans cet ordre ; sans aucune, la recherche renvoie une
erreur explicite, `STUDIO_MODELS` (dossier du
modèle de détourage). Les icônes Iconify ne demandent aucune clé.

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
