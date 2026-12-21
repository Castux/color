# Color Lab

A single-page color playground that combines the **color** and **colorcube** experiments into one app with a modern, responsive interface.

Everything runs locally in the browser — no server, no build step, no network requests, no tracking.

## What's inside

| View | What it does |
| --- | --- |
| **Cube** (`#cube`) | Explore the RGB cube sliced by HSI, HSV, and HSL. Pick a space, drag hue and level sliders, orbit the 3D slice, and pick colors on a pair of linked 2D slices: a horizontal level wheel and a vertical constant-hue triangle, both with live RGB/hex readout (click, drag, or use arrow keys). Switch the stage from **Cube** to **Ideal** to watch the cube morph into the ideal solid for the current space — HSI cone-cylinder-cone, HSV cone, or HSL bicone — with the stage slice becoming a ring and the picker slices morphing with it. |
| **Image** (`#image`) | Upload or drop an image (or try a procedural sample) to extract its palette. Mute hue, saturation, or lightness to see which colors survive, compare processed vs. original, and inspect the unique colors on a polar Hue × Chroma plot and a 3D HCL scatter plot. |
| **Gradient** (`#gradient`) | Interpolate 2 colors (12 steps), 3 colors (a triangle of hexagons) or 4 corners (12 × 12 bilinear wash), in plain RGB, RGB with lightness corrected in HCL, or HSL (hue takes the shorter way round). Shuffle, copy the palette, click swatches to copy hex codes, or type hex values directly. |
| **Blend** (`#blend`) | Apply any of 12 blend modes — Multiply, Screen, Overlay, Color burn, Linear burn, Color dodge, Linear dodge, Lighten, Darken, Hard light, Soft light, Vivid light — to a 6 × 6 × 6 RGB lattice with a chosen color, shown as swatches and in HCL space. |

Shared features:

- Hash-based routing (`#cube`, `#image`, `#gradient`, `#blend`) with deep links and working browser back/forward.
- Custom Three.js scatter plots with gentle auto-rotation, drag-to-orbit, double-click reset, and hover tooltips showing RGB + HCL values.
- Bright, flat pastel theme with thick ink outlines, responsive layouts down to small phones, keyboard-accessible controls, and `prefers-reduced-motion` support (the cube → ideal solid morph swaps instantly).
- Math (HSI/HSV/HSL slices, HCL conversions, interpolation, blend modes, and the image processing algorithm) preserved from the original repos.

## Running it

The app uses ES modules and an import map, so it needs to be served over HTTP (opening `index.html` directly with `file://` will not work).

```bash
# from the repository root
python3 -m http.server 8080
# then open http://localhost:8080
```

Any static file server works (`npx serve`, `php -S localhost:8080`, etc.).

## Project layout

```
.
├── index.html              # Markup for all four views
├── css/styles.css          # Design system, layouts, responsive rules
├── js/
│   ├── app.js              # Hash router, lazy view initialisation, WebGL fallback
│   ├── color.js            # Shared color math (HCL, HSL→RGB, lerp, blend modes, helpers)
│   ├── ui.js               # Toast, clipboard, color-field factory, tooltips, radiogroup a11y
│   ├── webgl.js            # WebGL capability probe
│   ├── hcl-plot.js         # Reusable Three.js HCL 3D scatter plot
│   ├── hc-plot.js          # 2D canvas Hue × Chroma polar plot
│   ├── cube.js             # Cube explorer (3D slice stage + 2D slice pickers + cube↔ideal morph)
│   ├── ideal-shapes.js     # Pure cube→cone/bicone/spindle morph geometry + colors
│   ├── analyzer.js         # Image palette analyser controller
│   ├── image-processing.js # Pure channel processing + palette extraction (no DOM)
│   ├── samples.js          # Procedural sample artwork
│   ├── gradient.js         # 2-color, 3-color triangle and 4-corner interpolation tool
│   └── blend.js            # Blend-mode lattice tool
├── package.json            # Test script (no runtime dependencies)
├── vendor/
│   └── three.module.min.js # three.js r187, bundled as a single ES module (MIT)
└── tests/                  # Node unit tests (color, image-processing, ideal-shapes)
```

## Testing

```bash
npm test          # or: node --test tests/
```

The unit tests cover `js/color.js` (HCL/HSL conversions, interpolation, blend corner cases), `js/image-processing.js` (channel muting, palette extraction, sampling) and `js/ideal-shapes.js` (solid radius profiles, picker slice boundaries and colors, morph grid geometry, blending). They use only Node's built-in test runner and need no dependencies or browser.

This repository started life as the original `Castux/color` experiments (image analyser, interpolation and blending pages); those standalone pages remain available in the git history. The cube explorer was ported from `Castux/colorcube`, which is no longer a separate checkout.

## Notes

- **Dependencies:** only [three.js](https://threejs.org) (r187, MIT) is bundled in `vendor/`. The original Plotly, Bootstrap, and CDN-hosted three.js dependencies were replaced with local code so the app works fully offline.
- **Samples:** three built-in sample images: a procedurally drawn Sunset, a CC0 photo of an autumn lake (Lake Bohinj, from Wikimedia Commons) and Vermeer's *Girl with a Pearl Earring* (public domain), both bundled in `assets/`.
- **Palette:** `js/palette.js` clusters the processed image with k-means in OKLab (k-means++ seeding, fixed seed, so results are repeatable). The largest clusters, with look-alikes merged, become the eight *dominant* swatches, largest first. Up to six *accents* come from a second clustering of only the vivid pixels, so a small patch of color is not averaged away; they must differ from the dominant colors and from each other. Click a swatch to copy its hex.
- **Dropping hue:** with Hue off, every pixel moves to a replacement hue, which starts at the image's dominant hue (chroma-weighted) and can be changed with a slider.
- **Uploads:** images are scaled so the longest side is at most 640 px before analysis, matching the original tool's behavior. Unreadable or unsafe images show a toast instead of throwing.
- **Plot sampling:** the 3D HCL plot displays up to 200,000 colors and the 2D Hue × Chroma plot up to 40,000 hue–chroma pairs. When a dense image exceeds either limit, the plot card says "Showing X of Y" so the view is never silently truncated.
- **Browser support:** current Chrome, Safari, Firefox, and Edge (requires ES modules, import maps, `ResizeObserver`, and WebGL for the 3D plots).

## License

[MIT](LICENSE)
