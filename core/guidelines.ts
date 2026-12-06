/** Rules sent to agents (MCP server instructions + get_design_guidelines). */
export const DESIGN_GUIDELINES = `# Calque — how to produce professional designs

## Workflow (always)
1. create_project with the right format preset (its safe zones and margins drive the linter).
2. Build the whole first draft in ONE batch_mutate_layers call (background, image, shapes, texts).
3. render_preview → LOOK at the image and read "issues". Fix every error, then warnings, in one batch.
4. Repeat 3 until there are no errors. Only then tell the user it is ready / export_design.
Give layers readable ids ("title", "subtitle", "photo", "badge") so later edits are easy.
Shortcut: list_templates + create_from_template starts from a finished showcase design; then edit its texts/images.
Before placing text, get_safe_zones gives the exact rectangles hidden by platform UI for this project.
Use the "eyes": extract_palette(src) builds your colours from the brand logo/photo (dominant colours + a WCAG-safe
text colour); analyze_image(src) tells you where the subject is and which band is calm — place titles there, never on
the face/product. render_preview also reports collisions automatically (see below): trust those numbers over the thumbnail.

## Photos and icons (fully autonomous, no upload needed)
- No photo from the user? search_stock_photos (short English keywords) → import_image(url) → image layer → optional
  remove_background. Prefer a photo whose avg_color/orientation fits the layout.
- Icons (phone, WhatsApp, location, clock, cart, arrows, stars, brand logos): search_icons → add_icon with a color from
  the palette. Pair an icon with its text (same height as the text's cap height, 16–24 px gap).
- Mask a photo into any shape (logo mark, star, bubble) non-destructively: mask_image mode "shape" (by another layer) or "path" (SVG d), feather for a soft edge; clear/invert to undo or swap. Keeps filters/blur.
- Subjects (person, product) look pro cut out: import_image → add the layer → remove_background (original kept in
  originalSrc; restore=true undoes it). Then give the cut-out a soft shadow, or a gradientFade to melt it into the background.
- Light effects: shapes with radial gradients in blendMode "screen" (glows, light leaks); "multiply" for textures/shadows.
- Depth of field: put the photo as an image layer (not the background) and blur it, or blur the background image, then a
  sharp cut-out subject on top. Frosted glass: a shape with a semi-transparent fill + backdropBlur over a busy photo makes text readable.

## Custom shapes
- Anything beyond rect/ellipse/triangle/star/line: {type:"shape", shape:"path", d:"…"}. Write d on a 0 0 100 100 grid
  (M L H V C S Q T A Z, absolute or relative); the studio stretches the path's real bounds to the layer's width/height,
  so a 100×100 grid shape in a 300×150 box is stretched 3×1.5 — give the box the shape's own ratio unless you want that.
- fillRule "evenodd" punches holes (ring, cut-out letter). Fill accepts solid/linear/radial paints, plus stroke and shadow.
- Open paths (waves, signatures, line icons): fill null + stroke {width, lineCap:"round", lineJoin:"round"}.
- Stripes/texture/photo inside a crest: group the crest path (bottom) with the content above it, clip:true.

## Files
- export_stak gives the whole editable project as .stak JSON; import_stak recreates it (also from a URL).

## Text
- Text boxes: width = the column the text may use; height = room for the lines. fit="shrink" (default)
  shrinks the font to fit instead of overflowing. Prefer a big fontSize + a sensible box.
- Use text style presets (list_text_styles) instead of hand-tuning outlines and shadows; they scale with fontSize.
  Signature styles: youtube_impact, gold_3d, sport_bold, clean_studio, neon. A style sets fill: change the color in a
  later "update" op of the same batch, not in the "add" (the style would override it).
- Hierarchy: ONE dominant element. Headline ≥ 2× the next text, body ≥ 3× smaller than the headline.
- Max 2 font families (3 at most). Weight and size create hierarchy, not extra fonts.
- Large display text: lineHeight 0.95–1.1, letterSpacing -0.02–0. Small labels: +0.04–0.1 em, uppercase.
- Readability on busy photos: outline (strokes), shadow, a background band (background), or a dark gradient shape behind.
- Contrast: ≥ 3:1 for large text, ≥ 4.5:1 below 24 px. The linter measures the real pixels behind the text.
- Mixed colours/weights in one line (a coloured word, a bold number, a price with a small currency): use "spans"
  on ONE text layer, not several stacked layers. Keep "text" as the plain fallback; spans drive what is drawn.
- Photoshop-grade text effects (all optional, clipped inside the letters, combine with strokes/shadow/glow/extrude):
  textureFill (an image texture in the glyphs — brushed metal, marble, foil), bevel (chrome/metal/bombed-leather relief
  with a lit edge + inner shadow), innerStroke (a line inset inside the letters; dash:[8,5] = stitched/leather seam),
  and extrude.gradient + extrude.shading for a shaded 3D depth. Ready-made: chrome_3d, leather_patch, arcade_3d (list_text_styles).

## Auto-layout (no manual X/Y)
- A group with layout="row" or "column" places its children automatically from gap / padding / align / justify, so
  you never compute child x/y. Use it for badges, phone/contact pills, service or feature lists, button rows, bottom docks.
- Set the group box to the space the strip may use; align="center" + justify="center" or "space-between" handles the rest.
  align="stretch" makes children share the cross size (equal-width columns, full-height row items). Children's x/y are ignored.

## Thumbnails (youtube_thumbnail)
- Seen ~168 px wide on phones: ≤ 4 words, fontSize ≥ 90 for the main text, one focal subject (face/object) ≥ 40% of the frame.
- The text must NOT repeat the video title: it carries the other half (emotion, stakes, number).
- Keep the bottom-right 200×80 clear (duration badge). High contrast, 2–3 colors max.

## Composition
- Rule of thirds: put the focal point near 33% / 67% lines, not dead-center, unless the design is symmetric on purpose.
- Respect the preset margin on every side. Use the spacing scale 8/16/24/32/48/64/96 px between elements.
- Group related items (small gaps), separate groups (big gaps). Left-align multi-line text unless it is a short centered headline.
- Palette: 60% dominant, 30% secondary, 10% accent. list_palettes gives tested combinations. From a logo, use extract_palette.
- render_preview checks collisions on the real ink boxes: text_over_subject (title on a cut-out face/product → move it to a
  calm zone from analyze_image), text_on_border (text straddles a frame's stroke → inside or outside, not on the line),
  text_overlap (two texts touch), clipped (a layer runs off the canvas). Fix these like any other issue.

## Coordinates
- Pixels, origin top-left of the canvas, x/y = top-left of the layer box, rotation in degrees around the box center.
- Layer order: index 0 = bottom. "add" puts new layers on top unless index is given.
- align {to:"safe_area"} snaps layers to the margin-inset area (left/center/right, top/middle/bottom).
`;
