# Pixels of Nagercoil

> *A little piece of home, reimagined in code.*

**Pixels of Nagercoil** is an interactive digital artwork inspired by a beautiful landscape in Nagercoil, Tamil Nadu. It brings a little piece of home to life through microscopic coloured particles, natural wind animations, and interactive creative coding.

Built entirely with native browser technologies, without frameworks or external dependencies.

---

## Preview

![Pixels of Nagercoil](assets/landscape.webp)

---

## Features

- **Micro-Dot Reconstruction**: Rebuilds the entire landscape from densely sampled, softly anti-aliased micro-dot cells (`1.8` CSS px grid) using the source artwork purely as a colour map.
- **Layered Natural Wind**: Smooth, continuous spatial weights animate drifting clouds, swaying tree canopy, and rippling meadow waves while keeping horizon buildings anchored.
- **Pointer & Touch Interaction**: Moving a pointer or finger gently parts nearby particles with radial falloff and damped spring restoration.
- **Automatic Canvas 2D Fallback**: Gracefully falls back to an animated interpolated Canvas 2D mosaic when WebGL2 is unavailable or context is lost.
- **Accessibility & Efficiency**: Respects `prefers-reduced-motion`, pauses when the browser tab is hidden, supports Spacebar pause/resume, and caps device pixel ratio for consistent frame pacing.

---

## Technology Stack

- **HTML5**
- **CSS3**
- **Vanilla JavaScript**
- **Native WebGL2** (GLSL ES 3.00 full-screen fragment shader)
- **Native Canvas 2D** (animated fallback)

Zero build tools, zero npm packages, and zero external libraries.

---

## Rendering Architecture

1. **Asset Loading**: `assets/landscape.webp` is loaded into an `Image` and uploaded once as a WebGL2 `RGBA` texture (`LINEAR` filtering, `CLAMP_TO_EDGE`).
2. **Continuous Inverse Displacement Field**: The fragment shader maps screen coordinates through pointer repulsion and smooth spatial wind waves (sky/clouds, anchored tree canopy, meadow waves) before sampling the micro-dot grid, keeping every pixel occupied with no seams or cut-out masks.
3. **Tonal Compensation**: Each cell blends a subdued base colour (`0.84x`) with a bright dot mask (`1.16x`) to prevent black grid gaps and preserve the original light and atmosphere.
4. **Canvas 2D Fallback**: Pre-renders the micro-dot mosaic into an offscreen buffer once and warps it via a bilinear `20px` displacement grid.

---

## Local Development

Because browsers restrict `WebGL2` / `getImageData` on `file://` origins for external images, serve the folder over a local static HTTP server:

```bash
# Python 3
python -m http.server 8080
```

Then open `http://localhost:8080` in your browser.

---

## Vercel Deployment

This project is ready for direct zero-config static deployment on Vercel:

- **Project Name**: `pixels-of-nagercoil`
- **Framework Preset**: `Other`
- **Root Directory**: `./`
- **Build Command**: `None`
- **Install Command**: `None`
- **Output Directory**: `.`
- **Environment Variables**: `None`

---

## Contributing

Contributions, visual refinements, and bug reports are welcome. Please open an issue or submit a pull request with a clear description of the change.

---

## License

The source code in this repository is licensed under the [MIT License](LICENSE). Third-party or bespoke visual assets in `assets/` remain subject to their respective owner's rights unless otherwise noted.
